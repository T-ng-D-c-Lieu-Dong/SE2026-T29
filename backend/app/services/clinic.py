"""The clinic's catalog, doctors' slots and time off, and the visit steps staff take."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from app.domain import (
    AccessDeniedError,
    AppointmentNotFound,
    CatalogConflict,
    CheckInClosed,
    DoctorNotFound,
    DoctorUnavailable,
    InvalidSchedule,
    InvalidSlot,
    InvalidTransition,
    NoShowTooEarly,
    PatientNotFound,
    PatientTimeConflict,
    RoomClosed,
    RoomInUse,
    RoomNotFound,
    SlotAlreadyBooked,
    SpecialtyNotFound,
    TimeOffNotFound,
)
from app.models import (
    Appointment,
    AppointmentStatus,
    CancelledBy,
    Doctor,
    DoctorSchedule,
    DoctorTimeOff,
    Patient,
    Room,
    Specialty,
    is_clinic_visit,
)
from app.ownership import account_owner_id
from app.repositories import (
    AccountRepository,
    AppointmentRepository,
    ClinicRepository,
    RoomSummary,
    StaffVisit,
)
from app.services.scheduling import (
    BOOKING_TIMEZONE,
    WorkingHours,
    local_day_bounds,
    normalize_visit_start,
    overlaps,
    slot_starts,
    validate_working_hours,
)
from app.telemetry import TelemetryRuntime

DEFAULT_CHECK_IN_OPENS = timedelta(minutes=120)
DEFAULT_LATE_ARRIVAL = timedelta(minutes=30)


def utc_now() -> datetime:
    return datetime.now(UTC)


def _minutes(delta: timedelta) -> int:
    return int(delta.total_seconds() // 60)


def working_hours_of(rows: Iterable[DoctorSchedule]) -> list[WorkingHours]:
    return [WorkingHours(row.weekday, row.start_minute, row.end_minute) for row in rows]


@dataclass(frozen=True, slots=True)
class DoctorProfile:
    doctor: Doctor
    specialty: Specialty
    hours: list[WorkingHours]


@dataclass(frozen=True, slots=True)
class VisitSlot:
    starts_at: datetime
    ends_at: datetime


@dataclass(frozen=True, slots=True)
class AvailableDay:
    date: date
    available_slots: int


@dataclass(frozen=True, slots=True)
class TimeOffOutcome:
    time_off: DoctorTimeOff
    cancelled: list[Appointment]


@dataclass(frozen=True, slots=True)
class DoctorRetirement:
    """What retiring a doctor did: deleted them, or removed them and kept their visits."""

    doctor: Doctor
    specialty: Specialty
    deleted: bool
    visits: int
    cancelled: list[Appointment]
    user_id: UUID | None


async def mark_overdue_appointments_no_show(
    session: Any,
    *,
    now: datetime | None = None,
    grace_minutes: int = 30,
) -> int:
    """Mark overdue booked appointments whose end + grace_minutes has passed as no_show."""
    current = (now or utc_now()).astimezone(UTC)
    cutoff = current - timedelta(minutes=grace_minutes)
    return await AppointmentRepository(session).mark_overdue_no_show(cutoff)


# Later than any visit: retiring a doctor cancels every booked visit from now on.
END_OF_TIME = datetime(9999, 1, 1, tzinfo=UTC)


class ClinicService:
    def __init__(
        self,
        clinic: ClinicRepository,
        appointments: AppointmentRepository,
        now_provider: Callable[[], datetime] = utc_now,
        max_days_ahead: int = 365,
        check_in_opens: timedelta = DEFAULT_CHECK_IN_OPENS,
        late_arrival: timedelta = DEFAULT_LATE_ARRIVAL,
        telemetry: TelemetryRuntime | None = None,
    ) -> None:
        self.clinic = clinic
        self.appointments = appointments
        self.now_provider = now_provider
        self.max_days_ahead = max_days_ahead
        self.check_in_opens = check_in_opens
        self.late_arrival = late_arrival
        self.telemetry = telemetry

    def _span(self, operation: str) -> Any:
        if self.telemetry is None:
            return nullcontext()
        return self.telemetry.booking_span(operation)

    def _now(self) -> datetime:
        return self.now_provider().astimezone(UTC)

    # Catalog -----------------------------------------------------------------------------------

    async def specialties(self, include_inactive: bool = False) -> list[Specialty]:
        return await self.clinic.list_specialties(include_inactive=include_inactive)

    async def doctors(
        self,
        specialty_id: UUID | None = None,
        include_inactive: bool = False,
        search: str | None = None,
    ) -> list[DoctorProfile]:
        rows = await self.clinic.list_doctors(
            specialty_id, include_inactive=include_inactive, search=search
        )
        hours = await self.clinic.working_hours([doctor.id for doctor, _ in rows])
        return [
            DoctorProfile(doctor, specialty, working_hours_of(hours[doctor.id]))
            for doctor, specialty in rows
        ]

    async def doctor(self, doctor_id: UUID, include_inactive: bool = False) -> DoctorProfile:
        found = await self.clinic.get_doctor(doctor_id)
        if found is None:
            raise DoctorNotFound("Doctor was not found")
        doctor, specialty = found
        if not include_inactive and not (doctor.is_active and specialty.is_active):
            raise DoctorNotFound("Doctor was not found")
        hours = await self.clinic.working_hours([doctor.id])
        return DoctorProfile(doctor, specialty, working_hours_of(hours[doctor.id]))

    async def available_slots(self, doctor_id: UUID, day: date) -> list[VisitSlot]:
        profile = await self.doctor(doctor_id)
        day_start, day_end = local_day_bounds(day)
        now = self._now()
        latest = now + timedelta(days=self.max_days_ahead)
        if day_end <= now or day_start > latest:
            return []
        candidates = slot_starts(day, profile.hours, profile.doctor.slot_minutes)
        if not candidates:
            return []

        length = timedelta(minutes=profile.doctor.slot_minutes)
        busy = await self.appointments.occupied_between(doctor_id, day_start, day_end)
        time_off = [
            (entry.starts_at, entry.ends_at)
            for entry in await self.clinic.time_off_between(doctor_id, day_start, day_end)
        ]
        slots: list[VisitSlot] = []
        for local_start in candidates:
            start = local_start.astimezone(UTC)
            end = start + length
            if not now < start <= latest:
                continue
            if overlaps(start, end, busy) or overlaps(start, end, time_off):
                continue
            slots.append(VisitSlot(local_start, local_start + length))
        return slots

    async def available_days(
        self, doctor_id: UUID, from_date: date, to_date: date
    ) -> list[AvailableDay]:
        if to_date < from_date:
            raise InvalidSchedule("to date must be on or after from date")
        if (to_date - from_date).days > 31:
            raise InvalidSchedule("Date range must be at most 31 days")
        profile = await self.doctor(doctor_id)
        range_start, _ = local_day_bounds(from_date)
        _, range_end = local_day_bounds(to_date)
        now = self._now()
        latest = now + timedelta(days=self.max_days_ahead)
        if range_end <= now or range_start > latest:
            return [
                AvailableDay(from_date + timedelta(days=offset), 0)
                for offset in range((to_date - from_date).days + 1)
            ]

        length = timedelta(minutes=profile.doctor.slot_minutes)
        busy = await self.appointments.occupied_between(doctor_id, range_start, range_end)
        time_off = [
            (entry.starts_at, entry.ends_at)
            for entry in await self.clinic.time_off_between(doctor_id, range_start, range_end)
        ]
        days: list[AvailableDay] = []
        for offset in range((to_date - from_date).days + 1):
            day = from_date + timedelta(days=offset)
            day_start, day_end = local_day_bounds(day)
            if day_end <= now or day_start > latest:
                days.append(AvailableDay(day, 0))
                continue
            candidates = slot_starts(day, profile.hours, profile.doctor.slot_minutes)
            count = 0
            for local_start in candidates:
                start = local_start.astimezone(UTC)
                end = start + length
                if now < start <= latest and not (
                    overlaps(start, end, busy) or overlaps(start, end, time_off)
                ):
                    count += 1
            days.append(AvailableDay(day, count))
        return days

    # Administration ----------------------------------------------------------------------------

    async def add_specialty(self, *, code: str, name: str, description: str | None) -> Specialty:
        specialty = await self.clinic.add_specialty(
            Specialty(code=code, name=name, description=description)
        )
        await self.clinic.commit()
        return specialty

    async def update_specialty(self, specialty_id: UUID, changes: Mapping[str, Any]) -> Specialty:
        specialty = await self.clinic.get_specialty(specialty_id)
        if specialty is None:
            raise SpecialtyNotFound("Specialty was not found")
        for field, value in changes.items():
            setattr(specialty, field, value)
        await self.clinic.flush()
        await self.clinic.commit()
        return specialty

    # Rooms -----------------------------------------------------------------------------------

    async def rooms(self) -> list[RoomSummary]:
        return await self.clinic.room_summaries()

    async def room(self, room_id: UUID) -> RoomSummary:
        found = await self.clinic.room_summaries(room_id)
        if not found:
            raise RoomNotFound("Room was not found")
        return found[0]

    async def _check_specialty(self, specialty_id: UUID | None) -> None:
        if specialty_id is not None and await self.clinic.get_specialty(specialty_id) is None:
            raise SpecialtyNotFound("Specialty was not found")

    async def add_room(
        self, *, code: str, name: str | None, floor: int | None, specialty_id: UUID | None
    ) -> RoomSummary:
        await self._check_specialty(specialty_id)
        room = await self.clinic.add_room(
            Room(code=code, name=name, floor=floor, specialty_id=specialty_id)
        )
        await self.clinic.commit()
        return await self.room(room.id)

    async def update_room(self, room_id: UUID, changes: Mapping[str, Any]) -> RoomSummary:
        """Change a room. A new code reaches its doctors' room text too; closing it keeps its
        doctors where they are."""
        room = await self.clinic.get_room(room_id, for_update=True)
        if room is None:
            raise RoomNotFound("Room was not found")
        await self._check_specialty(changes.get("specialty_id"))
        for field, value in changes.items():
            setattr(room, field, value)
        await self.clinic.flush()
        if "code" in changes:
            await self.clinic.rename_room_on_doctors(room.id, room.code)
        await self.clinic.commit()
        return await self.room(room_id)

    async def delete_room(self, room_id: UUID) -> None:
        """Delete a room no doctor sees patients in; one that has doctors can only be closed."""
        room = await self.clinic.get_room(room_id, for_update=True)
        if room is None:
            raise RoomNotFound("Room was not found")
        if await self.clinic.current_doctors_in_room(room.id) > 0:
            raise RoomInUse("Doctors see patients in this room; close it instead")
        await self.clinic.delete_room(room)
        await self.clinic.commit()

    async def _room_for_doctor(self, room_id: UUID, current: UUID | None = None) -> Room:
        """The room a doctor is given: an open one, or the doctor's own room even if closed."""
        room = await self.clinic.get_room(room_id)
        if room is None:
            raise RoomNotFound("Room was not found")
        if not room.is_active and room.id != current:
            raise RoomClosed("This room is closed")
        return room

    # Doctors -----------------------------------------------------------------------------------

    async def add_doctor(
        self,
        *,
        specialty_id: UUID,
        full_name: str,
        title: str | None,
        room_id: UUID | None,
        slot_minutes: int,
        hours: Iterable[WorkingHours],
        user_id: UUID | None = None,
        consultation_fee: int = 250000,
        experience_years: int | None = None,
        bio: str | None = None,
        languages: str | None = None,
        accepts_insurance: bool = True,
        avatar_url: str | None = None,
    ) -> DoctorProfile:
        """Add a doctor, signing in with ``user_id`` when given, and commit."""
        specialty = await self.clinic.get_specialty(specialty_id)
        if specialty is None:
            raise SpecialtyNotFound("Specialty was not found")
        validated = validate_working_hours(hours)
        room = await self._room_for_doctor(room_id) if room_id is not None else None
        doctor = await self.clinic.add_doctor(
            Doctor(
                specialty_id=specialty.id,
                user_id=user_id,
                full_name=full_name,
                title=title,
                room=room.code if room is not None else None,
                room_id=room.id if room is not None else None,
                slot_minutes=slot_minutes,
                consultation_fee=consultation_fee,
                experience_years=experience_years,
                bio=bio,
                languages=languages,
                accepts_insurance=accepts_insurance,
                avatar_url=avatar_url,
            )
        )
        await self.clinic.replace_working_hours(
            doctor.id, self._schedule_rows(doctor.id, validated)
        )
        await self.clinic.commit()
        return DoctorProfile(doctor, specialty, validated)

    async def update_doctor(self, doctor_id: UUID, changes: Mapping[str, Any]) -> DoctorProfile:
        found = await self.clinic.get_doctor(doctor_id, for_update=True)
        if found is None:
            raise DoctorNotFound("Doctor was not found")
        doctor = found[0]
        await self._check_specialty(changes.get("specialty_id"))
        changes = dict(changes)
        if "room_id" in changes:
            room_id = changes.pop("room_id")
            room = (
                await self._room_for_doctor(room_id, current=doctor.room_id)
                if room_id is not None
                else None
            )
            doctor.room_id = room.id if room is not None else None
            doctor.room = room.code if room is not None else None
        for field, value in changes.items():
            setattr(doctor, field, value)
        await self.clinic.flush()
        await self.clinic.commit()
        return await self.doctor(doctor_id, include_inactive=True)

    async def set_working_hours(
        self, doctor_id: UUID, hours: Iterable[WorkingHours]
    ) -> DoctorProfile:
        """Replace the weekly hours. Existing visits keep their times, inside the hours or not."""
        if await self.clinic.get_doctor(doctor_id, for_update=True) is None:
            raise DoctorNotFound("Doctor was not found")
        validated = validate_working_hours(hours)
        await self.clinic.replace_working_hours(
            doctor_id, self._schedule_rows(doctor_id, validated)
        )
        await self.clinic.commit()
        return await self.doctor(doctor_id, include_inactive=True)

    async def retire_doctor(self, doctor_id: UUID) -> DoctorRetirement:
        """Take a doctor out of the clinic, without committing.

        A doctor who never had a visit is deleted, hours and time off included. One who had
        visits is kept for them, removed from every list (``removed_at``), and the clinic
        cancels their booked visits from now on. Either way the doctor no longer points at
        their account, which is the caller's to delete (``user_id``).
        """
        found = await self.clinic.get_doctor(doctor_id, for_update=True)
        if found is None:
            raise DoctorNotFound("Doctor was not found")
        doctor, specialty = found
        user_id = doctor.user_id
        # Bookings take this lock first, so none can be added between the count and the end.
        await self.appointments.lock_doctor(doctor.id)
        visits = await self.appointments.count_for_doctor(doctor.id)
        if visits == 0:
            await self.clinic.delete_doctor(doctor)
            return DoctorRetirement(
                doctor=doctor,
                specialty=specialty,
                deleted=True,
                visits=0,
                cancelled=[],
                user_id=user_id,
            )
        now = self._now()
        doctor.is_active = False
        doctor.removed_at = now
        doctor.user_id = None
        cancelled = await self.appointments.cancel_booked_between(doctor.id, now, END_OF_TIME, now)
        await self.clinic.flush()
        return DoctorRetirement(
            doctor=doctor,
            specialty=specialty,
            deleted=False,
            visits=visits,
            cancelled=cancelled,
            user_id=user_id,
        )

    @staticmethod
    def _schedule_rows(doctor_id: UUID, hours: list[WorkingHours]) -> list[DoctorSchedule]:
        return [
            DoctorSchedule(
                doctor_id=doctor_id,
                weekday=block.weekday,
                start_minute=block.start_minute,
                end_minute=block.end_minute,
            )
            for block in hours
        ]

    async def add_time_off(
        self, doctor_id: UUID, starts_at: datetime, ends_at: datetime, reason: str | None
    ) -> TimeOffOutcome:
        """Record time off and cancel, for the clinic, the booked visits it covers."""
        with self._span("time_off"):
            if await self.clinic.get_doctor(doctor_id) is None:
                raise DoctorNotFound("Doctor was not found")
            for value in (starts_at, ends_at):
                if value.tzinfo is None or value.utcoffset() is None:
                    raise InvalidSchedule("starts_at and ends_at must include a UTC offset")
            start, end = starts_at.astimezone(UTC), ends_at.astimezone(UTC)
            if end <= start:
                raise InvalidSchedule("ends_at must be after starts_at")
            now = self._now()
            if end <= now:
                raise InvalidSchedule("Time off must end in the future")

            # Bookings take this lock before they look for time off, so none can slip into the
            # period between the insert below and the cancellation.
            await self.appointments.lock_doctor(doctor_id)
            time_off = await self.clinic.add_time_off(
                DoctorTimeOff(doctor_id=doctor_id, starts_at=start, ends_at=end, reason=reason)
            )
            cancelled = await self.appointments.cancel_booked_between(
                doctor_id, max(start, now), end, now, reason
            )
            from app.services.live import notify_patient_of_appointment

            for appt in cancelled:
                await notify_patient_of_appointment(
                    self.clinic.session,
                    appt,
                    kind="visit_cancelled",
                    title="Phòng khám đã huỷ lịch hẹn của bạn",
                    body=(
                        f"Lịch khám mã {appt.booking_code or ''} đã bị huỷ do bác sĩ nghỉ."
                        + (f" Lý do: {reason}" if reason else "")
                    ),
                )
            await self.clinic.commit()
            return TimeOffOutcome(time_off, cancelled)

    async def upcoming_time_off(self, doctor_id: UUID) -> list[DoctorTimeOff]:
        if await self.clinic.get_doctor(doctor_id) is None:
            raise DoctorNotFound("Doctor was not found")
        return await self.clinic.time_off_after(doctor_id, self._now())

    async def remove_time_off(self, time_off_id: UUID) -> None:
        """Delete time off. Visits it cancelled stay cancelled."""
        time_off = await self.clinic.get_time_off(time_off_id)
        if time_off is None:
            raise TimeOffNotFound("Time off was not found")
        await self.clinic.delete_time_off(time_off)
        await self.clinic.commit()

    # Visits, for staff -------------------------------------------------------------------------

    async def day_visits(self, day: date, doctor_id: UUID | None = None) -> list[StaffVisit]:
        start, end = local_day_bounds(day)
        return await self.appointments.staff_visits_between(start, end, doctor_id)

    async def visit_days(self, doctor_id: UUID | None = None) -> list[tuple[date, int]]:
        """Clinic-calendar days from today on that have visits, with how many each has.

        A day counts what its day list shows, cancelled visits aside.
        """
        today = self._now().astimezone(BOOKING_TIMEZONE).date()
        start, _ = local_day_bounds(today)
        return await self.appointments.visit_days(start, BOOKING_TIMEZONE.key, doctor_id)

    async def admin_visits(
        self,
        *,
        date_from: date | None,
        date_to: date | None,
        doctor_id: UUID | None,
        status: str | None,
        search: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[StaffVisit], int]:
        """Visits for the administration page, starting on clinic-calendar days in
        [date_from, date_to] when given; see AppointmentRepository.admin_visits."""
        if date_from is not None and date_to is not None and date_to < date_from:
            raise InvalidSchedule("date_to must not be before date_from")
        start = local_day_bounds(date_from)[0] if date_from is not None else None
        end = local_day_bounds(date_to)[1] if date_to is not None else None
        return await self.appointments.admin_visits(
            start=start,
            end=end,
            doctor_id=doctor_id,
            status=status,
            search=search,
            limit=limit,
            offset=offset,
        )

    async def cancel_for_clinic(self, appointment_id: UUID, reason: str | None) -> StaffVisit:
        """Cancel a booked visit for the clinic, as the administrator, with their reason."""
        with self._span("cancel"):
            appointment = await self._visit_for_update(appointment_id)
            if appointment.status != AppointmentStatus.BOOKED.value:
                raise InvalidTransition(
                    f"Only a booked visit can be cancelled; this one is {appointment.status}"
                )
            appointment.status = AppointmentStatus.CANCELLED.value
            appointment.cancelled_at = self._now()
            appointment.cancelled_by = CancelledBy.CLINIC.value
            appointment.cancel_reason = reason
            from app.services.live import notify_patient_of_appointment

            await notify_patient_of_appointment(
                self.appointments.session,
                appointment,
                kind="visit_cancelled",
                title="Phòng khám đã huỷ lịch hẹn của bạn",
                body=(
                    f"Lịch khám mã {appointment.booking_code or ''} đã bị phòng khám huỷ."
                    + (f" Lý do: {reason}" if reason else "")
                ),
            )
            await self.appointments.commit()
        return await self._reload(appointment_id)

    async def _visit_for_update(
        self, appointment_id: UUID, doctor_id: UUID | None = None
    ) -> Appointment:
        """The visit, locked until commit. ``doctor_id`` limits it to that doctor's visits."""
        appointment = await self.appointments.get(appointment_id, for_update=True)
        if appointment is None or not is_clinic_visit(appointment):
            raise AppointmentNotFound("Appointment was not found")
        if doctor_id is not None and appointment.doctor_id != doctor_id:
            raise AccessDeniedError("This visit belongs to another doctor")
        return appointment

    async def _reload(self, appointment_id: UUID) -> StaffVisit:
        visit = await self.appointments.staff_visit(appointment_id)
        if visit is None:
            raise AppointmentNotFound("Appointment was not found")
        return visit

    async def check_in(self, appointment_id: UUID, doctor_id: UUID | None = None) -> StaffVisit:
        """Record that the patient arrived. ``doctor_id`` limits it to that doctor's visits."""
        with self._span("check_in"):
            appointment = await self._visit_for_update(appointment_id, doctor_id)
            if appointment.status != AppointmentStatus.BOOKED.value:
                raise InvalidTransition(
                    f"Only a booked visit can be checked in; this one is {appointment.status}"
                )
            now = self._now()
            starts_at = appointment.starts_at.astimezone(UTC)
            visit_day = starts_at.astimezone(BOOKING_TIMEZONE).date()
            today = now.astimezone(BOOKING_TIMEZONE).date()
            if today != visit_day:
                raise CheckInClosed("Check-in is only open on the visit day")
            if now < starts_at - self.check_in_opens:
                raise CheckInClosed(
                    f"Check-in opens {_minutes(self.check_in_opens)} minutes before the visit"
                )
            if now >= starts_at + self.late_arrival:
                raise CheckInClosed(
                    f"Check-in closed {_minutes(self.late_arrival)} minutes after the start; "
                    "mark the visit as a no-show"
                )
            appointment.status = AppointmentStatus.CHECKED_IN.value
            appointment.checked_in_at = now
            appointment.queue_date = visit_day
            appointment.queue_number = await self.appointments.next_queue_number(
                appointment.doctor_id, visit_day
            )
            await self.appointments.commit()
        return await self._reload(appointment_id)

    async def mark_no_show(self, appointment_id: UUID, doctor_id: UUID | None = None) -> StaffVisit:
        """Record that the patient did not come. ``doctor_id`` limits it as for check-in."""
        with self._span("no_show"):
            appointment = await self._visit_for_update(appointment_id, doctor_id)
            if appointment.status not in (
                AppointmentStatus.BOOKED.value,
                AppointmentStatus.CHECKED_IN.value,
            ):
                raise InvalidTransition(
                    f"Only a booked or checked-in visit can be a no-show; "
                    f"this one is {appointment.status}"
                )
            if (
                appointment.status == AppointmentStatus.BOOKED.value
                and self._now() < appointment.starts_at.astimezone(UTC) + self.late_arrival
            ):
                raise NoShowTooEarly(
                    f"The patient may still arrive until {_minutes(self.late_arrival)} minutes "
                    "after the start"
                )
            appointment.status = AppointmentStatus.NO_SHOW.value
            await self.appointments.commit()
        return await self._reload(appointment_id)

    async def start_visit(self, appointment_id: UUID, doctor_id: UUID | None) -> StaffVisit:
        """Move a checked-in visit into in_progress. Only one visit per doctor at a time."""
        with self._span("start"):
            appointment = await self._visit_for_update(appointment_id, doctor_id)
            if appointment.status != AppointmentStatus.CHECKED_IN.value:
                raise InvalidTransition(
                    f"Only a checked-in visit can be started; this one is {appointment.status}"
                )
            await self.appointments.lock_doctor(appointment.doctor_id)
            active = await self.appointments.active_in_progress(
                appointment.doctor_id, exclude_id=appointment.id
            )
            if active is not None:
                code = active.booking_code or str(active.id)
                raise InvalidTransition(f"Doctor already has an active visit in progress ({code})")
            appointment.status = AppointmentStatus.IN_PROGRESS.value
            appointment.started_at = self._now()
            from app.services.live import notify_patient_of_appointment

            await notify_patient_of_appointment(
                self.appointments.session,
                appointment,
                kind="visit_called",
                title="Đến lượt khám của bạn",
                body=(
                    f"STT #{appointment.queue_number or '—'} · Mời bạn vào phòng khám gặp bác sĩ."
                ),
            )
            await self.appointments.commit()
        return await self._reload(appointment_id)

    async def complete(self, appointment_id: UUID, doctor_id: UUID | None) -> StaffVisit:
        """Mark an in-progress visit as done. ``doctor_id`` limits it to that doctor's visits."""
        with self._span("complete"):
            appointment = await self._visit_for_update(appointment_id, doctor_id)
            if appointment.status != AppointmentStatus.IN_PROGRESS.value:
                raise InvalidTransition(
                    f"Only an in-progress visit can be completed; this one is {appointment.status}"
                )
            appointment.status = AppointmentStatus.COMPLETED.value
            appointment.completed_at = self._now()
            await self.appointments.commit()
        return await self._reload(appointment_id)

    async def book_walk_in(
        self,
        *,
        accounts: AccountRepository,
        patient_id: UUID | None,
        new_patient: dict[str, Any] | None,
        allow_duplicate_phone: bool,
        doctor_id: UUID,
        starts_at: datetime,
        reason: str | None,
        auto_check_in: bool,
    ) -> StaffVisit:
        """Create a walk-in appointment at reception, optionally checking in immediately."""
        with self._span("create"):
            now = self._now()
            start = normalize_visit_start(starts_at, now - self.late_arrival, self.max_days_ahead)
            found = await self.clinic.get_doctor(doctor_id)
            if found is None or not (found[0].is_active and found[1].is_active):
                raise DoctorNotFound("Doctor was not found")
            doctor, _ = found
            schedule = (await self.clinic.working_hours([doctor.id]))[doctor.id]
            hours = [
                WorkingHours(row.weekday, row.start_minute, row.end_minute) for row in schedule
            ]
            local_start = start.astimezone(BOOKING_TIMEZONE)
            if local_start not in slot_starts(local_start.date(), hours, doctor.slot_minutes):
                raise InvalidSlot("starts_at is not one of this doctor's slots")
            end = start + timedelta(minutes=doctor.slot_minutes)

            await self.appointments.lock_doctor(doctor.id)
            if await self.clinic.time_off_between(doctor.id, start, end):
                raise DoctorUnavailable("The doctor is off at this time")
            if await self.appointments.doctor_busy(doctor.id, start, end):
                raise SlotAlreadyBooked("This slot already has an active booking")

            if patient_id is not None:
                patient = await accounts.get_patient_by_id(patient_id)
                if patient is None:
                    raise PatientNotFound("Patient was not found")
            elif new_patient is not None:
                if (
                    not allow_duplicate_phone
                    and await accounts.get_patient_by_phone(new_patient["phone"]) is not None
                ):
                    raise CatalogConflict(
                        "A patient with this phone number already exists; "
                        "select them or confirm creating a new record"
                    )
                patient = await accounts.add_patient(Patient(user_id=None, **new_patient))
            else:
                raise PatientNotFound("Patient was not found")

            owner_id = account_owner_id(patient.user_id) if patient.user_id is not None else None
            if await self.appointments.patient_has_visit_between(patient.id, start, end):
                raise PatientTimeConflict("Patient already has another visit at this time")
            if owner_id is not None and await self.appointments.owner_has_visit_between(
                owner_id, start, end
            ):
                raise PatientTimeConflict("Patient already has another visit at this time")

            visit_day = local_start.date()
            today = now.astimezone(BOOKING_TIMEZONE).date()
            status = AppointmentStatus.BOOKED.value
            checked_in_at: datetime | None = None
            queue_date: date | None = None
            queue_number: int | None = None
            if auto_check_in and visit_day == today:
                status = AppointmentStatus.CHECKED_IN.value
                checked_in_at = now
                queue_date = visit_day
                queue_number = await self.appointments.next_queue_number(doctor.id, visit_day)

            appointment = await self.appointments.create_visit(
                customer_name=patient.full_name,
                owner_id=owner_id,
                owner_access_enabled=patient.user_id is not None,
                doctor_id=doctor.id,
                patient_id=patient.id,
                starts_at=start,
                ends_at=end,
                reason=reason,
                booking_source="walk_in",
                status=status,
                checked_in_at=checked_in_at,
                queue_date=queue_date,
                queue_number=queue_number,
            )
            await self.appointments.commit()
        return await self._reload(appointment.id)
