"""Who is free when, for the public booking page: by day, by doctor, with their rooms."""

from __future__ import annotations

from datetime import datetime

import pytest
from clinic_support import add_doctor, add_patient, add_specialty, at, insert_visit, local_day
from sqlalchemy import update

from app.models import AppointmentStatus, Doctor, DoctorTimeOff, Room
from app.services.scheduling import BOOKING_TIMEZONE, WorkingHours

pytestmark = pytest.mark.integration


def every_day(start: tuple[int, int], end: tuple[int, int]) -> list[WorkingHours]:
    return [
        WorkingHours(weekday, start[0] * 60 + start[1], end[0] * 60 + end[1])
        for weekday in range(7)
    ]


def starts(slots: list[dict[str, str]]) -> list[str]:
    return [datetime.fromisoformat(slot["starts_at"]).strftime("%H:%M") for slot in slots]


async def put_in_room(factory, doctor: Doctor, *, code: str, name: str, floor: int) -> None:
    async with factory() as session:
        room = Room(code=code, name=name, floor=floor)
        session.add(room)
        await session.flush()
        await session.execute(
            update(Doctor).where(Doctor.id == doctor.id).values(room_id=room.id, room=code)
        )
        await session.commit()


async def add_time_off(factory, doctor: Doctor, starts_at: datetime, ends_at: datetime) -> None:
    async with factory() as session:
        session.add(DoctorTimeOff(doctor_id=doctor.id, starts_at=starts_at, ends_at=ends_at))
        await session.commit()


async def test_a_day_lists_who_works_by_room_with_their_free_slots(
    make_client, test_session_factory
) -> None:
    factory = test_session_factory
    heart = await add_specialty(factory, name="Tim mạch")
    skin = await add_specialty(factory, name="Da liễu")
    tomorrow = local_day(1)

    an = await add_doctor(
        factory, heart, full_name="BS. An", slot_minutes=20, hours=every_day((7, 30), (9, 0))
    )
    await put_in_room(factory, an, code="P.101", name="Phòng tim mạch", floor=1)
    full = await add_doctor(
        factory, heart, full_name="BS. Bình", slot_minutes=30, hours=every_day((7, 30), (8, 30))
    )
    chi = await add_doctor(
        factory,
        skin,
        full_name="BS. Chi",
        title="ThS.BS",
        room="P.202",
        slot_minutes=30,
        hours=every_day((13, 0), (14, 0)),
    )
    other_day = (tomorrow.weekday() + 1) % 7
    await add_doctor(
        factory, heart, full_name="BS. Dũng", hours=[WorkingHours(other_day, 7 * 60, 11 * 60)]
    )
    away = await add_doctor(factory, heart, full_name="BS. Em")
    await add_doctor(factory, heart, full_name="BS. Nghỉ", active=False)
    removed = await add_doctor(factory, heart, full_name="BS. Đã xoá")
    async with factory() as session:
        await session.execute(
            update(Doctor)
            .where(Doctor.id == removed.id)
            .values(removed_at=datetime.now(BOOKING_TIMEZONE))
        )
        await session.commit()

    user, patient = await add_patient(factory)
    await insert_visit(factory, doctor=an, user=user, patient=patient, starts_at=at(7, 50))
    # A cancelled visit gives its slot back.
    await insert_visit(
        factory,
        doctor=an,
        user=user,
        patient=patient,
        starts_at=at(8, 10),
        status=AppointmentStatus.CANCELLED,
    )
    for hour, minute in ((7, 30), (8, 0)):
        await insert_visit(
            factory, doctor=full, user=user, patient=patient, starts_at=at(hour, minute)
        )
    # Time off takes An's last slot, and all of Em's day.
    await add_time_off(factory, an, at(8, 30), at(9, 0))
    await add_time_off(factory, away, at(0, 0), at(0, 0, days=2))

    client = make_client()
    response = await client.get(f"/api/availability?date={tomorrow}")

    assert response.status_code == 200, response.text
    found = response.json()
    # By room, and the doctor without one last; nobody off that day, inactive or removed.
    assert [entry["doctor"]["full_name"] for entry in found] == ["BS. An", "BS. Chi", "BS. Bình"]
    first, second, third = found
    assert first["doctor"] == {
        "id": str(an.id),
        "full_name": "BS. An",
        "title": None,
        "specialty_id": str(heart.id),
        "specialty_name": "Tim mạch",
        "slot_minutes": 20,
    }
    assert first["room"] == {"code": "P.101", "name": "Phòng tim mạch", "floor": 1}
    assert starts(first["slots"]) == ["07:30", "08:10"]
    assert first["slots"][0]["starts_at"].endswith("+07:00")
    assert second["doctor"]["id"] == str(chi.id)
    assert second["room"] == {"code": "P.202", "name": None, "floor": None}
    assert starts(second["slots"]) == ["13:00", "13:30"]
    # Fully booked: still there, so the page can say so.
    assert third["room"] is None
    assert third["slots"] == []

    skin_only = (
        await client.get(f"/api/availability?date={tomorrow}&specialty_id={skin.id}")
    ).json()
    assert [entry["doctor"]["full_name"] for entry in skin_only] == ["BS. Chi"]


