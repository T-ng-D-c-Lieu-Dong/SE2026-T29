"""The doctor catalog on PostgreSQL: listings, administration, free slots and time off."""

from __future__ import annotations

from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from clinic_support import (
    PASSWORD,
    add_doctor,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    local_day,
    sign_in,
    unique_email,
)
from sqlalchemy import select

from app.models import Appointment, AppointmentStatus, User, UserRole
from app.services.scheduling import BOOKING_TIMEZONE, WorkingHours

pytestmark = pytest.mark.integration


def starts(slots: list[dict[str, str]]) -> list[str]:
    return [datetime.fromisoformat(slot["starts_at"]).strftime("%H:%M") for slot in slots]


async def admin_client(make_client, factory):
    return await sign_in(make_client(), (await add_staff(factory, UserRole.ADMIN)).email)


async def test_the_catalog_lists_only_what_patients_can_book(
    make_client, test_session_factory
) -> None:
    heart = await add_specialty(test_session_factory, name="Tim mạch")
    skin = await add_specialty(test_session_factory, name="Da liễu")
    on_duty = await add_doctor(test_session_factory, heart, full_name="BS. An")
    await add_doctor(test_session_factory, heart, full_name="BS. Nghỉ", active=False)
    await add_doctor(test_session_factory, skin, full_name="BS. Lan")
    client = make_client()

    specialties = (await client.get("/api/specialties")).json()
    heart_doctors = (await client.get(f"/api/doctors?specialty_id={heart.id}")).json()
    every_doctor = (await client.get("/api/doctors")).json()

    # The default specialty that holds bookings from before doctors is never listed.
    assert [specialty["name"] for specialty in specialties] == ["Da liễu", "Tim mạch"]
    assert [doctor["full_name"] for doctor in heart_doctors] == ["BS. An"]
    assert heart_doctors[0]["specialty"] == {"id": str(heart.id), "name": "Tim mạch"}
    assert heart_doctors[0]["working_hours"][0] == {"weekday": 0, "start": "00:00", "end": "24:00"}
    assert {doctor["full_name"] for doctor in every_doctor} == {"BS. An", "BS. Lan"}
    assert (await client.get(f"/api/doctors/{on_duty.id}")).status_code == 200


async def test_inactive_and_default_doctors_are_not_found(
    make_client, test_session_factory
) -> None:
    resting = await add_doctor(
        test_session_factory, await add_specialty(test_session_factory), active=False
    )
    client = make_client()

    for doctor_id in (resting.id, "00000000-0000-4000-8000-000000000002"):
        response = await client.get(f"/api/doctors/{doctor_id}")
        assert response.status_code == 404
        slots = await client.get(f"/api/doctors/{doctor_id}/slots?date={local_day()}")
        assert slots.status_code == 404


async def test_slots_follow_the_hours_and_skip_booked_and_overlapping_ones(
    make_client, test_session_factory
) -> None:
    morning = [WorkingHours(weekday, 7 * 60 + 30, 9 * 60) for weekday in range(7)]
    doctor = await add_doctor(
        test_session_factory,
        await add_specialty(test_session_factory),
        slot_minutes=20,
        hours=morning,
    )
    user, patient = await add_patient(test_session_factory)
    await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(7, 50)
    )
    # A cancelled visit gives its slot back.
    await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=at(8, 10),
        status=AppointmentStatus.CANCELLED,
    )

    response = await make_client().get(f"/api/doctors/{doctor.id}/slots?date={local_day()}")

    assert response.status_code == 200
    # 07:30-09:00 in 20 minutes: 08:50 would end after 09:00, so the last one is 08:30.
    assert starts(response.json()) == ["07:30", "08:10", "08:30"]
    first = response.json()[0]
    assert datetime.fromisoformat(first["ends_at"]) - datetime.fromisoformat(
        first["starts_at"]
    ) == timedelta(minutes=20)
    assert first["starts_at"].endswith("+07:00")


async def test_no_slots_in_the_past_or_beyond_the_booking_window(
    make_client, test_session_factory
) -> None:
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    client = make_client()

    yesterday = await client.get(f"/api/doctors/{doctor.id}/slots?date={local_day(-1)}")
    far = await client.get(f"/api/doctors/{doctor.id}/slots?date={local_day(400)}")
    today = await client.get(f"/api/doctors/{doctor.id}/slots?date={local_day(0)}")

    assert yesterday.json() == []
    assert far.json() == []
    now = datetime.now(BOOKING_TIMEZONE)
    assert all(datetime.fromisoformat(slot["starts_at"]) > now for slot in today.json())


