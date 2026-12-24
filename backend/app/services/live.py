from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import (
    DoctorNotFound,
    DoctorUnavailable,
    InvalidSlot,
    SlotAlreadyBooked,
)
from app.models import Appointment, AppointmentStatus, Notification, Patient, SlotHold
from app.repositories import AppointmentRepository, ClinicRepository
from app.repositories.live import NotificationRepository, SlotHoldRepository
from app.schemas.live import DoctorLiveStatusRead, SlotMapEntry
from app.services.clinic import ClinicService
from app.services.scheduling import (
    BOOKING_TIMEZONE,
    WorkingHours,
    local_day_bounds,
    normalize_visit_start,
    overlaps,
    slot_starts,
)

SLOT_HOLD_TTL = timedelta(minutes=5)


async def notify_patient_of_appointment(
    session: AsyncSession,
    appointment: Appointment,
    *,
    kind: str,
    title: str,
    body: str,
) -> None:
    """Create an in-app notification for the patient account behind an appointment, if any."""
    user_id: UUID | None = None
    if appointment.patient_id is not None:
        patient = await session.get(Patient, appointment.patient_id)
        if patient is not None:
            user_id = patient.user_id
    if user_id is None:
        return
    await NotificationRepository(session).add(
        Notification(
            user_id=user_id,
            kind=kind,
            title=title[:160],
            body=body[:500],
            visit_id=appointment.id,
        )
    )


