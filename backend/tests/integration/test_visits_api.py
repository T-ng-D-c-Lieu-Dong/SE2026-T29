"""A patient's visits on PostgreSQL: booking a doctor's slot, the rules, cancelling, privacy."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta

import pytest
from clinic_support import (
    add_doctor,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    now_plus,
    sign_in,
)
from sqlalchemy import select

from app.config import get_settings
from app.domain import InvalidTransition
from app.models import Appointment, AppointmentStatus, UserRole
from app.repositories import AppointmentRepository
from app.repositories.appointments import BOOKING_CODE_ALPHABET, BOOKING_CODE_LENGTH
from app.services import BookingService

pytestmark = pytest.mark.integration


async def patient_client(make_client, factory, **kwargs):
    user, patient = await add_patient(factory, **kwargs)
    return await sign_in(make_client(), user.email), user, patient


def visit(doctor, starts_at: datetime, reason: str | None = "Khám định kỳ") -> dict[str, object]:
    return {"doctor_id": str(doctor.id), "starts_at": starts_at.isoformat(), "reason": reason}


async def test_a_patient_books_a_slot_and_gets_a_booking_code(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Tim mạch")
    doctor = await add_doctor(test_session_factory, specialty, slot_minutes=20)
    client, user, patient = await patient_client(make_client, test_session_factory)

    response = await client.post("/api/visits", json=visit(doctor, at(9, 20), "  Đau ngực  "))

    assert response.status_code == 201, response.text
    body = response.json()
    code = body["booking_code"]
    assert len(code) == BOOKING_CODE_LENGTH and set(code) <= set(BOOKING_CODE_ALPHABET)
    assert body["status"] == "booked"
    assert body["reason"] == "Đau ngực"
    assert body["notification_status"] == "sent"
    assert body["doctor"] | {"id": None, "specialty_id": None} == {
        "id": None,
        "full_name": doctor.full_name,
        "title": None,
        "room": None,
        "specialty_id": None,
        "specialty_name": "Tim mạch",
    }
    starts_at = datetime.fromisoformat(body["starts_at"])
    assert starts_at == at(9, 20)
    assert datetime.fromisoformat(body["ends_at"]) == starts_at + timedelta(minutes=20)
    assert datetime.fromisoformat(body["cancellable_until"]) == starts_at - timedelta(hours=2)

    async with test_session_factory() as session:
        saved = await session.get(Appointment, body["id"])
    assert saved is not None
    assert (saved.owner_id, saved.patient_id, saved.customer_name) == (
        f"user:{user.id}",
        patient.id,
        patient.full_name,
    )

    listed = (await client.get("/api/visits")).json()
    assert [item["booking_code"] for item in listed["items"]] == [code]
    assert (await client.get(f"/api/visits/{body['id']}")).json()["booking_code"] == code


async def test_a_taken_slot_answers_409_without_a_code(make_client, test_session_factory) -> None:
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    first, _, _ = await patient_client(make_client, test_session_factory)
    second, _, _ = await patient_client(make_client, test_session_factory)

    assert (await first.post("/api/visits", json=visit(doctor, at(10)))).status_code == 201
    response = await second.post("/api/visits", json=visit(doctor, at(10)))

    assert response.status_code == 409
    assert response.json() == {"detail": "This slot already has an active booking"}


async def test_two_patients_racing_for_one_slot_get_one_booking(
    make_client, test_session_factory
) -> None:
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    clients = [(await patient_client(make_client, test_session_factory))[0] for _ in range(5)]

    responses = await asyncio.gather(
        *(client.post("/api/visits", json=visit(doctor, at(14))) for client in clients)
    )

    assert sorted(response.status_code for response in responses) == [201, 409, 409, 409, 409]
    async with test_session_factory() as session:
        active = await session.scalars(
            select(Appointment).where(
                Appointment.doctor_id == doctor.id, Appointment.status == "booked"
            )
        )
        assert len(active.all()) == 1


async def test_only_the_doctors_own_slots_can_be_booked(make_client, test_session_factory) -> None:
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty, slot_minutes=20)
    resting = await add_doctor(test_session_factory, specialty, active=False)
    client, _, _ = await patient_client(make_client, test_session_factory)

    off_grid = await client.post("/api/visits", json=visit(doctor, at(9, 10)))
    past = await client.post("/api/visits", json=visit(doctor, at(9, days=-1)))
    too_far = await client.post("/api/visits", json=visit(doctor, at(9, days=400)))
    naive = await client.post(
        "/api/visits", json={"doctor_id": str(doctor.id), "starts_at": "2030-01-01T09:00:00"}
    )
    inactive = await client.post("/api/visits", json=visit(resting, at(9)))
    default = await client.post(
        "/api/visits",
        json={"doctor_id": "00000000-0000-4000-8000-000000000002", "starts_at": at(9).isoformat()},
    )

    assert off_grid.status_code == 422
    assert off_grid.json()["detail"] == "starts_at is not one of this doctor's slots"
    assert past.status_code == too_far.status_code == naive.status_code == 422
    assert inactive.status_code == default.status_code == 404


async def test_a_patient_cannot_be_in_two_places_or_twice_in_a_specialty_a_day(
    make_client, test_session_factory
) -> None:
    heart = await add_specialty(test_session_factory, name="Tim mạch")
    skin = await add_specialty(test_session_factory, name="Da liễu")
    cardiologist = await add_doctor(test_session_factory, heart, full_name="BS. Châu")
    cardiologist_two = await add_doctor(test_session_factory, heart, full_name="BS. Dũng")
    dermatologist = await add_doctor(test_session_factory, skin, slot_minutes=20)
    client, _, _ = await patient_client(make_client, test_session_factory)
    assert (await client.post("/api/visits", json=visit(cardiologist, at(9)))).status_code == 201

    overlapping = await client.post("/api/visits", json=visit(dermatologist, at(9, 20)))
    same_specialty = await client.post("/api/visits", json=visit(cardiologist_two, at(15)))
    other_specialty = await client.post("/api/visits", json=visit(dermatologist, at(15)))
    next_day = await client.post("/api/visits", json=visit(cardiologist_two, at(9, days=2)))

    assert overlapping.status_code == 409
    assert overlapping.json()["code"] == "patient_time_conflict"
    assert same_specialty.status_code == 409
    assert same_specialty.json()["code"] == "specialty_daily_limit"
    assert other_specialty.status_code == next_day.status_code == 201


async def test_the_upcoming_cap_applies_to_patients(
    make_client, test_session_factory, monkeypatch
) -> None:
    monkeypatch.setenv("BOOKING_MAX_UPCOMING_PER_OWNER", "2")
    get_settings.cache_clear()
    try:
        doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
        client, _, _ = await patient_client(make_client, test_session_factory)
        for days in (1, 2):
            booked = await client.post("/api/visits", json=visit(doctor, at(9, days=days)))
            assert booked.status_code == 201

        response = await client.post("/api/visits", json=visit(doctor, at(9, days=3)))
    finally:
        get_settings.cache_clear()

    assert response.status_code == 409
    assert response.json()["code"] == "booking_limit_reached"


async def test_cancelling_frees_the_slot_until_the_deadline(
    make_client, test_session_factory
) -> None:
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    client, user, patient = await patient_client(make_client, test_session_factory)
    booked = (await client.post("/api/visits", json=visit(doctor, at(11)))).json()
    soon = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=now_plus(60),
        booked_minutes_ago=30,
    )
    checked_in = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=at(13, days=3),
        status=AppointmentStatus.CHECKED_IN,
    )

    cancelled = await client.delete(f"/api/visits/{booked['id']}")
    again = await client.delete(f"/api/visits/{booked['id']}")
    too_late = await client.delete(f"/api/visits/{soon.id}")
    in_progress = await client.delete(f"/api/visits/{checked_in.id}")

    assert cancelled.status_code == again.status_code == 204
    assert too_late.status_code == 409
    assert too_late.json() == {
        "detail": (
            "A visit can be cancelled up to 120 minutes before it starts, "
            "or within 15 minutes of booking it"
        ),
        "code": "cancellation_closed",
    }
    assert in_progress.status_code == 409
    assert in_progress.json()["code"] == "invalid_status"

    listed = {item["id"]: item for item in (await client.get("/api/visits")).json()["items"]}
    assert (listed[booked["id"]]["status"], listed[booked["id"]]["cancelled_by"]) == (
        "cancelled",
        "patient",
    )
    assert listed[booked["id"]]["cancellable_until"] is None
    assert listed[str(soon.id)]["cancellable_until"] is None
    # The slot is free again for anyone.
    other, _, _ = await patient_client(make_client, test_session_factory)
    assert (await other.post("/api/visits", json=visit(doctor, at(11)))).status_code == 201


@pytest.mark.parametrize(
    ("booked_minutes_ago", "starts_in", "status_code"),
    [
        (5, 60, 204),  # booked late, still in the 15 minutes after booking
        (20, 60, 409),  # booked late, the 15 minutes are over
        (5, -1, 409),  # in the 15 minutes, but the visit has started
    ],
)
async def test_a_visit_booked_late_can_be_cancelled_for_15_minutes(
    make_client, test_session_factory, booked_minutes_ago, starts_in, status_code
) -> None:
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    client, user, patient = await patient_client(make_client, test_session_factory)
    late = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=now_plus(starts_in),
        booked_minutes_ago=booked_minutes_ago,
    )
    listed = (await client.get("/api/visits")).json()["items"][0]

    response = await client.delete(f"/api/visits/{late.id}")

    assert response.status_code == status_code, response.text
    if status_code == 204:
        # The page offers the cancellation until 15 minutes after booking.
        until = datetime.fromisoformat(listed["cancellable_until"])
        assert until == late.created_at + timedelta(minutes=15)
    else:
        assert listed["cancellable_until"] is None
        assert response.json()["code"] == "cancellation_closed"


async def test_visits_are_private_to_their_patient(make_client, test_session_factory) -> None:
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    owner, _, _ = await patient_client(make_client, test_session_factory)
    stranger, _, _ = await patient_client(make_client, test_session_factory)
    booked = (await owner.post("/api/visits", json=visit(doctor, at(16)))).json()
    reception = await sign_in(
        make_client(), (await add_staff(test_session_factory, UserRole.RECEPTIONIST)).email
    )

    assert (await stranger.get(f"/api/visits/{booked['id']}")).status_code == 404
    assert (await stranger.delete(f"/api/visits/{booked['id']}")).status_code == 404
    assert (await stranger.get("/api/visits")).json()["items"] == []
    assert (await reception.post("/api/visits", json=visit(doctor, at(17)))).status_code == 403
    assert (await make_client().get(f"/api/visits/{booked['id']}")).status_code == 401
    # The old API with a header identity sees nothing of it either.
    legacy = await make_client().get(
        f"/api/appointments/{booked['id']}", headers={"X-User-Id": "probe"}
    )
    assert legacy.status_code == 404


async def test_a_booked_visit_cannot_be_put_in_the_trash(make_client, test_session_factory) -> None:
    """Deleting would free the slot without cancelling, past the deadline too."""
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    user, patient = await add_patient(test_session_factory)
    soon = await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=now_plus(30)
    )
    async with test_session_factory() as session:
        service = BookingService(AppointmentRepository(session))
        with pytest.raises(InvalidTransition):
            await service.soft_delete(soon.id, caller_id=f"user:{user.id}")


async def test_a_slot_overlapping_a_visit_is_refused_after_the_length_changes(
    make_client, test_session_factory
) -> None:
    doctor = await add_doctor(
        test_session_factory, await add_specialty(test_session_factory), slot_minutes=30
    )
    client, _, _ = await patient_client(make_client, test_session_factory)
    assert (await client.post("/api/visits", json=visit(doctor, at(9)))).status_code == 201
    admin_user = await add_staff(test_session_factory, UserRole.ADMIN)
    admin = await sign_in(make_client(), admin_user.email)
    assert (
        await admin.patch(f"/api/admin/doctors/{doctor.id}", json={"slot_minutes": 20})
    ).status_code == 200

    other, _, _ = await patient_client(make_client, test_session_factory)
    overlapping = await other.post("/api/visits", json=visit(doctor, at(9, 20)))
    slots = (await other.get(f"/api/doctors/{doctor.id}/slots?date={at(9).date()}")).json()

    # 09:20-09:40 overlaps the 09:00-09:30 visit booked with the old length.
    assert overlapping.status_code == 409
    assert at(9, 20).isoformat() not in [slot["starts_at"] for slot in slots]
    assert at(9, 40).isoformat() in [slot["starts_at"] for slot in slots]


async def test_patient_can_update_reason_reschedule_and_filter_visits(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Nội tổng quát")
    doctor = await add_doctor(test_session_factory, specialty, full_name="BS. Minh")
    client, _, _ = await patient_client(make_client, test_session_factory)

    created = (
        await client.post("/api/visits", json=visit(doctor, at(9), "Đau đầu"))
    ).json()
    visit_id = created["id"]

    # Update reason and reschedule
    updated = await client.patch(
        f"/api/visits/{visit_id}",
        json={"starts_at": at(10, 30).isoformat(), "reason": "Đau đầu và chóng mặt"},
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert datetime.fromisoformat(body["starts_at"]) == at(10, 30)
    assert body["reason"] == "Đau đầu và chóng mặt"

    # Old slot 09:00 is free again
    slots = (await client.get(f"/api/doctors/{doctor.id}/slots?date={at(9).date()}")).json()
    assert at(9).isoformat() in [slot["starts_at"] for slot in slots]

    # Filter by upcoming and search query
    upcoming = (await client.get("/api/visits?upcoming=true")).json()
    assert [item["id"] for item in upcoming["items"]] == [visit_id]
    searched = (await client.get(f"/api/visits?q={created['booking_code']}")).json()
    assert len(searched["items"]) == 1

    # Cancel with reason
    cancelled = await client.delete(f"/api/visits/{visit_id}?reason=Bận%20việc%20gia%20đình")
    assert cancelled.status_code == 204
    history = (await client.get("/api/visits?upcoming=false")).json()
    assert history["items"][0]["cancel_reason"] == "Bận việc gia đình"


async def test_doctor_search_and_available_days(make_client, test_session_factory) -> None:
    specialty = await add_specialty(test_session_factory, name="Da liễu")
    doctor = await add_doctor(test_session_factory, specialty, full_name="BS. Lan Anh")
    await add_doctor(test_session_factory, specialty, full_name="BS. Hùng")
    client = make_client()

    found = (await client.get("/api/doctors?q=Lan")).json()
    assert [item["id"] for item in found] == [str(doctor.id)]

    start_day = at(9).date()
    end_day = start_day + timedelta(days=2)
    days = (
        await client.get(
            f"/api/doctors/{doctor.id}/available-days?from={start_day}&to={end_day}"
        )
    ).json()
    assert len(days) == 3
    assert all(item["available_slots"] >= 0 for item in days)


async def test_patient_can_update_profile_and_change_password(
    make_client, test_session_factory
) -> None:
    client, user, _ = await patient_client(make_client, test_session_factory)

    updated = await client.patch(
        "/api/auth/me",
        json={"full_name": "Nguyễn Văn Mới", "phone": "0912345678", "gender": "female"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["full_name"] == "Nguyễn Văn Mới"
    assert updated.json()["patient"]["phone"] == "0912345678"
    assert updated.json()["patient"]["gender"] == "female"

    wrong_pw = await client.post(
        "/api/auth/change-password",
        json={"current_password": "wrong-password", "new_password": "new-password-123"},
    )
    assert wrong_pw.status_code == 401

    changed = await client.post(
        "/api/auth/change-password",
        json={"current_password": "correct-horse-1", "new_password": "new-password-123"},
    )
    assert changed.status_code == 204
    relogin = await make_client().post(
        "/api/auth/login",
        json={"email": user.email, "password": "new-password-123"},
    )
    assert relogin.status_code == 200
