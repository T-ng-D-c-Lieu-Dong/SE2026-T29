from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import Date, cast, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import SlotAlreadyBooked
from app.models import (
    DEFAULT_DOCTOR_ID,
    Appointment,
    AppointmentStatus,
    CancelledBy,
    Doctor,
    Patient,
    Specialty,
)
from app.repositories.search import LIKE_ESCAPE, contains_pattern

ACTIVE_SLOT_CONSTRAINT = "uq_appointments_active_starts_at"
BOOKING_CODE_CONSTRAINT = "uq_appointments_booking_code"
# The advisory lock (OWNER_BOOKINGS_LOCK, hashtext(owner_id)) serializes one owner's bookings. Two
# owners whose hashes collide only wait for each other.
OWNER_BOOKINGS_LOCK = 1001
# Same for one doctor's bookings, so two overlapping slots cannot both pass the overlap check.
# Always taken after the owner lock, never before it, so two bookings cannot deadlock.
DOCTOR_BOOKINGS_LOCK = 1002
QUEUE_LOCK = 1003
AUTO_NOSHOW_LOCK = 1004
# Readable codes: no 0/O, 1/I/L. Eight characters give about 8.5e11 codes.
BOOKING_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
BOOKING_CODE_LENGTH = 8
BOOKING_CODE_ATTEMPTS = 3
# Bookings from before doctors have no ends_at; their slots were 30 minutes long.
LEGACY_SLOT = timedelta(minutes=30)
# Statuses that hold the slot. Only a cancellation frees it.
OCCUPYING = Appointment.status != AppointmentStatus.CANCELLED.value
# Statuses in which the patient still has to turn up.
UPCOMING_VISIT = Appointment.status.in_(
    [
        AppointmentStatus.BOOKED.value,
        AppointmentStatus.CHECKED_IN.value,
        AppointmentStatus.IN_PROGRESS.value,
    ]
)


def new_booking_code() -> str:
    return "".join(secrets.choice(BOOKING_CODE_ALPHABET) for _ in range(BOOKING_CODE_LENGTH))


def _appointment_end() -> Any:
    return func.coalesce(Appointment.ends_at, Appointment.starts_at + LEGACY_SLOT)


@dataclass(frozen=True, slots=True)
class StaffVisit:
    appointment: Appointment
    doctor: Doctor
    specialty: Specialty
    patient: Patient | None


class AppointmentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(
        self,
        customer_name: str,
        starts_at: datetime,
        owner_id: str,
    ) -> Appointment:
        appointment = Appointment(
            customer_name=customer_name,
            starts_at=starts_at,
            owner_id=owner_id,
        )
        self.session.add(appointment)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            if ACTIVE_SLOT_CONSTRAINT in str(exc.orig):
                raise SlotAlreadyBooked("This slot already has an active booking") from exc
            raise
        return appointment

    async def create_visit(
        self,
        *,
        customer_name: str,
        owner_id: str | None,
        owner_access_enabled: bool = True,
        doctor_id: UUID,
        patient_id: UUID,
        starts_at: datetime,
        ends_at: datetime,
        reason: str | None,
        booking_source: str = "online",
        status: str = AppointmentStatus.BOOKED.value,
        checked_in_at: datetime | None = None,
        queue_date: date | None = None,
        queue_number: int | None = None,
    ) -> Appointment:
        """Insert a booking with a fresh booking code.

        Each attempt runs in a savepoint: retrying after a code collision keeps the transaction,
        and with it the owner and doctor locks, open.
        """
        for attempt in range(BOOKING_CODE_ATTEMPTS):
            appointment = Appointment(
                customer_name=customer_name,
                owner_id=owner_id,
                owner_access_enabled=owner_access_enabled,
                doctor_id=doctor_id,
                patient_id=patient_id,
                starts_at=starts_at,
                ends_at=ends_at,
                reason=reason,
                booking_source=booking_source,
                status=status,
                checked_in_at=checked_in_at,
                queue_date=queue_date,
                queue_number=queue_number,
                booking_code=new_booking_code(),
            )
            try:
                async with self.session.begin_nested():
                    self.session.add(appointment)
                    await self.session.flush()
            except IntegrityError as exc:
                if ACTIVE_SLOT_CONSTRAINT in str(exc.orig):
                    await self.session.rollback()
                    raise SlotAlreadyBooked("This slot already has an active booking") from exc
                if BOOKING_CODE_CONSTRAINT in str(exc.orig) and attempt + 1 < BOOKING_CODE_ATTEMPTS:
                    continue
                await self.session.rollback()
                raise
            return appointment
        raise AssertionError("unreachable: the last attempt returns or raises")

    async def get(
        self,
        appointment_id: UUID,
        include_deleted: bool = False,
        for_update: bool = False,
    ) -> Appointment | None:
        query = select(Appointment).where(Appointment.id == appointment_id)
        if not include_deleted:
            query = query.where(Appointment.is_deleted.is_(False))
        if for_update:
            query = query.with_for_update()
        return await self.session.scalar(query)

    async def list(
        self,
        limit: int,
        offset: int,
        owner_id: str | None = None,
        newest_first: bool = False,
        statuses: list[str] | None = None,
        search: str | None = None,
    ) -> tuple[list[Appointment], int]:
        accessible_owner = (
            Appointment.owner_access_enabled.is_(True)
            & ~Appointment.owner_id.startswith("legacy_", autoescape=True)
            & Appointment.owner_id.not_in(["anonymous", "unassigned"])
        )
        query = select(Appointment).where(Appointment.is_deleted.is_(False), accessible_owner)
        count_query = (
            select(func.count())
            .select_from(Appointment)
            .where(Appointment.is_deleted.is_(False), accessible_owner)
        )

        if owner_id is not None:
            query = query.where(Appointment.owner_id == owner_id)
            count_query = count_query.where(Appointment.owner_id == owner_id)
        if statuses:
            query = query.where(Appointment.status.in_(statuses))
            count_query = count_query.where(Appointment.status.in_(statuses))
        if search and search.strip():
            pattern = contains_pattern(search.strip())
            search_filter = (
                Appointment.booking_code.ilike(pattern, escape=LIKE_ESCAPE)
                | Doctor.full_name.ilike(pattern, escape=LIKE_ESCAPE)
                | Appointment.reason.ilike(pattern, escape=LIKE_ESCAPE)
            )
            query = query.outerjoin(Doctor, Doctor.id == Appointment.doctor_id).where(search_filter)
            count_query = count_query.outerjoin(Doctor, Doctor.id == Appointment.doctor_id).where(
                search_filter
            )

        order = (
            (Appointment.starts_at.desc(), Appointment.created_at.desc())
            if newest_first
            else (Appointment.starts_at, Appointment.created_at)
        )
        rows = await self.session.scalars(query.order_by(*order).limit(limit).offset(offset))
        total = await self.session.scalar(count_query)
        return list(rows), int(total or 0)

    async def list_trash(
        self,
        owner_id: str,
        limit: int,
        offset: int,
    ) -> tuple[list[Appointment], int]:
        query = (
            select(Appointment)
            .where(
                Appointment.is_deleted.is_(True),
                Appointment.owner_id == owner_id,
                Appointment.owner_access_enabled.is_(True),
            )
            .order_by(Appointment.starts_at.desc())
            .limit(limit)
            .offset(offset)
        )
        count_query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.is_deleted.is_(True),
                Appointment.owner_id == owner_id,
                Appointment.owner_access_enabled.is_(True),
            )
        )
        rows = await self.session.scalars(query)
        total = await self.session.scalar(count_query)
        return list(rows), int(total or 0)

    async def lock_and_count_upcoming(self, owner_id: str, after: datetime) -> int:
        """Count the owner's active bookings that start after ``after``.

        Locks the owner for the rest of the transaction first, so concurrent requests from one
        owner count one after another and cannot all pass the same limit. Commit or rollback
        releases the lock.
        """
        await self.session.execute(
            select(func.pg_advisory_xact_lock(OWNER_BOOKINGS_LOCK, func.hashtext(owner_id)))
        )
        count = await self.session.scalar(
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.owner_id == owner_id,
                Appointment.status == AppointmentStatus.BOOKED.value,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at > after,
            )
        )
        return int(count or 0)

    async def count_for_doctor(self, doctor_id: UUID) -> int:
        """Every visit the doctor ever had, whatever its status, deleted ones included."""
        count = await self.session.scalar(
            select(func.count()).select_from(Appointment).where(Appointment.doctor_id == doctor_id)
        )
        return int(count or 0)

    async def lock_doctor(self, doctor_id: UUID) -> None:
        """Serialize bookings with one doctor until the transaction ends."""
        await self.session.execute(
            select(func.pg_advisory_xact_lock(DOCTOR_BOOKINGS_LOCK, func.hashtext(str(doctor_id))))
        )

    async def is_slot_booked(
        self,
        starts_at: datetime,
        exclude_id: UUID | None = None,
        doctor_id: UUID = DEFAULT_DOCTOR_ID,
    ) -> bool:
        query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.doctor_id == doctor_id,
                Appointment.starts_at == starts_at,
                OCCUPYING,
                Appointment.is_deleted.is_(False),
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        count = await self.session.scalar(query)
        return bool(count and count > 0)

    async def booked_starts_between(
        self,
        start: datetime,
        end: datetime,
        doctor_id: UUID = DEFAULT_DOCTOR_ID,
    ) -> set[datetime]:
        rows = await self.session.scalars(
            select(Appointment.starts_at).where(
                Appointment.doctor_id == doctor_id,
                OCCUPYING,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at >= start,
                Appointment.starts_at < end,
            )
        )
        return set(rows)

    async def occupied_between(
        self, doctor_id: UUID, start: datetime, end: datetime
    ) -> list[tuple[datetime, datetime]]:
        """The doctor's booked intervals that overlap [start, end)."""
        appointment_end = _appointment_end()
        rows = await self.session.execute(
            select(Appointment.starts_at, appointment_end).where(
                Appointment.doctor_id == doctor_id,
                OCCUPYING,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at < end,
                appointment_end > start,
            )
        )
        return [(row[0], row[1]) for row in rows]

    async def doctor_busy(
        self,
        doctor_id: UUID,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
    ) -> bool:
        query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.doctor_id == doctor_id,
                OCCUPYING,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at < end,
                _appointment_end() > start,
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        return bool(await self.session.scalar(query))

    async def owner_has_visit_between(
        self,
        owner_id: str,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
    ) -> bool:
        """Whether the owner still has to attend another visit overlapping [start, end)."""
        query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.owner_id == owner_id,
                UPCOMING_VISIT,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at < end,
                _appointment_end() > start,
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        return bool(await self.session.scalar(query))

    async def patient_has_visit_between(
        self,
        patient_id: UUID,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
    ) -> bool:
        """Whether this specific patient already has an upcoming visit overlapping [start, end)."""
        query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.patient_id == patient_id,
                UPCOMING_VISIT,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at < end,
                _appointment_end() > start,
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        return bool(await self.session.scalar(query))

    async def owner_has_specialty_visit_between(
        self,
        owner_id: str,
        specialty_id: UUID,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
    ) -> bool:
        """Whether the owner has a visit that is not cancelled in this specialty in [start, end)."""
        query = (
            select(func.count())
            .select_from(Appointment)
            .join(Doctor, Doctor.id == Appointment.doctor_id)
            .where(
                Appointment.owner_id == owner_id,
                Doctor.specialty_id == specialty_id,
                OCCUPYING,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at >= start,
                Appointment.starts_at < end,
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        return bool(await self.session.scalar(query))

    async def patient_has_specialty_visit_between(
        self,
        patient_id: UUID,
        specialty_id: UUID,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
    ) -> bool:
        """Whether this specific patient already has an active visit in this specialty that day."""
        query = (
            select(func.count())
            .select_from(Appointment)
            .join(Doctor, Doctor.id == Appointment.doctor_id)
            .where(
                Appointment.patient_id == patient_id,
                Doctor.specialty_id == specialty_id,
                OCCUPYING,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at >= start,
                Appointment.starts_at < end,
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        return bool(await self.session.scalar(query))

    async def cancel_booked_between(
        self,
        doctor_id: UUID,
        start: datetime,
        end: datetime,
        cancelled_at: datetime,
        reason: str | None = None,
    ) -> list[Appointment]:
        """Cancel, for the clinic, the doctor's booked visits that overlap [start, end)."""
        rows = await self.session.scalars(
            update(Appointment)
            .where(
                Appointment.doctor_id == doctor_id,
                Appointment.status == AppointmentStatus.BOOKED.value,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at < end,
                _appointment_end() > start,
            )
            .values(
                status=AppointmentStatus.CANCELLED.value,
                cancelled_at=cancelled_at,
                cancelled_by=CancelledBy.CLINIC.value,
                cancel_reason=reason,
            )
            .returning(Appointment)
        )
        return list(rows)

    async def staff_visits_between(
        self,
        start: datetime,
        end: datetime,
        doctor_id: UUID | None = None,
    ) -> list[StaffVisit]:
        """Visits with a doctor in [start, end), oldest first, for the clinic's day list."""
        query = (
            select(Appointment, Doctor, Specialty, Patient)
            .join(Doctor, Doctor.id == Appointment.doctor_id)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .outerjoin(Patient, Patient.id == Appointment.patient_id)
            .where(
                Appointment.doctor_id != DEFAULT_DOCTOR_ID,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at >= start,
                Appointment.starts_at < end,
            )
            .order_by(Appointment.starts_at, Doctor.full_name, Appointment.created_at)
        )
        if doctor_id is not None:
            query = query.where(Appointment.doctor_id == doctor_id)
        rows = await self.session.execute(query)
        return [StaffVisit(*row) for row in rows]

    async def admin_visits(
        self,
        *,
        start: datetime | None,
        end: datetime | None,
        doctor_id: UUID | None,
        status: str | None,
        search: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[StaffVisit], int]:
        """Visits with a doctor for the administration page, and how many match in all.

        Starting in [start, end) when given. ``search`` matches the patient's name or phone, or
        the booking code. Cancelled visits come newest cancellation first, others by start.
        """
        conditions: list[Any] = [
            Appointment.doctor_id != DEFAULT_DOCTOR_ID,
            Appointment.is_deleted.is_(False),
        ]
        if start is not None:
            conditions.append(Appointment.starts_at >= start)
        if end is not None:
            conditions.append(Appointment.starts_at < end)
        if doctor_id is not None:
            conditions.append(Appointment.doctor_id == doctor_id)
        if status is not None:
            conditions.append(Appointment.status == status)
        if search:
            pattern = contains_pattern(search)
            conditions.append(
                Patient.full_name.ilike(pattern, escape=LIKE_ESCAPE)
                | Patient.phone.ilike(pattern, escape=LIKE_ESCAPE)
                | Appointment.booking_code.ilike(pattern, escape=LIKE_ESCAPE)
            )
        order = (
            (Appointment.cancelled_at.desc().nulls_last(), Appointment.starts_at)
            if status == AppointmentStatus.CANCELLED.value
            else (Appointment.starts_at, Doctor.full_name, Appointment.created_at)
        )
        rows = await self.session.execute(
            select(Appointment, Doctor, Specialty, Patient)
            .join(Doctor, Doctor.id == Appointment.doctor_id)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .outerjoin(Patient, Patient.id == Appointment.patient_id)
            .where(*conditions)
            .order_by(*order)
            .limit(limit)
            .offset(offset)
        )
        total = await self.session.scalar(
            select(func.count())
            .select_from(Appointment)
            .outerjoin(Patient, Patient.id == Appointment.patient_id)
            .where(*conditions)
        )
        return [StaffVisit(*row) for row in rows], int(total or 0)

    async def patient_visits(self, patient_id: UUID, limit: int = 200) -> list[StaffVisit]:
        """A patient's visits with a doctor, newest first, removed doctors included."""
        rows = await self.session.execute(
            select(Appointment, Doctor, Specialty, Patient)
            .join(Doctor, Doctor.id == Appointment.doctor_id)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .join(Patient, Patient.id == Appointment.patient_id)
            .where(
                Appointment.patient_id == patient_id,
                Appointment.doctor_id != DEFAULT_DOCTOR_ID,
                Appointment.is_deleted.is_(False),
            )
            .order_by(Appointment.starts_at.desc(), Appointment.created_at.desc())
            .limit(limit)
        )
        return [StaffVisit(*row) for row in rows]

    async def visit_days(
        self, start: datetime, zone: str, doctor_id: UUID | None = None
    ) -> list[tuple[date, int]]:
        """Days with visits from ``start`` on, as dates in ``zone``, with how many each has.

        Counted as on the clinic's day list, without cancelled visits: deleted visits and
        bookings without a doctor do not count.
        """
        day = cast(func.timezone(zone, Appointment.starts_at), Date).label("day")
        query = (
            select(day, func.count())
            .where(
                Appointment.doctor_id != DEFAULT_DOCTOR_ID,
                Appointment.is_deleted.is_(False),
                OCCUPYING,
                Appointment.starts_at >= start,
            )
            .group_by(day)
            .order_by(day)
        )
        if doctor_id is not None:
            query = query.where(Appointment.doctor_id == doctor_id)
        rows = await self.session.execute(query)
        return [(row[0], row[1]) for row in rows]

    async def staff_visit(self, appointment_id: UUID) -> StaffVisit | None:
        row = (
            await self.session.execute(
                select(Appointment, Doctor, Specialty, Patient)
                .join(Doctor, Doctor.id == Appointment.doctor_id)
                .join(Specialty, Specialty.id == Doctor.specialty_id)
                .outerjoin(Patient, Patient.id == Appointment.patient_id)
                .where(Appointment.id == appointment_id)
            )
        ).first()
        return StaffVisit(*row) if row is not None else None

    async def export_between(
        self,
        start: datetime,
        end: datetime,
        include_cancelled: bool,
    ) -> list[Any]:
        """Return read-only rows (column tuples, not ORM entities) for the export."""
        statement = select(
            Appointment.id,
            Appointment.customer_name,
            Appointment.starts_at,
            Appointment.status,
            Appointment.created_at,
            Appointment.cancelled_at,
        ).where(
            # Soft-deleted rows (vt116) are never exported, matching every other query here.
            Appointment.is_deleted.is_(False),
            Appointment.starts_at >= start,
            Appointment.starts_at < end,
        )
        if not include_cancelled:
            statement = statement.where(OCCUPYING)
        result = await self.session.execute(
            statement.order_by(Appointment.starts_at, Appointment.created_at, Appointment.id)
        )
        return list(result.all())

    async def next_queue_number(self, doctor_id: UUID, queue_date: date) -> int:
        """Assign the next sequential queue number for a doctor on a clinic date."""
        lock_key = f"{doctor_id}:{queue_date.isoformat()}"
        await self.session.execute(
            select(func.pg_advisory_xact_lock(QUEUE_LOCK, func.hashtext(lock_key)))
        )
        current_max = await self.session.scalar(
            select(func.max(Appointment.queue_number)).where(
                Appointment.doctor_id == doctor_id,
                Appointment.queue_date == queue_date,
            )
        )
        return int(current_max or 0) + 1

    async def patient_has_visit_between(
        self,
        patient_id: UUID,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
    ) -> bool:
        query = (
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.patient_id == patient_id,
                OCCUPYING,
                Appointment.is_deleted.is_(False),
                Appointment.starts_at < end,
                _appointment_end() > start,
            )
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        return bool(await self.session.scalar(query))

    async def active_in_progress(
        self, doctor_id: UUID, exclude_id: UUID | None = None
    ) -> Appointment | None:
        query = select(Appointment).where(
            Appointment.doctor_id == doctor_id,
            Appointment.status == AppointmentStatus.IN_PROGRESS.value,
            Appointment.is_deleted.is_(False),
        )
        if exclude_id is not None:
            query = query.where(Appointment.id != exclude_id)
        return await self.session.scalar(query.limit(1))

    async def mark_overdue_no_show(self, cutoff: datetime) -> int:
        acquired = await self.session.scalar(
            select(func.pg_try_advisory_xact_lock(AUTO_NOSHOW_LOCK, 0))
        )
        if not acquired:
            return 0
        result = await self.session.execute(
            update(Appointment)
            .where(
                Appointment.status == AppointmentStatus.BOOKED.value,
                Appointment.is_deleted.is_(False),
                _appointment_end() <= cutoff,
            )
            .values(status=AppointmentStatus.NO_SHOW.value)
        )
        await self.session.commit()
        return int(result.rowcount or 0)

    async def commit(self) -> None:
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            if ACTIVE_SLOT_CONSTRAINT in str(exc.orig):
                raise SlotAlreadyBooked("This slot already has an active booking") from exc
            raise

    async def refresh(self, appointment: Appointment) -> None:
        await self.session.refresh(appointment)