class LiveClinicService:
    def __init__(self, session: AsyncSession, *, max_days_ahead: int = 365) -> None:
        self.session = session
        self.clinic_repo = ClinicRepository(session)
        self.appt_repo = AppointmentRepository(session)
        self.hold_repo = SlotHoldRepository(session)
        self.max_days_ahead = max_days_ahead

    async def slot_map(
        self,
        doctor_id: UUID,
        day: date,
        *,
        holder_token: str | None = None,
        user_id: UUID | None = None,
    ) -> list[SlotMapEntry]:
        clinic = ClinicService(
            self.clinic_repo, self.appt_repo, max_days_ahead=self.max_days_ahead
        )
        profile = await clinic.doctor(doctor_id)
        day_start, day_end = local_day_bounds(day)
        now = datetime.now(UTC)
        latest = now + timedelta(days=self.max_days_ahead)
        candidates = slot_starts(day, profile.hours, profile.doctor.slot_minutes)
        if not candidates:
            return []

        length = timedelta(minutes=profile.doctor.slot_minutes)
        busy = await self.appt_repo.occupied_between(doctor_id, day_start, day_end)
        time_off = [
            (entry.starts_at, entry.ends_at)
            for entry in await self.clinic_repo.time_off_between(doctor_id, day_start, day_end)
        ]
        holds = await self.hold_repo.active_between(doctor_id, day_start, day_end, now)

        entries: list[SlotMapEntry] = []
        for local_start in candidates:
            start = local_start.astimezone(UTC)
            end = start + length
            local_end = local_start + length
            if start <= now or start > latest:
                entries.append(SlotMapEntry(starts_at=local_start, ends_at=local_end, state="past"))
                continue
            if overlaps(start, end, time_off):
                entries.append(
                    SlotMapEntry(starts_at=local_start, ends_at=local_end, state="time_off")
                )
                continue
            if overlaps(start, end, busy):
                entries.append(
                    SlotMapEntry(starts_at=local_start, ends_at=local_end, state="booked")
                )
                continue

            matching_hold = next(
                (h for h in holds if h.starts_at < end and h.ends_at > start), None
            )
            if matching_hold is not None:
                mine = bool(
                    (holder_token and matching_hold.holder_token == holder_token)
                    or (user_id is not None and matching_hold.user_id == user_id)
                )
                entries.append(
                    SlotMapEntry(
                        starts_at=local_start,
                        ends_at=local_end,
                        state="held",
                        held_by_me=mine,
                        hold_expires_at=matching_hold.expires_at,
                    )
                )
                continue

            entries.append(
                SlotMapEntry(starts_at=local_start, ends_at=local_end, state="available")
            )
        return entries

    async def hold_slot(
        self,
        doctor_id: UUID,
        starts_at: datetime,
        *,
        holder_token: str,
        user_id: UUID | None = None,
    ) -> SlotHold:
        now = datetime.now(UTC)
        start = normalize_visit_start(starts_at, now, self.max_days_ahead)
        found = await self.clinic_repo.get_doctor(doctor_id)
        if found is None or not (found[0].is_active and found[1].is_active):
            raise DoctorNotFound("Doctor was not found")
        doctor, _ = found
        schedule = (await self.clinic_repo.working_hours([doctor.id]))[doctor.id]
        hours = [WorkingHours(row.weekday, row.start_minute, row.end_minute) for row in schedule]
        local_start = start.astimezone(BOOKING_TIMEZONE)
        if local_start not in slot_starts(local_start.date(), hours, doctor.slot_minutes):
            raise InvalidSlot("starts_at is not one of this doctor's slots")
        end = start + timedelta(minutes=doctor.slot_minutes)

        await self.appt_repo.lock_doctor(doctor.id)
        await self.hold_repo.purge_expired(now)
        if await self.clinic_repo.time_off_between(doctor.id, start, end):
            raise DoctorUnavailable("The doctor is off at this time")
        if await self.appt_repo.doctor_busy(doctor.id, start, end):
            raise SlotAlreadyBooked("This slot already has an active booking")
        if await self.hold_repo.is_held_by_other(
            doctor.id, start, end, now, holder_token=holder_token, user_id=user_id
        ):
            raise SlotAlreadyBooked("This slot is temporarily held by another patient")

        await self.hold_repo.delete_for_holder(holder_token, user_id)
        hold = await self.hold_repo.add(
            SlotHold(
                doctor_id=doctor.id,
                starts_at=start,
                ends_at=end,
                holder_token=holder_token,
                user_id=user_id,
                expires_at=now + SLOT_HOLD_TTL,
            )
        )
        await self.hold_repo.commit()
        return hold

    async def release_hold(
        self, hold_id: UUID, *, holder_token: str | None = None, user_id: UUID | None = None
    ) -> None:
        hold = await self.hold_repo.get(hold_id)
        if hold is None:
            return
        if (holder_token and hold.holder_token == holder_token) or (
            user_id is not None and hold.user_id == user_id
        ):
            await self.hold_repo.delete(hold)
            await self.hold_repo.commit()

    async def live_status(self) -> list[DoctorLiveStatusRead]:
        clinic = ClinicService(
            self.clinic_repo, self.appt_repo, max_days_ahead=self.max_days_ahead
        )
        profiles = await clinic.doctors()
        if not profiles:
            return []

        now = datetime.now(UTC)
        today = now.astimezone(BOOKING_TIMEZONE).date()
        day_start, day_end = local_day_bounds(today)

        # Load all active visits today across doctors in one query.
        today_visits = list(
            await self.session.scalars(
                select(Appointment).where(
                    Appointment.is_deleted.is_(False),
                    Appointment.status != AppointmentStatus.CANCELLED.value,
                    Appointment.starts_at < day_end,
                    Appointment.starts_at >= day_start - timedelta(hours=4),
                )
            )
        )
        visits_by_doc: dict[UUID, list[Appointment]] = {}
        for visit in today_visits:
            visits_by_doc.setdefault(visit.doctor_id, []).append(visit)

        results: list[DoctorLiveStatusRead] = []
        for profile in profiles:
            doctor = profile.doctor
            doc_visits = visits_by_doc.get(doctor.id, [])
            in_prog = next(
                (v for v in doc_visits if v.status == AppointmentStatus.IN_PROGRESS.value), None
            )
            waiting_count = sum(
                1 for v in doc_visits if v.status == AppointmentStatus.CHECKED_IN.value
            )
            candidates = slot_starts(today, profile.hours, doctor.slot_minutes)
            length = timedelta(minutes=doctor.slot_minutes)
            busy = [
                (v.starts_at, v.ends_at or (v.starts_at + length))
                for v in doc_visits
                if v.starts_at < day_end and (v.ends_at or (v.starts_at + length)) > day_start
            ]
            time_off = [
                (t.starts_at, t.ends_at)
                for t in await self.clinic_repo.time_off_between(doctor.id, day_start, day_end)
            ]
            holds = await self.hold_repo.active_between(doctor.id, day_start, day_end, now)
            hold_ranges = [(h.starts_at, h.ends_at) for h in holds]

            available_today = 0
            for local_start in candidates:
                start = local_start.astimezone(UTC)
                end = start + length
                if (
                    start > now
                    and not overlaps(start, end, busy)
                    and not overlaps(start, end, time_off)
                    and not overlaps(start, end, hold_ranges)
                ):
                    available_today += 1

            est_wait = waiting_count * doctor.slot_minutes
            if in_prog is not None:
                est_wait += doctor.slot_minutes // 2

            results.append(
                DoctorLiveStatusRead(
                    doctor_id=doctor.id,
                    full_name=doctor.full_name,
                    title=doctor.title,
                    specialty_id=profile.specialty.id,
                    specialty_name=profile.specialty.name,
                    room=doctor.room,
                    slot_minutes=doctor.slot_minutes,
                    is_working_today=len(candidates) > 0,
                    current_queue_number=in_prog.queue_number if in_prog else None,
                    waiting_count=waiting_count,
                    estimated_wait_minutes=est_wait,
                    available_slots_today=available_today,
                    total_slots_today=len(candidates),
                )
            )
        return results