async def test_the_days_count_free_slots_from_today_like_the_day_lists(
    make_client, test_session_factory
) -> None:
    factory = test_session_factory
    heart = await add_specialty(factory, name="Tim mạch")
    skin = await add_specialty(factory, name="Da liễu")
    # 07:30-09:00 in 20 minutes: four slots a day.
    an = await add_doctor(factory, heart, slot_minutes=20, hours=every_day((7, 30), (9, 0)))
    await add_doctor(factory, skin, full_name="BS. Chi", hours=every_day((13, 0), (14, 0)))
    user, patient = await add_patient(factory)
    await insert_visit(factory, doctor=an, user=user, patient=patient, starts_at=at(8, 10))
    client = make_client()

    response = await client.get(f"/api/availability/days?days=3&specialty_id={heart.id}")

    assert response.status_code == 200, response.text
    days = response.json()
    assert [entry["date"] for entry in days] == [str(local_day(offset)) for offset in range(3)]
    assert [entry["free_slots"] for entry in days[1:]] == [3, 4]
    # Today counts only what has not started yet: whatever the hour, the same as the day's list.
    for entry in days:
        listed = (
            await client.get(f"/api/availability?date={entry['date']}&specialty_id={heart.id}")
        ).json()
        assert entry["free_slots"] == sum(len(doctor["slots"]) for doctor in listed)
    now = datetime.now(BOOKING_TIMEZONE)
    today = (await client.get(f"/api/availability?date={local_day(0)}")).json()
    assert all(
        datetime.fromisoformat(slot["starts_at"]) > now
        for doctor in today
        for slot in doctor["slots"]
    )

    every_specialty = (await client.get("/api/availability/days?days=3")).json()
    assert every_specialty[2]["free_slots"] == 4 + 2

    fortnight = (await client.get("/api/availability/days")).json()
    assert len(fortnight) == 14
    assert fortnight[-1]["date"] == str(local_day(13))


async def test_availability_checks_its_query(make_client) -> None:
    client = make_client()

    assert (await client.get("/api/availability")).status_code == 422
    assert (await client.get("/api/availability?date=2026-13-01")).status_code == 422
    assert (
        await client.get(f"/api/availability?date={local_day()}&specialty_id=not-an-id")
    ).status_code == 422
    for days in (0, 32):
        assert (await client.get(f"/api/availability/days?days={days}")).status_code == 422
    # Past days and days beyond the booking window have nobody free.
    assert (await client.get(f"/api/availability?date={local_day(-1)}")).json() == []
    assert (await client.get(f"/api/availability?date={local_day(400)}")).json() == []