async def test_an_administrator_manages_specialties_and_doctors(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)

    specialty = await admin.post(
        "/api/admin/specialties",
        json={"code": "nhi-khoa", "name": " Nhi khoa ", "description": "Trẻ em"},
    )
    duplicate = await admin.post("/api/admin/specialties", json={"code": "nhi-khoa", "name": "X"})
    assert specialty.status_code == 201, specialty.text
    assert specialty.json()["name"] == "Nhi khoa"
    assert duplicate.status_code == 409
    specialty_id = specialty.json()["id"]

    doctor = await admin.post(
        "/api/admin/doctors",
        json={
            "specialty_id": specialty_id,
            "full_name": "BS. Hà",
            "title": "BS.CKI",
            "slot_minutes": 15,
            "working_hours": [
                {"weekday": 0, "start": "13:30", "end": "16:30"},
                {"weekday": 0, "start": "07:30", "end": "11:30"},
            ],
            "account": {"email": unique_email("doctor"), "password": PASSWORD},
        },
    )
    assert doctor.status_code == 201, doctor.text
    assert [(block["start"], block["end"]) for block in doctor.json()["working_hours"]] == [
        ("07:30", "11:30"),
        ("13:30", "16:30"),
    ]
    doctor_id = doctor.json()["id"]

    overlapping = await admin.put(
        f"/api/admin/doctors/{doctor_id}/working-hours",
        json={
            "working_hours": [
                {"weekday": 2, "start": "07:00", "end": "10:00"},
                {"weekday": 2, "start": "09:30", "end": "11:00"},
            ]
        },
    )
    assert overlapping.status_code == 422
    assert "overlap" in overlapping.json()["detail"]

    replaced = await admin.put(
        f"/api/admin/doctors/{doctor_id}/working-hours",
        json={"working_hours": [{"weekday": 5, "start": "08:00", "end": "12:00"}]},
    )
    assert replaced.json()["working_hours"] == [{"weekday": 5, "start": "08:00", "end": "12:00"}]

    room = await admin.post("/api/admin/rooms", json={"code": f"P.{uuid4().hex[:6]}"})
    moved = await admin.patch(
        f"/api/admin/doctors/{doctor_id}", json={"room_id": room.json()["id"]}
    )
    nulled = await admin.patch(f"/api/admin/doctors/{doctor_id}", json={"full_name": None})
    retired = await admin.patch(f"/api/admin/doctors/{doctor_id}", json={"is_active": False})
    assert moved.json()["room"] == room.json()["code"]
    assert moved.json()["room_id"] == room.json()["id"]
    assert nulled.status_code == 422
    assert retired.json()["is_active"] is False
    assert (await make_client().get(f"/api/doctors/{doctor_id}")).status_code == 404
    listed = (await admin.get("/api/admin/doctors")).json()
    assert [doctor["is_active"] for doctor in listed] == [False]


async def test_a_new_doctor_comes_with_the_account_that_receives_their_visits(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory, name="Tim mạch")
    email = unique_email("doctor")

    created = await admin.post(
        "/api/admin/doctors",
        json={
            "specialty_id": str(specialty.id),
            "full_name": "Nguyễn Văn An",
            "title": "ThS.BS",
            "slot_minutes": 15,
            "account": {"email": email.upper(), "password": PASSWORD},
        },
    )

    assert created.status_code == 201, created.text
    body = created.json()
    assert body["has_account"] is True
    assert body["account_email"] == email
    # No hours given: the clinic's, Monday to Friday twice a day and Saturday morning.
    assert len(body["working_hours"]) == 11
    assert body["working_hours"][:2] == [
        {"weekday": 0, "start": "07:30", "end": "11:30"},
        {"weekday": 0, "start": "13:30", "end": "16:30"},
    ]
    assert body["working_hours"][-1] == {"weekday": 5, "start": "07:30", "end": "11:30"}

    doctor = await sign_in(make_client(), email)
    me = (await doctor.get("/api/auth/me")).json()
    assert me["role"] == "doctor"
    assert me["doctor"] == {
        "id": body["id"],
        "full_name": "Nguyễn Văn An",
        "specialty_name": "Tim mạch",
        "title": "ThS.BS",
        "room": None,
    }
    day_list = await doctor.get(f"/api/staff/appointments?date={local_day(0)}")
    assert day_list.status_code == 200, day_list.text
    staff = (await admin.get("/api/admin/staff")).json()
    assert [
        (member["email"], member["doctor_id"]) for member in staff if member["role"] == "doctor"
    ] == [(email, body["id"])]


