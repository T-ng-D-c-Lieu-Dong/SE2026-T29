from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta, timezone
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.config import Settings
from app.domain import AppointmentNotFound, BookingLimitReached, InvalidSlot
from app.models import DEFAULT_DOCTOR_ID, AppointmentStatus
from app.repositories import AppointmentRepository
from app.services.booking import (
    BOOKING_TIMEZONE,
    DEFAULT_MAX_DAYS_AHEAD,
    DEFAULT_MAX_UPCOMING_PER_OWNER,
    BookingService,
    normalize_start_time,
)
from app.services.fault_injection import BookingFaultInjector, InjectedBookingFault
from app.telemetry import TelemetryRuntime

NOW = datetime(2026, 10, 7, 3, 0, tzinfo=UTC)
OWNER = "owner-1"
SLOT = datetime(2026, 10, 10, 10, 0, tzinfo=BOOKING_TIMEZONE)


class FakeRepository:
    def __init__(self) -> None:
        self.created: tuple[str, datetime] | None = None
        self.appointment = None
        self.commits = 0
        self.upcoming = 0
        self.counted: list[tuple[str, datetime]] = []

    async def lock_and_count_upcoming(self, owner_id: str, after: datetime) -> int:
        self.counted.append((owner_id, after))
        return self.upcoming

    async def create(self, customer_name: str, starts_at: datetime, owner_id: str):
        self.created = (customer_name, starts_at)
        self.appointment = SimpleNamespace(
            id=uuid4(),
            customer_name=customer_name,
            owner_id=owner_id,
            owner_access_enabled=True,
            doctor_id=DEFAULT_DOCTOR_ID,
            starts_at=starts_at,
            status=AppointmentStatus.BOOKED.value,
            is_deleted=False,
            created_at=NOW,
            cancelled_at=None,
            deleted_at=None,
        )
        return self.appointment

    async def commit(self) -> None:
        self.commits += 1

    async def refresh(self, appointment) -> None:
        return None

    async def get(self, appointment_id, include_deleted: bool = False, for_update: bool = False):
        return self.appointment

    async def list(self, limit: int, offset: int, owner_id: str | None = None):
        items = [] if self.appointment is None else [self.appointment]
        return items[offset : offset + limit], len(items)

    async def booked_starts_between(self, start: datetime, end: datetime):
        if self.appointment is None or self.appointment.status != AppointmentStatus.BOOKED.value:
            return set()
        return {self.appointment.starts_at}


class FakeTelemetry:
    def __init__(self) -> None:
        self.operations: list[str] = []

    @contextmanager
    def booking_span(self, operation: str):
        self.operations.append(operation)
        yield


def test_normalize_start_time_converts_to_utc() -> None:
    starts_at = datetime(2026, 10, 10, 10, 0, tzinfo=BOOKING_TIMEZONE)

    normalized = normalize_start_time(starts_at, NOW)

    assert normalized == datetime(2026, 10, 10, 3, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    "starts_at",
    [
        datetime(2026, 10, 10, 10, 15, tzinfo=BOOKING_TIMEZONE),
        datetime(2026, 10, 10, 10, 30, 1, tzinfo=BOOKING_TIMEZONE),
        datetime(2026, 10, 7, 10, 0, tzinfo=BOOKING_TIMEZONE),
        datetime(2026, 10, 10, 10, 0),
    ],
)
def test_normalize_start_time_rejects_invalid_slots(starts_at: datetime) -> None:
    with pytest.raises(InvalidSlot):
        normalize_start_time(starts_at, NOW)


