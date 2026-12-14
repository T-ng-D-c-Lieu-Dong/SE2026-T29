"""Working hours and slots of a doctor, in the clinic's timezone. No I/O here."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from itertools import pairwise
from zoneinfo import ZoneInfo

from app.domain import InvalidSchedule, InvalidSlot

BOOKING_TIMEZONE = ZoneInfo("Asia/Ho_Chi_Minh")
MINUTES_PER_DAY = 24 * 60
WEEKDAY_NAMES = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_CLOCK = re.compile(r"(\d{2}):(\d{2})")


@dataclass(frozen=True, slots=True, order=True)
class WorkingHours:
    """A block of a weekday, in minutes from local midnight; Monday is 0."""

    weekday: int
    start_minute: int
    end_minute: int


MORNING_SHIFT = (7 * 60 + 30, 11 * 60 + 30)
AFTERNOON_SHIFT = (13 * 60 + 30, 16 * 60 + 30)

# The clinic's hours, given to a doctor the administrator adds without hours of their own:
# Monday to Friday 07:30-11:30 and 13:30-16:30, Saturday 07:30-11:30.
DEFAULT_WORKING_HOURS: tuple[WorkingHours, ...] = (
    *(
        WorkingHours(weekday, start, end)
        for weekday in range(5)
        for start, end in (MORNING_SHIFT, AFTERNOON_SHIFT)
    ),
    WorkingHours(5, *MORNING_SHIFT),
)


def parse_clock(value: str, *, end_of_day: bool = False) -> int:
    """Minutes from midnight of "HH:MM"; "24:00" only where a block ends at midnight."""
    match = _CLOCK.fullmatch(value)
    if match is None:
        raise InvalidSchedule(f"{value!r} is not a time in HH:MM format")
    hours, minutes = int(match[1]), int(match[2])
    total = hours * 60 + minutes
    if end_of_day and total == MINUTES_PER_DAY:
        return total
    if hours > 23 or minutes > 59:
        raise InvalidSchedule(f"{value!r} is not a time of day")
    return total


def format_clock(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def validate_working_hours(hours: Iterable[WorkingHours]) -> list[WorkingHours]:
    """Blocks sorted by weekday and start; overlapping or empty blocks are rejected."""
    ordered = sorted(hours)
    for block in ordered:
        if not 0 <= block.weekday <= 6:
            raise InvalidSchedule("weekday must be between 0 (Monday) and 6 (Sunday)")
        if not 0 <= block.start_minute < block.end_minute <= MINUTES_PER_DAY:
            raise InvalidSchedule(
                f"{WEEKDAY_NAMES[block.weekday]}: a block must end after it starts"
            )
    for previous, current in pairwise(ordered):
        if current.weekday == previous.weekday and current.start_minute < previous.end_minute:
            raise InvalidSchedule(f"{WEEKDAY_NAMES[current.weekday]}: working hours overlap")
    return ordered


def slot_starts(day: date, hours: Iterable[WorkingHours], slot_minutes: int) -> list[datetime]:
    """Local start times of the day's slots. A slot that would run past its block is left out."""
    midnight = datetime.combine(day, time(0, 0), tzinfo=BOOKING_TIMEZONE)
    starts: list[datetime] = []
    for block in sorted(block for block in hours if block.weekday == day.weekday()):
        minute = block.start_minute
        while minute + slot_minutes <= block.end_minute:
            starts.append(midnight + timedelta(minutes=minute))
            minute += slot_minutes
    return starts


def local_day_bounds(day: date) -> tuple[datetime, datetime]:
    """[start, end) of a local calendar day, in UTC."""
    local_start = datetime.combine(day, time(0, 0), tzinfo=BOOKING_TIMEZONE)
    try:
        return local_start.astimezone(UTC), (local_start + timedelta(days=1)).astimezone(UTC)
    except OverflowError as exc:
        # date.min starts before year 1 in UTC and date.max ends after year 9999.
        raise InvalidSlot("date is outside the supported date range") from exc


def normalize_visit_start(starts_at: datetime, now: datetime, max_days_ahead: int) -> datetime:
    """The start in UTC, if it is aware, in the future and within the booking window."""
    if starts_at.tzinfo is None or starts_at.utcoffset() is None:
        raise InvalidSlot("starts_at must include a UTC offset")
    try:
        normalized = starts_at.astimezone(UTC)
        starts_at.astimezone(BOOKING_TIMEZONE)
    except OverflowError as exc:
        raise InvalidSlot("starts_at is outside the supported date range") from exc
    now_utc = now.astimezone(UTC)
    if normalized <= now_utc:
        raise InvalidSlot("starts_at must be in the future")
    if normalized > now_utc + timedelta(days=max_days_ahead):
        raise InvalidSlot(f"starts_at must be at most {max_days_ahead} days ahead")
    return normalized


def overlaps(
    start: datetime, end: datetime, intervals: Iterable[tuple[datetime, datetime]]
) -> bool:
    return any(other_start < end and start < other_end for other_start, other_end in intervals)
