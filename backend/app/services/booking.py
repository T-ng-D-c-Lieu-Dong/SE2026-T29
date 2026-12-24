from __future__ import annotations

import builtins
from collections.abc import Callable
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Protocol
from uuid import UUID

from app.domain import (
    AccessDeniedError,
    AppointmentNotFound,
    BookingLimitReached,
    CancellationClosed,
    DoctorNotFound,
    DoctorUnavailable,
    InvalidSlot,
    InvalidTransition,
    PatientTimeConflict,
    SlotAlreadyBooked,
    SpecialtyDailyLimitReached,
)
from app.models import (
    Appointment,
    AppointmentStatus,
    CancelledBy,
    Doctor,
    DoctorSchedule,
    DoctorTimeOff,
    Patient,
    Specialty,
    is_clinic_visit,
)
from app.ownership import is_quarantined_owner
from app.services.fault_injection import BookingFaultInjector
from app.services.notifications import (
    DEFAULT_NOTIFICATION_TIMEOUT_SECONDS,
    BookingNotifier,
    LoggingBookingNotifier,
    NotificationOutcome,
    notify_appointment_created,
)
from app.services.scheduling import (
    BOOKING_TIMEZONE,
    WorkingHours,
    local_day_bounds,
    normalize_visit_start,
    slot_starts,
)
from app.telemetry import TelemetryRuntime

SLOT_MINUTES = 30
DEFAULT_MAX_DAYS_AHEAD = 365
DEFAULT_MAX_UPCOMING_PER_OWNER = 5
DEFAULT_CANCEL_DEADLINE = timedelta(minutes=120)
DEFAULT_CANCEL_GRACE = timedelta(minutes=15)


def utc_now() -> datetime:
    return datetime.now(UTC)


def cancellable_until(
    starts_at: datetime, created_at: datetime, deadline: timedelta, grace: timedelta
) -> datetime:
    """The last moment a patient may still cancel a booked visit.

    Normally ``deadline`` before the start. A visit booked later than that can still be cancelled
    for ``grace`` after booking, so a slip of the finger is not final, but never once it started.
    """
    starts_at = starts_at.astimezone(UTC)
    return max(starts_at - deadline, min(created_at.astimezone(UTC) + grace, starts_at))


def normalize_start_time(
    starts_at: datetime, now: datetime, max_days_ahead: int = DEFAULT_MAX_DAYS_AHEAD
) -> datetime:
    if starts_at.tzinfo is None or starts_at.utcoffset() is None:
        raise InvalidSlot("starts_at must include a UTC offset")

    try:
        local_start = starts_at.astimezone(BOOKING_TIMEZONE)
        normalized = local_start.astimezone(UTC)
    except OverflowError as exc:
        # Near year 1 or 9999 the local or UTC time leaves the range datetime can represent.
        raise InvalidSlot("starts_at is outside the supported date range") from exc
    if local_start.minute not in (0, 30) or local_start.second != 0 or local_start.microsecond != 0:
        raise InvalidSlot("starts_at must be on a 30-minute boundary")

    now_utc = now.astimezone(UTC)
    if normalized <= now_utc:
        raise InvalidSlot("starts_at must be in the future")
    if normalized > now_utc + timedelta(days=max_days_ahead):
        raise InvalidSlot(f"starts_at must be at most {max_days_ahead} days ahead")
    return normalized


class AppointmentStore(Protocol):
    """Storage the booking service relies on; AppointmentRepository implements it."""

    async def create(
        self, customer_name: str, starts_at: datetime, owner_id: str
    ) -> Appointment: ...

    async def create_visit(
        self,
        *,
        customer_name: str,
        owner_id: str,
        doctor_id: UUID,
        patient_id: UUID,
        starts_at: datetime,
        ends_at: datetime,
        reason: str | None,
    ) -> Appointment: ...

    async def get(
        self, appointment_id: UUID, include_deleted: bool = False, for_update: bool = False
    ) -> Appointment | None: ...

    async def list(
        self, limit: int, offset: int, owner_id: str | None = None
    ) -> tuple[builtins.list[Appointment], int]: ...

    async def list_trash(
        self, owner_id: str, limit: int, offset: int
    ) -> tuple[builtins.list[Appointment], int]: ...

    async def lock_and_count_upcoming(self, owner_id: str, after: datetime) -> int: ...

    async def lock_doctor(self, doctor_id: UUID) -> None: ...

    async def doctor_busy(
        self, doctor_id: UUID, start: datetime, end: datetime, exclude_id: UUID | None = None
    ) -> bool: ...

    async def owner_has_visit_between(
        self, owner_id: str, start: datetime, end: datetime, exclude_id: UUID | None = None
    ) -> bool: ...

    async def owner_has_specialty_visit_between(
        self,
        owner_id: str,
        specialty_id: UUID,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
    ) -> bool: ...

    async def is_slot_booked(
        self, starts_at: datetime, exclude_id: UUID | None = None, doctor_id: UUID = ...
    ) -> bool: ...

    async def booked_starts_between(self, start: datetime, end: datetime) -> set[datetime]: ...

    async def commit(self) -> None: ...

    async def refresh(self, appointment: Appointment) -> None: ...