@pytest.mark.parametrize(
    "starts_at",
    [
        # Year 1 at +07:00 is still year 0 in UTC; the API parses offsets like this one.
        datetime(1, 1, 1, 0, 0, tzinfo=timezone(timedelta(hours=7))),
        # Already in the booking zone, so only the conversion to UTC overflows.
        datetime(1, 1, 1, 0, 0, tzinfo=BOOKING_TIMEZONE),
        # Late on 9999-12-31 UTC is already year 10000 in the booking zone.
        datetime(9999, 12, 31, 23, 30, tzinfo=UTC),
    ],
    ids=["year-1-fixed-offset", "year-1-booking-zone", "year-9999-utc"],
)
def test_normalize_start_time_rejects_times_outside_datetime_range(starts_at: datetime) -> None:
    with pytest.raises(InvalidSlot, match="outside the supported date range"):
        normalize_start_time(starts_at, NOW)


def test_normalize_start_time_accepts_the_last_slot_of_the_horizon() -> None:
    starts_at = NOW + timedelta(days=30)

    assert normalize_start_time(starts_at, NOW, max_days_ahead=30) == starts_at


def test_normalize_start_time_rejects_slots_beyond_the_horizon() -> None:
    with pytest.raises(InvalidSlot, match="at most 30 days ahead"):
        normalize_start_time(NOW + timedelta(days=30, minutes=30), NOW, max_days_ahead=30)


def test_booking_horizon_defaults_to_a_year_and_is_bounded() -> None:
    assert Settings().max_days_ahead == DEFAULT_MAX_DAYS_AHEAD == 365
    for invalid in (0, 3651):
        with pytest.raises(ValidationError):
            Settings(max_days_ahead=invalid)


def test_upcoming_limit_defaults_to_five_per_owner_and_is_bounded() -> None:
    assert Settings().max_upcoming_per_owner == DEFAULT_MAX_UPCOMING_PER_OWNER == 5
    for invalid in (0, 10_001):
        with pytest.raises(ValidationError):
            Settings(max_upcoming_per_owner=invalid)


async def test_create_uses_normalized_time_and_commits() -> None:
    repository = FakeRepository()
    telemetry = FakeTelemetry()
    service = BookingService(
        cast(AppointmentRepository, repository),
        now_provider=lambda: NOW,
        telemetry=cast(TelemetryRuntime, telemetry),
    )

    appointment = await service.create(
        "Cuong",
        datetime(2026, 10, 10, 10, 0, tzinfo=BOOKING_TIMEZONE),
        owner_id=OWNER,
    )

    assert repository.created == ("Cuong", datetime(2026, 10, 10, 3, 0, tzinfo=UTC))
    assert repository.commits == 1
    assert appointment.status == AppointmentStatus.BOOKED.value
    assert telemetry.operations == ["create"]


async def test_create_surfaces_repository_type_errors_instead_of_retrying() -> None:
    repository = FakeRepository()
    attempts: list[str] = []

    async def broken_create(customer_name: str, starts_at: datetime, owner_id: str):
        attempts.append(owner_id)
        raise TypeError("bug inside the repository")

    repository.create = broken_create  # type: ignore[method-assign]
    service = BookingService(cast(AppointmentRepository, repository), now_provider=lambda: NOW)

    with pytest.raises(TypeError, match="bug inside the repository"):
        await service.create(
            "Cuong",
            datetime(2026, 10, 10, 10, 0, tzinfo=BOOKING_TIMEZONE),
            owner_id=OWNER,
        )

    # A retry without owner_id made the repository fall back to the customer's name as owner.
    assert attempts == [OWNER]
    assert repository.commits == 0


async def test_create_injects_error_before_repository_write() -> None:
    repository = FakeRepository()
    injector = BookingFaultInjector(
        mode="error",
        until=NOW + timedelta(hours=1),
        now_provider=lambda: NOW,
        random_provider=lambda: 0.0,
    )
    service = BookingService(
        cast(AppointmentRepository, repository),
        now_provider=lambda: NOW,
        fault_injector=injector,
    )

    with pytest.raises(InjectedBookingFault):
        await service.create(
            "Cuong",
            datetime(2026, 10, 10, 10, 0, tzinfo=BOOKING_TIMEZONE),
            owner_id=OWNER,
        )

    assert repository.created is None
    assert repository.commits == 0
    assert repository.counted == []


