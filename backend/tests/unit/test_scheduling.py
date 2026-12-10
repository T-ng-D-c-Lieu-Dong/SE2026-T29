from datetime import UTC, date, datetime, timedelta

import pytest

from app.domain import InvalidSchedule, InvalidSlot
from app.schemas.clinic import WorkingHoursBlock
from app.services.scheduling import (
    BOOKING_TIMEZONE,
    WorkingHours,
    format_clock,
    local_day_bounds,
    normalize_visit_start,
    overlaps,
    parse_clock,
    slot_starts,
    validate_working_hours,
)

MONDAY = date(2026, 12, 14)
NOW = datetime(2026, 12, 10, 8, 0, tzinfo=UTC)


def local(hour: int, minute: int = 0, day: date = MONDAY) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=BOOKING_TIMEZONE)


@pytest.mark.parametrize(("text", "minutes"), [("00:00", 0), ("07:30", 450), ("23:59", 1439)])
def test_parse_clock_reads_hours_and_minutes(text: str, minutes: int) -> None:
    assert parse_clock(text) == minutes
    assert format_clock(minutes) == text


def test_midnight_as_24_00_only_ends_a_block() -> None:
    assert parse_clock("24:00", end_of_day=True) == 1440
    with pytest.raises(InvalidSchedule):
        parse_clock("24:00")


@pytest.mark.parametrize("text", ["7:30", "07:60", "25:00", "24:01", "ab:cd", "07:30:00"])
def test_parse_clock_rejects_anything_else(text: str) -> None:
    with pytest.raises(InvalidSchedule):
        parse_clock(text, end_of_day=True)


def test_working_hours_are_sorted_and_may_touch_but_not_overlap() -> None:
    hours = validate_working_hours(
        [WorkingHours(0, 780, 960), WorkingHours(0, 450, 690), WorkingHours(0, 690, 720)]
    )
    assert hours == [
        WorkingHours(0, 450, 690),
        WorkingHours(0, 690, 720),
        WorkingHours(0, 780, 960),
    ]

    with pytest.raises(InvalidSchedule, match="Monday: working hours overlap"):
        validate_working_hours([WorkingHours(0, 450, 700), WorkingHours(0, 690, 720)])


@pytest.mark.parametrize(
    "block", [WorkingHours(7, 0, 60), WorkingHours(1, 60, 60), WorkingHours(1, 0, 1441)]
)
def test_working_hours_must_be_a_real_block_of_a_weekday(block: WorkingHours) -> None:
    with pytest.raises(InvalidSchedule):
        validate_working_hours([block])


def test_slots_fill_each_block_without_running_past_its_end() -> None:
    hours = [WorkingHours(0, 450, 540), WorkingHours(0, 600, 640), WorkingHours(1, 0, 1440)]

    starts = slot_starts(MONDAY, hours, 20)

    # 07:30-09:00 gives 4 slots (08:50 would end at 09:10); 10:00-10:40 gives 2.
    assert starts == [
        local(7, 30),
        local(7, 50),
        local(8, 10),
        local(8, 30),
        local(10, 0),
        local(10, 20),
    ]
    assert slot_starts(MONDAY + timedelta(days=2), hours, 20) == []


def test_a_block_until_midnight_offers_its_last_slot() -> None:
    starts = slot_starts(MONDAY, [WorkingHours(0, 23 * 60, 1440)], 30)

    assert starts == [local(23, 0), local(23, 30)]


def test_the_local_day_in_utc_starts_at_17_00_the_day_before() -> None:
    start, end = local_day_bounds(MONDAY)

    assert start == datetime(2026, 12, 13, 17, 0, tzinfo=UTC)
    assert end - start == timedelta(days=1)
    with pytest.raises(InvalidSlot):
        local_day_bounds(date.min)


def test_a_visit_start_must_be_aware_future_and_inside_the_window() -> None:
    assert normalize_visit_start(local(9), NOW, 30) == datetime(2026, 12, 14, 2, 0, tzinfo=UTC)

    with pytest.raises(InvalidSlot, match="UTC offset"):
        normalize_visit_start(datetime(2026, 12, 14, 9, 0), NOW, 30)
    with pytest.raises(InvalidSlot, match="future"):
        normalize_visit_start(NOW, NOW, 30)
    with pytest.raises(InvalidSlot, match="at most 3 days"):
        normalize_visit_start(local(9), NOW, 3)


def test_intervals_that_only_touch_do_not_overlap() -> None:
    busy = [(local(9), local(9, 30))]

    assert overlaps(local(9, 15), local(9, 45), busy)
    assert overlaps(local(8, 45), local(9, 15), busy)
    assert not overlaps(local(9, 30), local(10), busy)
    assert not overlaps(local(8, 30), local(9), busy)


def test_working_hours_round_trip_through_the_api_schema() -> None:
    block = WorkingHoursBlock(weekday=4, start="13:30", end="24:00")

    assert block.to_hours() == WorkingHours(4, 810, 1440)
    assert WorkingHoursBlock.from_hours(block.to_hours()) == block
