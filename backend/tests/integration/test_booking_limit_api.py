"""One identity holds at most BOOKING_MAX_UPCOMING_PER_OWNER upcoming bookings."""

import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select

from app.config import get_settings
from app.models import Appointment, AppointmentStatus
from app.repositories import AppointmentRepository
from app.services.booking import BOOKING_TIMEZONE

pytestmark = pytest.mark.integration

URL = "/api/appointments"
LIMIT = 3
OWNER = {"X-User-Id": "spammer"}
LIMIT_REACHED = {
    "detail": f"One identity may hold at most {LIMIT} upcoming bookings",
    "code": "booking_limit_reached",
}


@pytest.fixture(autouse=True)
def small_limit(monkeypatch) -> Iterator[None]:
    monkeypatch.setenv("BOOKING_MAX_UPCOMING_PER_OWNER", str(LIMIT))
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def slot(index: int) -> datetime:
    day = datetime.now(BOOKING_TIMEZONE).date() + timedelta(days=2)
    midnight = datetime.combine(day, datetime.min.time(), tzinfo=BOOKING_TIMEZONE)
    return midnight + timedelta(minutes=30 * index)


async def book(client: AsyncClient, index: int, headers: dict[str, str] = OWNER) -> Response:
    return await client.post(
        URL,
        json={"customer_name": f"Khach {index}", "starts_at": slot(index).isoformat()},
        headers=headers,
    )


async def active_bookings(test_session_factory) -> int:
    async with test_session_factory() as session:
        total = await session.scalar(
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.owner_id == OWNER["X-User-Id"],
                Appointment.status == AppointmentStatus.BOOKED.value,
                Appointment.is_deleted.is_(False),
            )
        )
    return int(total or 0)


async def test_booking_past_the_limit_is_rejected_and_leaves_the_slot_free(
    client, test_session_factory
) -> None:
    for index in range(LIMIT):
        assert (await book(client, index)).status_code == 201

    response = await book(client, LIMIT)

    assert response.status_code == 409
    assert response.json() == LIMIT_REACHED
    assert await active_bookings(test_session_factory) == LIMIT
    assert (await book(client, LIMIT, headers={"X-User-Id": "someone-else"})).status_code == 201


async def test_cancelling_or_deleting_a_booking_frees_a_place(client) -> None:
    ids = [(await book(client, index)).json()["id"] for index in range(LIMIT)]

    cancelled = await client.delete(f"{URL}/{ids[0]}", headers=OWNER)
    assert cancelled.status_code == 204
    assert (await book(client, LIMIT)).status_code == 201

    deleted = await client.patch(f"{URL}/{ids[1]}/soft-delete", headers=OWNER)
    assert deleted.status_code == 200
    assert (await book(client, LIMIT + 1)).status_code == 201

    assert (await book(client, LIMIT + 2)).json() == LIMIT_REACHED


async def test_bookings_that_already_started_do_not_count(client, test_session_factory) -> None:
    yesterday = datetime.now(UTC) - timedelta(days=1)
    async with test_session_factory() as session:
        session.add_all(
            Appointment(
                customer_name=f"Khach cu {index}",
                owner_id=OWNER["X-User-Id"],
                owner_access_enabled=True,
                starts_at=yesterday - timedelta(hours=index),
            )
            for index in range(LIMIT)
        )
        await session.commit()

    for index in range(LIMIT):
        assert (await book(client, index)).status_code == 201


async def test_restoring_a_booking_counts_against_the_limit(client) -> None:
    first = (await book(client, 0)).json()["id"]
    assert (await client.patch(f"{URL}/{first}/soft-delete", headers=OWNER)).status_code == 200
    later = [(await book(client, index)).json()["id"] for index in range(1, LIMIT + 1)]

    refused = await client.patch(f"{URL}/{first}/restore", headers=OWNER)

    assert refused.status_code == 409
    assert refused.json() == LIMIT_REACHED
    assert (await client.delete(f"{URL}/{later[0]}", headers=OWNER)).status_code == 204
    assert (await client.patch(f"{URL}/{first}/restore", headers=OWNER)).status_code == 200


async def test_concurrent_bookings_cannot_overshoot_the_limit(
    client, test_session_factory, monkeypatch
) -> None:
    for index in range(LIMIT - 1):
        assert (await book(client, index)).status_code == 201
    insert = AppointmentRepository.create

    async def slow_insert(self, *args, **kwargs):
        # Keeps the gap between counting and inserting open until every request has counted.
        # Without the per-owner lock all ten then see LIMIT - 1 bookings and each one books.
        await asyncio.sleep(0.2)
        return await insert(self, *args, **kwargs)

    monkeypatch.setattr(AppointmentRepository, "create", slow_insert)
    responses = await asyncio.gather(*(book(client, LIMIT + index) for index in range(10)))

    assert sorted(response.status_code for response in responses) == [201] + [409] * 9
    rejected = [response.json() for response in responses if response.status_code == 409]
    assert rejected == [LIMIT_REACHED] * 9
    assert await active_bookings(test_session_factory) == LIMIT
