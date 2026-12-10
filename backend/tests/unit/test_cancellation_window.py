from datetime import UTC, datetime, timedelta

from app.services.booking import cancellable_until

DEADLINE = timedelta(minutes=120)
GRACE = timedelta(minutes=15)
STARTS = datetime(2026, 12, 14, 9, 0, tzinfo=UTC)


def test_a_visit_booked_early_closes_two_hours_before_it_starts() -> None:
    booked = STARTS - timedelta(days=3)

    assert cancellable_until(STARTS, booked, DEADLINE, GRACE) == STARTS - DEADLINE


def test_a_visit_booked_late_stays_open_for_the_grace_period() -> None:
    booked = STARTS - timedelta(minutes=50)

    assert cancellable_until(STARTS, booked, DEADLINE, GRACE) == booked + GRACE


def test_the_grace_period_never_runs_past_the_start() -> None:
    booked = STARTS - timedelta(minutes=5)

    assert cancellable_until(STARTS, booked, DEADLINE, GRACE) == STARTS


def test_without_a_grace_period_a_late_booking_is_closed_from_the_start() -> None:
    booked = STARTS - timedelta(minutes=50)

    # The last moment is the booking itself, already past by the time anyone asks.
    assert cancellable_until(STARTS, booked, DEADLINE, timedelta(0)) == booked