class DoctorCatalog(Protocol):
    """What booking a visit reads about doctors; ClinicRepository implements it."""

    async def get_doctor(
        self, doctor_id: UUID, for_update: bool = False
    ) -> tuple[Doctor, Specialty] | None: ...

    async def working_hours(self, doctor_ids: list[UUID]) -> dict[UUID, list[DoctorSchedule]]: ...

    async def time_off_between(
        self, doctor_id: UUID, start: datetime, end: datetime
    ) -> list[DoctorTimeOff]: ...


def _require_owner(appointment: Appointment, caller_id: str, action: str) -> None:
    if not appointment.owner_access_enabled or is_quarantined_owner(appointment.owner_id):
        raise AccessDeniedError("Historical ownership has not been verified")
    if appointment.owner_id != caller_id:
        raise AccessDeniedError(f"You do not have permission to {action} this appointment")


@dataclass(frozen=True, slots=True)
class CreatedBooking:
    appointment: Appointment
    notification: NotificationOutcome


class BookingService:
    def __init__(
        self,
        repository: AppointmentStore,
        now_provider: Callable[[], datetime] = utc_now,
        fault_injector: BookingFaultInjector | None = None,
        telemetry: TelemetryRuntime | None = None,
        notifier: BookingNotifier | None = None,
        notification_timeout_seconds: float = DEFAULT_NOTIFICATION_TIMEOUT_SECONDS,
        max_days_ahead: int = DEFAULT_MAX_DAYS_AHEAD,
        max_upcoming_per_owner: int = DEFAULT_MAX_UPCOMING_PER_OWNER,
        doctors: DoctorCatalog | None = None,
        slot_holds: Any = None,
        cancel_deadline: timedelta = DEFAULT_CANCEL_DEADLINE,
        cancel_grace: timedelta = DEFAULT_CANCEL_GRACE,
    ) -> None:
        self.repository = repository
        self.now_provider = now_provider
        self.fault_injector = fault_injector or BookingFaultInjector()
        self.telemetry = telemetry
        self.notifier = notifier or LoggingBookingNotifier()
        self.notification_timeout_seconds = notification_timeout_seconds
        self.max_days_ahead = max_days_ahead
        self.max_upcoming_per_owner = max_upcoming_per_owner
        self.doctors = doctors
        self.slot_holds = slot_holds
        self.cancel_deadline = cancel_deadline
        self.cancel_grace = cancel_grace

    def _booking_span(self, operation: str) -> Any:
        if self.telemetry is None:
            return nullcontext()
        return self.telemetry.booking_span(operation)

    async def _ensure_below_owner_limit(self, owner_id: str, now: datetime) -> None:
        # The anti-spam cap per identity; past, cancelled and deleted bookings do not count.
        upcoming = await self.repository.lock_and_count_upcoming(owner_id, now)
        if upcoming >= self.max_upcoming_per_owner:
            raise BookingLimitReached(
                f"One identity may hold at most {self.max_upcoming_per_owner} upcoming bookings"
            )

    async def create(self, customer_name: str, starts_at: datetime, owner_id: str) -> Appointment:
        with self._booking_span("create"):
            now = self.now_provider()
            normalized_start = normalize_start_time(starts_at, now, self.max_days_ahead)
            # Before the owner lock, so injected latency never holds it.
            await self.fault_injector.before_create()
            await self._ensure_below_owner_limit(owner_id, now)
            appointment = await self.repository.create(
                customer_name=customer_name,
                starts_at=normalized_start,
                owner_id=owner_id,
            )
            await self.repository.refresh(appointment)
            await self.repository.commit()
            return appointment

    async def create_and_notify(
        self, customer_name: str, starts_at: datetime, owner_id: str
    ) -> CreatedBooking:
        """Book, then notify once; the notification outcome never changes the booking outcome."""
        appointment = await self.create(customer_name, starts_at, owner_id=owner_id)
        notification = await notify_appointment_created(
            self.notifier,
            appointment,
            timeout_seconds=self.notification_timeout_seconds,
        )
        return CreatedBooking(appointment=appointment, notification=notification)

    async def _ensure_patient_free(
        self,
        owner_id: str,
        specialty_id: UUID,
        start: datetime,
        end: datetime,
        exclude_id: UUID | None = None,
        patient_id: UUID | None = None,
    ) -> None:
        if patient_id is not None:
            has_overlap = await self.repository.patient_has_visit_between(
                patient_id, start, end, exclude_id
            )
        else:
            has_overlap = await self.repository.owner_has_visit_between(
                owner_id, start, end, exclude_id
            )
        if has_overlap:
            raise PatientTimeConflict("You already have another visit at this time")
        day_start, day_end = local_day_bounds(start.astimezone(BOOKING_TIMEZONE).date())
        if patient_id is not None:
            has_specialty = await self.repository.patient_has_specialty_visit_between(
                patient_id, specialty_id, day_start, day_end, exclude_id
            )
        else:
            has_specialty = await self.repository.owner_has_specialty_visit_between(
                owner_id, specialty_id, day_start, day_end, exclude_id
            )
        if has_specialty:
            raise SpecialtyDailyLimitReached(
                "You already have a visit in this specialty on that day"
            )

    async def book_visit(
        self,
        *,
        owner_id: str,
        patient: Patient,
        doctor_id: UUID,
        starts_at: datetime,
        reason: str | None,
        holder_token: str | None = None,
        user_id: UUID | None = None,
    ) -> CreatedBooking:
        """Book one of a doctor's slots for a patient, then notify once."""
        if self.doctors is None:
            raise RuntimeError("Booking a visit needs the doctor catalog")
        with self._booking_span("create"):
            now = self.now_provider()
            start = normalize_visit_start(starts_at, now, self.max_days_ahead)
            found = await self.doctors.get_doctor(doctor_id)
            if found is None or not (found[0].is_active and found[1].is_active):
                raise DoctorNotFound("Doctor was not found")
            doctor, specialty = found
            schedule = (await self.doctors.working_hours([doctor.id]))[doctor.id]
            hours = [
                WorkingHours(row.weekday, row.start_minute, row.end_minute) for row in schedule
            ]
            local_start = start.astimezone(BOOKING_TIMEZONE)
            if local_start not in slot_starts(local_start.date(), hours, doctor.slot_minutes):
                raise InvalidSlot("starts_at is not one of this doctor's slots")
            end = start + timedelta(minutes=doctor.slot_minutes)

            # Before the locks, so injected latency never holds them.
            await self.fault_injector.before_create()
            await self._ensure_below_owner_limit(owner_id, now)
            # Time off and overlaps are read under the doctor's lock: adding time off takes it
            # too, and an overlapping slot (after the hours change) cannot be booked at once.
            await self.repository.lock_doctor(doctor.id)
            if await self.doctors.time_off_between(doctor.id, start, end):
                raise DoctorUnavailable("The doctor is off at this time")
            if await self.repository.doctor_busy(doctor.id, start, end):
                raise SlotAlreadyBooked("This slot already has an active booking")
            if self.slot_holds is not None and await self.slot_holds.is_held_by_other(
                doctor.id,
                start,
                end,
                now.astimezone(UTC),
                holder_token=holder_token,
                user_id=user_id,
            ):
                raise SlotAlreadyBooked("This slot is temporarily held by another patient")
            await self._ensure_patient_free(
                owner_id, specialty.id, start, end, patient_id=patient.id
            )
            appointment = await self.repository.create_visit(
                customer_name=patient.full_name,
                owner_id=owner_id,
                doctor_id=doctor.id,
                patient_id=patient.id,
                starts_at=start,
                ends_at=end,
                reason=reason,
            )
            if self.slot_holds is not None:
                await self.slot_holds.delete_for_slot(doctor.id, start, end)
            await self.repository.refresh(appointment)
            await self.repository.commit()
        notification = await notify_appointment_created(
            self.notifier,
            appointment,
            timeout_seconds=self.notification_timeout_seconds,
        )
        return CreatedBooking(appointment=appointment, notification=notification)

    async def get(self, appointment_id: UUID, caller_id: str) -> Appointment:
        appointment = await self.repository.get(appointment_id)
        # A booking the caller may not see is reported as missing, not as forbidden.
        if (
            appointment is None
            or appointment.is_deleted
            or not appointment.owner_access_enabled
            or is_quarantined_owner(appointment.owner_id)
            or appointment.owner_id != caller_id
        ):
            raise AppointmentNotFound("Appointment was not found")
        return appointment

    async def list(
        self,
        limit: int,
        offset: int,
        owner_id: str | None = None,
    ) -> tuple[builtins.list[Appointment], int]:
        return await self.repository.list(limit, offset, owner_id=owner_id)

    async def list_trash(
        self,
        caller_id: str,
        limit: int = 20,
        offset: int = 0,
    ) -> tuple[builtins.list[Appointment], int]:
        return await self.repository.list_trash(owner_id=caller_id, limit=limit, offset=offset)

    async def soft_delete(self, appointment_id: UUID, caller_id: str) -> Appointment:
        with self._booking_span("soft_delete"):
            appointment = await self.repository.get(appointment_id, include_deleted=True)
            if appointment is None:
                raise AppointmentNotFound("Appointment was not found")
            _require_owner(appointment, caller_id, "delete")
            if appointment.is_deleted:
                return appointment
            # The trash only takes closed visits: deleting a booked one would free its slot
            # without a cancellation, past the cancellation deadline too.
            if is_clinic_visit(appointment) and appointment.status in (
                AppointmentStatus.BOOKED.value,
                AppointmentStatus.CHECKED_IN.value,
            ):
                raise InvalidTransition("Cancel the visit before moving it to the trash")

            appointment.is_deleted = True
            appointment.deleted_at = self.now_provider().astimezone(UTC)
            await self.repository.commit()
            await self.repository.refresh(appointment)
            return appointment

    async def restore(self, appointment_id: UUID, caller_id: str) -> Appointment:
        with self._booking_span("restore"):
            appointment = await self.repository.get(appointment_id, include_deleted=True)
            if appointment is None:
                raise AppointmentNotFound("Appointment was not found")
            _require_owner(appointment, caller_id, "restore")
            if not appointment.is_deleted:
                return appointment

            now = self.now_provider().astimezone(UTC)
            if appointment.starts_at.astimezone(UTC) <= now:
                raise InvalidSlot("Cannot restore an appointment with a slot in the past")
            if appointment.status == AppointmentStatus.BOOKED.value:
                # Restoring makes the booking active again, so it counts against the cap too.
                await self._ensure_below_owner_limit(caller_id, now)
                if await self.repository.is_slot_booked(
                    appointment.starts_at,
                    exclude_id=appointment.id,
                    doctor_id=appointment.doctor_id,
                ):
                    raise SlotAlreadyBooked("This slot already has an active booking")

            appointment.is_deleted = False
            appointment.deleted_at = None
            await self.repository.commit()
            await self.repository.refresh(appointment)
            return appointment

    async def update_visit(
        self,
        appointment_id: UUID,
        caller_id: str,
        *,
        doctor_id: UUID | None = None,
        starts_at: datetime | None = None,
        reason: str | None = None,
        update_reason: bool = False,
    ) -> Appointment:
        """Update a booked visit's reason and/or reschedule its slot or doctor."""
        with self._booking_span("update"):
            appointment = await self.repository.get(appointment_id, for_update=True)
            if appointment is None or appointment.is_deleted:
                raise AppointmentNotFound("Appointment was not found")
            _require_owner(appointment, caller_id, "update")
            if appointment.status != AppointmentStatus.BOOKED.value:
                raise InvalidTransition(
                    f"A visit that is {appointment.status} can no longer be updated"
                )

            now = self.now_provider().astimezone(UTC)
            rescheduling = starts_at is not None or (
                doctor_id is not None and doctor_id != appointment.doctor_id
            )
            if rescheduling:
                if self.doctors is None:
                    raise RuntimeError("Rescheduling a visit needs the doctor catalog")
                last_moment = cancellable_until(
                    appointment.starts_at,
                    appointment.created_at,
                    self.cancel_deadline,
                    self.cancel_grace,
                )
                if now > last_moment or now >= appointment.starts_at.astimezone(UTC):
                    before = int(self.cancel_deadline.total_seconds() // 60)
                    grace = int(self.cancel_grace.total_seconds() // 60)
                    raise CancellationClosed(
                        f"A visit can be rescheduled up to {before} minutes before it starts, "
                        f"or within {grace} minutes of booking it"
                    )
                target_doctor_id = doctor_id or appointment.doctor_id
                target_start = starts_at if starts_at is not None else appointment.starts_at
                start = normalize_visit_start(target_start, now, self.max_days_ahead)
                found = await self.doctors.get_doctor(target_doctor_id)
                if found is None or not (found[0].is_active and found[1].is_active):
                    raise DoctorNotFound("Doctor was not found")
                doctor, specialty = found
                schedule = (await self.doctors.working_hours([doctor.id]))[doctor.id]
                hours = [
                    WorkingHours(row.weekday, row.start_minute, row.end_minute) for row in schedule
                ]
                local_start = start.astimezone(BOOKING_TIMEZONE)
                if local_start not in slot_starts(local_start.date(), hours, doctor.slot_minutes):
                    raise InvalidSlot("starts_at is not one of this doctor's slots")
                end = start + timedelta(minutes=doctor.slot_minutes)

                await self.repository.lock_doctor(doctor.id)
                if await self.doctors.time_off_between(doctor.id, start, end):
                    raise DoctorUnavailable("The doctor is off at this time")
                if await self.repository.doctor_busy(
                    doctor.id, start, end, exclude_id=appointment.id
                ):
                    raise SlotAlreadyBooked("This slot already has an active booking")
                await self._ensure_patient_free(
                    caller_id,
                    specialty.id,
                    start,
                    end,
                    exclude_id=appointment.id,
                    patient_id=appointment.patient_id,
                )
                appointment.doctor_id = doctor.id
                appointment.starts_at = start
                appointment.ends_at = end

            if update_reason:
                appointment.reason = reason

            await self.repository.commit()
            await self.repository.refresh(appointment)
            return appointment

    async def cancel(
        self, appointment_id: UUID, caller_id: str, *, reason: str | None = None
    ) -> Appointment | None:
        with self._booking_span("cancel"):
            appointment = await self.repository.get(
                appointment_id, include_deleted=True, for_update=True
            )
            if appointment is None or appointment.is_deleted:
                raise AppointmentNotFound("Appointment was not found")
            _require_owner(appointment, caller_id, "cancel")
            if appointment.status == AppointmentStatus.CANCELLED.value:
                return None

            now = self.now_provider().astimezone(UTC)
            if is_clinic_visit(appointment):
                if appointment.status != AppointmentStatus.BOOKED.value:
                    raise InvalidTransition(
                        f"A visit that is {appointment.status} can no longer be cancelled"
                    )
                last_moment = cancellable_until(
                    appointment.starts_at,
                    appointment.created_at,
                    self.cancel_deadline,
                    self.cancel_grace,
                )
                if now > last_moment or now >= appointment.starts_at.astimezone(UTC):
                    before = int(self.cancel_deadline.total_seconds() // 60)
                    grace = int(self.cancel_grace.total_seconds() // 60)
                    raise CancellationClosed(
                        f"A visit can be cancelled up to {before} minutes before it starts, "
                        f"or within {grace} minutes of booking it"
                    )
            appointment.status = AppointmentStatus.CANCELLED.value
            appointment.cancelled_at = now
            appointment.cancelled_by = CancelledBy.PATIENT.value
            if reason is not None and reason.strip():
                appointment.cancel_reason = reason.strip()[:200]
            await self.repository.commit()
            return appointment

    async def available_slots(self, day: date) -> builtins.list[datetime]:
        local_start = datetime.combine(day, time(0, 0), tzinfo=BOOKING_TIMEZONE)
        try:
            local_end = local_start + timedelta(days=1)
            utc_start = local_start.astimezone(UTC)
            utc_end = local_end.astimezone(UTC)
        except OverflowError as exc:
            # date.min starts before year 1 in UTC and date.max ends after year 9999.
            raise InvalidSlot("date is outside the supported date range") from exc
        now = self.now_provider().astimezone(UTC)
        latest = now + timedelta(days=self.max_days_ahead)
        if utc_end <= now or utc_start > latest:
            return []
        booked_starts = await self.repository.booked_starts_between(utc_start, utc_end)

        slots: list[datetime] = []
        cursor = local_start
        while cursor < local_end:
            cursor_utc = cursor.astimezone(UTC)
            if now < cursor_utc <= latest and cursor_utc not in booked_starts:
                slots.append(cursor)
            cursor += timedelta(minutes=SLOT_MINUTES)
        return slots
