"""A signed-in account's own details on PostgreSQL: a patient's profile and changing a password."""

from __future__ import annotations

import pytest
from clinic_support import (
    PASSWORD,
    add_doctor,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    sign_in,
)
from sqlalchemy import select

from app.models import Appointment, Patient, User, UserRole, UserSession
from app.security import SESSION_COOKIE_NAME

pytestmark = pytest.mark.integration

NEW_PASSWORD = "battery-staple-2"


async def test_a_patient_changes_only_the_fields_sent(make_client, test_session_factory) -> None:
    user, patient = await add_patient(test_session_factory, full_name="Trần Thị Lan")
    client = await sign_in(make_client(), user.email)

    response = await client.patch(
        "/api/me/profile", json={"full_name": "  Trần Thị Mai ", "phone": "+84 913.000.111"}
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["full_name"] == "Trần Thị Mai"
    assert body["email"] == user.email
    assert body["patient"] == {
        "id": str(patient.id),
        "full_name": "Trần Thị Mai",
        "date_of_birth": "1990-05-17",
        "gender": "female",
        "phone": "+84913000111",
    }
    response = await client.patch(
        "/api/me/profile", json={"date_of_birth": "1991-01-02", "gender": "other"}
    )
    assert response.status_code == 200, response.text
    assert response.json()["patient"] | {"id": None} == {
        "id": None,
        "full_name": "Trần Thị Mai",
        "date_of_birth": "1991-01-02",
        "gender": "other",
        "phone": "+84913000111",
    }
    async with test_session_factory() as session:
        # The account's name, which the header shows, follows the patient's.
        assert (await session.get(User, user.id)).full_name == "Trần Thị Mai"
        assert (await session.get(Patient, patient.id)).full_name == "Trần Thị Mai"
    assert (await client.get("/api/auth/me")).json()["full_name"] == "Trần Thị Mai"


async def test_visits_booked_before_keep_the_name_they_were_booked_under(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty)
    user, patient = await add_patient(test_session_factory, full_name="Trần Thị Lan")
    before = await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(9)
    )
    client = await sign_in(make_client(), user.email)

    assert (
        await client.patch("/api/me/profile", json={"full_name": "Trần Thị Mai"})
    ).status_code == 200
    booked = await client.post(
        "/api/visits",
        json={"doctor_id": str(doctor.id), "starts_at": at(10, days=2).isoformat(), "reason": None},
    )

    assert booked.status_code == 201, booked.text
    async with test_session_factory() as session:
        names = dict(
            (
                await session.execute(
                    select(Appointment.id, Appointment.customer_name).where(
                        Appointment.patient_id == patient.id
                    )
                )
            ).all()
        )
    assert names[before.id] == "Trần Thị Lan"
    assert sorted(names.values()) == ["Trần Thị Lan", "Trần Thị Mai"]


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({}, None),
        ({"full_name": "   "}, "full_name"),
        ({"full_name": None}, None),
        ({"phone": "12ab"}, "phone"),
        ({"date_of_birth": "1899-12-31"}, "date_of_birth"),
        ({"gender": "unknown"}, "gender"),
        # The sign-in email cannot be changed here.
        ({"email": "other@example.test"}, "email"),
    ],
)
async def test_a_profile_change_is_checked_like_a_sign_up(
    make_client, test_session_factory, payload, field
) -> None:
    user, _ = await add_patient(test_session_factory)
    client = await sign_in(make_client(), user.email)

    response = await client.patch("/api/me/profile", json=payload)

    assert response.status_code == 422
    if field is not None:
        assert field in {error["loc"][-1] for error in response.json()["detail"]}


async def test_only_a_patient_has_a_profile_to_change(make_client, test_session_factory) -> None:
    reception = await add_staff(test_session_factory, UserRole.RECEPTIONIST)
    admin = await add_staff(test_session_factory, UserRole.ADMIN)
    change = {"full_name": "Người khác"}

    assert (await make_client().patch("/api/me/profile", json=change)).status_code == 401
    for account in (reception, admin):
        client = await sign_in(make_client(), account.email)
        assert (await client.patch("/api/me/profile", json=change)).status_code == 403
    async with test_session_factory() as session:
        assert (await session.get(User, reception.id)).full_name != "Người khác"


async def test_a_new_password_signs_out_the_other_sessions_only(
    make_client, test_session_factory
) -> None:
    user, _ = await add_patient(test_session_factory)
    here = await sign_in(make_client(), user.email)
    elsewhere = await sign_in(make_client(), user.email)

    response = await here.post(
        "/api/me/password", json={"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    )

    assert response.status_code == 204, response.text
    assert (await here.get("/api/auth/me")).status_code == 200
    assert (await elsewhere.get("/api/auth/me")).status_code == 401
    async with test_session_factory() as session:
        sessions = (
            await session.scalars(select(UserSession).where(UserSession.user_id == user.id))
        ).all()
    assert len(sessions) == 1
    old = await make_client().post(
        "/api/auth/login", json={"email": user.email, "password": PASSWORD}
    )
    assert old.status_code == 401
    new = await make_client().post(
        "/api/auth/login", json={"email": user.email, "password": NEW_PASSWORD}
    )
    assert new.status_code == 200


async def test_a_wrong_current_password_changes_nothing_and_keeps_the_session(
    make_client, test_session_factory
) -> None:
    user, _ = await add_patient(test_session_factory)
    here = await sign_in(make_client(), user.email)
    elsewhere = await sign_in(make_client(), user.email)

    response = await here.post(
        "/api/me/password", json={"current_password": "not-it-at-all", "new_password": NEW_PASSWORD}
    )

    # Not 401: that would read as signed out.
    assert response.status_code == 400
    assert response.json()["code"] == "wrong_password"
    assert (await here.get("/api/auth/me")).status_code == 200
    assert (await elsewhere.get("/api/auth/me")).status_code == 200
    login = await make_client().post(
        "/api/auth/login", json={"email": user.email, "password": PASSWORD}
    )
    assert login.status_code == 200


async def test_a_password_change_needs_a_session_and_a_long_enough_password(
    make_client, test_session_factory
) -> None:
    user, _ = await add_patient(test_session_factory)
    staff = await add_staff(test_session_factory, UserRole.RECEPTIONIST)
    client = await sign_in(make_client(), user.email)

    anonymous = await make_client().post(
        "/api/me/password", json={"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    )
    short = await client.post(
        "/api/me/password", json={"current_password": PASSWORD, "new_password": "short"}
    )

    assert anonymous.status_code == 401
    assert short.status_code == 422
    # Staff change their own password the same way.
    reception = await sign_in(make_client(), staff.email)
    changed = await reception.post(
        "/api/me/password", json={"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    )
    assert changed.status_code == 204
    assert SESSION_COOKIE_NAME in reception.cookies
