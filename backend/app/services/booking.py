from __future__ import annotations

import builtins
from collections.abc import Callable
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Protocol
from uuid import UUID
from zoneinfo import ZoneInfo

from app.domain import (
    AccessDeniedError,
    AppointmentNotFound,
    BookingLimitReached,
    InvalidSlot,
    SlotAlreadyBooked,
)
from app.models import Appointment, AppointmentStatus
from app.ownership import is_quarantined_owner
from app.services.fault_injection import BookingFaultInjector
from app.services.notifications import (
    DEFAULT_NOTIFICATION_TIMEOUT_SECONDS,
    BookingNotifier,
    LoggingBookingNotifier,
    NotificationOutcome,
    notify_appointment_created,
)
from app.telemetry import TelemetryRuntime

BOOKING_TIMEZONE = ZoneInfo("Asia/Ho_Chi_Minh")
SLOT_MINUTES = 30
DEFAULT_MAX_DAYS_AHEAD = 365
DEFAULT_MAX_UPCOMING_PER_OWNER = 5


def utc_now() -> datetime:
    return datetime.now(UTC)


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

    async def get(
        self, appointment_id: UUID, include_deleted: bool = False
    ) -> Appointment | None: ...

    async def list(
        self, limit: int, offset: int, owner_id: str | None = None
    ) -> tuple[builtins.list[Appointment], int]: ...

    async def list_trash(
        self, owner_id: str, limit: int, offset: int
    ) -> tuple[builtins.list[Appointment], int]: ...

    async def lock_and_count_upcoming(self, owner_id: str, after: datetime) -> int: ...

    async def is_slot_booked(self, starts_at: datetime, exclude_id: UUID | None = None) -> bool: ...

    async def booked_starts_between(self, start: datetime, end: datetime) -> set[datetime]: ...

    async def commit(self) -> None: ...

    async def refresh(self, appointment: Appointment) -> None: ...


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
    ) -> None:
        self.repository = repository
        self.now_provider = now_provider
        self.fault_injector = fault_injector or BookingFaultInjector()
        self.telemetry = telemetry
        self.notifier = notifier or LoggingBookingNotifier()
        self.notification_timeout_seconds = notification_timeout_seconds
        self.max_days_ahead = max_days_ahead
        self.max_upcoming_per_owner = max_upcoming_per_owner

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
                    appointment.starts_at, exclude_id=appointment.id
                ):
                    raise SlotAlreadyBooked("This slot already has an active booking")

            appointment.is_deleted = False
            appointment.deleted_at = None
            await self.repository.commit()
            await self.repository.refresh(appointment)
            return appointment

    async def cancel(self, appointment_id: UUID, caller_id: str) -> None:
        with self._booking_span("cancel"):
            appointment = await self.repository.get(appointment_id, include_deleted=True)
            if appointment is None or appointment.is_deleted:
                raise AppointmentNotFound("Appointment was not found")
            _require_owner(appointment, caller_id, "cancel")
            if appointment.status == AppointmentStatus.CANCELLED.value:
                return

            appointment.status = AppointmentStatus.CANCELLED.value
            appointment.cancelled_at = self.now_provider().astimezone(UTC)
            await self.repository.commit()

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