async def test_a_doctor_and_their_account_are_added_together_or_not_at_all(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    taken = await add_staff(test_session_factory, UserRole.RECEPTIONIST)
    unknown_email, overlap_email = unique_email("doctor"), unique_email("doctor")

    def doctor(email: str, **changes: object) -> dict[str, object]:
        return {
            "specialty_id": str(specialty.id),
            "full_name": "BS. Bình",
            "account": {"email": email, "password": PASSWORD},
            **changes,
        }

    email_taken = await admin.post("/api/admin/doctors", json=doctor(taken.email))
    unknown_specialty = await admin.post(
        "/api/admin/doctors", json=doctor(unknown_email, specialty_id=str(uuid4()))
    )
    overlapping_hours = await admin.post(
        "/api/admin/doctors",
        json=doctor(
            overlap_email,
            working_hours=[
                {"weekday": 1, "start": "07:00", "end": "10:00"},
                {"weekday": 1, "start": "09:00", "end": "11:00"},
            ],
        ),
    )
    no_account = await admin.post(
        "/api/admin/doctors", json={"specialty_id": str(specialty.id), "full_name": "BS. Bình"}
    )
    short_password = await admin.post(
        "/api/admin/doctors",
        json=doctor(unique_email("doctor"), account={"email": "a@b.test", "password": "short"}),
    )

    assert email_taken.status_code == 409
    assert email_taken.json()["code"] == "email_taken"
    assert unknown_specialty.status_code == 404
    assert overlapping_hours.status_code == 422
    assert no_account.status_code == 422
    assert short_password.status_code == 422
    # Nothing was kept from the refused requests: no doctor, and no account without a doctor.
    assert (await admin.get("/api/admin/doctors")).json() == []
    async with test_session_factory() as session:
        emails = await session.scalars(
            select(User.email).where(User.email.in_([unknown_email, overlap_email]))
        )
        assert list(emails) == []


@pytest.mark.parametrize(
    "block",
    [
        {"weekday": 7, "start": "07:00", "end": "08:00"},
        {"weekday": 1, "start": "08:00", "end": "08:00"},
        {"weekday": 1, "start": "24:00", "end": "24:00"},
        {"weekday": 1, "start": "07:60", "end": "09:00"},
        {"weekday": 1, "start": "7:00", "end": "09:00"},
    ],
)
async def test_invalid_working_hours_are_refused(make_client, test_session_factory, block) -> None:
    admin = await admin_client(make_client, test_session_factory)
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))

    response = await admin.put(
        f"/api/admin/doctors/{doctor.id}/working-hours", json={"working_hours": [block]}
    )

    assert response.status_code == 422


async def test_time_off_cancels_the_visits_it_covers_and_hides_its_slots(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty)
    colleague = await add_doctor(test_session_factory, specialty, full_name="BS. Bình")
    user, patient = await add_patient(test_session_factory)
    inside = await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(9, 0)
    )
    after = await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(12, 0)
    )
    other_doctor = await insert_visit(
        test_session_factory, doctor=colleague, user=user, patient=patient, starts_at=at(9, 30)
    )

    response = await admin.post(
        f"/api/admin/doctors/{doctor.id}/time-off",
        json={
            "starts_at": at(8, 0).isoformat(),
            "ends_at": at(11, 0).isoformat(),
            "reason": "Hội chẩn",
        },
    )

    assert response.status_code == 201, response.text
    assert response.json()["cancelled_visits"] == 1
    async with test_session_factory() as session:
        rows = {
            row.id: row
            for row in await session.scalars(
                select(Appointment).where(
                    Appointment.id.in_([inside.id, after.id, other_doctor.id])
                )
            )
        }
    assert (rows[inside.id].status, rows[inside.id].cancelled_by) == ("cancelled", "clinic")
    assert rows[after.id].status == rows[other_doctor.id].status == "booked"

    slots_url = f"/api/doctors/{doctor.id}/slots?date={local_day()}"
    slots = starts((await make_client().get(slots_url)).json())
    assert "07:30" in slots and "11:00" in slots
    assert not {"08:00", "09:00", "10:30"} & set(slots)

    listed = (await admin.get(f"/api/admin/doctors/{doctor.id}/time-off")).json()
    assert [entry["reason"] for entry in listed] == ["Hội chẩn"]
    removed = await admin.delete(f"/api/admin/time-off/{listed[0]['id']}")
    assert removed.status_code == 204
    restored = starts(
        (await make_client().get(f"/api/doctors/{doctor.id}/slots?date={local_day()}")).json()
    )
    # The slots come back; the cancelled visit stays cancelled.
    assert "09:00" in restored


async def test_time_off_must_end_after_it_starts_and_in_the_future(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    url = f"/api/admin/doctors/{doctor.id}/time-off"

    backwards = await admin.post(
        url, json={"starts_at": at(11).isoformat(), "ends_at": at(9).isoformat()}
    )
    past = await admin.post(
        url, json={"starts_at": at(8, days=-2).isoformat(), "ends_at": at(9, days=-2).isoformat()}
    )
    naive = await admin.post(
        url, json={"starts_at": "2030-01-01T08:00:00", "ends_at": "2030-01-01T09:00:00"}
    )

    assert backwards.status_code == past.status_code == naive.status_code == 422


async def test_slots_use_the_hours_of_the_requested_weekday(
    make_client, test_session_factory
) -> None:
    day = local_day(3)
    only_that_day = [WorkingHours(day.weekday(), 8 * 60, 9 * 60)]
    doctor = await add_doctor(
        test_session_factory, await add_specialty(test_session_factory), hours=only_that_day
    )
    client = make_client()

    that_day = await client.get(f"/api/doctors/{doctor.id}/slots?date={day}")
    next_day = await client.get(f"/api/doctors/{doctor.id}/slots?date={day + timedelta(days=1)}")

    assert starts(that_day.json()) == ["08:00", "08:30"]
    assert next_day.json() == []