def limited_service(repository: FakeRepository, limit: int) -> BookingService:
    return BookingService(
        cast(AppointmentRepository, repository),
        now_provider=lambda: NOW,
        max_upcoming_per_owner=limit,
    )


async def test_create_counts_the_owners_bookings_from_now_and_allows_the_last_one() -> None:
    repository = FakeRepository()
    repository.upcoming = 2

    await limited_service(repository, limit=3).create("Cuong", SLOT, owner_id=OWNER)

    assert repository.counted == [(OWNER, NOW)]
    assert repository.commits == 1


async def test_create_rejects_an_owner_at_the_limit_without_writing() -> None:
    repository = FakeRepository()
    repository.upcoming = 3

    with pytest.raises(BookingLimitReached, match="at most 3 upcoming bookings"):
        await limited_service(repository, limit=3).create("Cuong", SLOT, owner_id=OWNER)

    assert repository.created is None
    assert repository.commits == 0


async def test_create_validates_the_slot_before_counting() -> None:
    repository = FakeRepository()

    with pytest.raises(InvalidSlot):
        await limited_service(repository, limit=3).create(
            "Cuong", NOW - timedelta(hours=1), owner_id=OWNER
        )

    assert repository.counted == []


async def test_cancel_is_idempotent() -> None:
    repository = FakeRepository()
    telemetry = FakeTelemetry()
    service = BookingService(
        cast(AppointmentRepository, repository),
        now_provider=lambda: NOW,
        telemetry=cast(TelemetryRuntime, telemetry),
    )
    appointment = await service.create(
        "Cuong",
        datetime(2026, 10, 10, 10, 0, tzinfo=BOOKING_TIMEZONE),
        owner_id=OWNER,
    )

    await service.cancel(appointment.id, caller_id=OWNER)
    await service.cancel(appointment.id, caller_id=OWNER)

    assert appointment.status == AppointmentStatus.CANCELLED.value
    assert appointment.cancelled_at == NOW
    assert repository.commits == 2
    assert telemetry.operations == ["create", "cancel", "cancel"]


async def test_cancel_unknown_appointment() -> None:
    repository = FakeRepository()
    service = BookingService(cast(AppointmentRepository, repository), now_provider=lambda: NOW)

    with pytest.raises(AppointmentNotFound):
        await service.cancel(uuid4(), caller_id=OWNER)


async def test_available_slots_excludes_booked_slot() -> None:
    repository = FakeRepository()
    service = BookingService(cast(AppointmentRepository, repository), now_provider=lambda: NOW)
    booked = await service.create(
        "Cuong",
        datetime(2026, 10, 10, 10, 0, tzinfo=BOOKING_TIMEZONE),
        owner_id=OWNER,
    )

    slots = await service.available_slots(date(2026, 10, 10))

    assert booked.starts_at.astimezone(BOOKING_TIMEZONE) not in slots
    assert len(slots) == 47


@pytest.mark.parametrize("day", [date.min, date.max], ids=["first-day", "last-day"])
async def test_available_slots_rejects_days_outside_datetime_range(day: date) -> None:
    repository = FakeRepository()
    service = BookingService(cast(AppointmentRepository, repository), now_provider=lambda: NOW)

    with pytest.raises(InvalidSlot, match="outside the supported date range"):
        await service.available_slots(day)


async def test_available_slots_stop_at_the_booking_horizon() -> None:
    repository = FakeRepository()
    service = BookingService(
        cast(AppointmentRepository, repository), now_provider=lambda: NOW, max_days_ahead=1
    )

    last_day = await service.available_slots(date(2026, 10, 8))
    beyond = await service.available_slots(date(2026, 10, 9))

    assert last_day[-1] == datetime(2026, 10, 8, 10, 0, tzinfo=BOOKING_TIMEZONE)
    assert beyond == []
