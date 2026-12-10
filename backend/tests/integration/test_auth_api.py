"""Accounts on PostgreSQL: sign-up, sign-in, sessions, roles and the old X-User-Id path."""

from __future__ import annotations

import hashlib
from datetime import UTC, datetime, timedelta

import pytest
from clinic_support import (
    PASSWORD,
    add_doctor,
    add_patient,
    add_specialty,
    add_staff,
    sign_in,
    unique_email,
)
from sqlalchemy import select, update

from app.models import User, UserRole, UserSession
from app.security import SESSION_COOKIE_NAME

pytestmark = pytest.mark.integration


def registration(email: str, **changes: object) -> dict[str, object]:
    return {
        "email": email,
        "password": PASSWORD,
        "full_name": "  Phạm Thị Hoa ",
        "phone": "+84 912 345 678",
        "date_of_birth": "1988-02-29",
        "gender": "female",
    } | changes


async def test_sign_up_creates_a_patient_and_signs_in(make_client) -> None:
    client = make_client()
    email = unique_email("Hoa")

    response = await client.post("/api/auth/register", json=registration(email.upper()))

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["email"] == email.lower()
    assert body["role"] == "patient"
    assert body["full_name"] == "Phạm Thị Hoa"
    assert body["patient"] | {"id": None} == {
        "id": None,
        "full_name": "Phạm Thị Hoa",
        "date_of_birth": "1988-02-29",
        "gender": "female",
        "phone": "+84912345678",
    }
    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f"{SESSION_COOKIE_NAME}=")
    for attribute in ("HttpOnly", "Secure", "Path=/api", "SameSite=lax", "Max-Age=43200"):
        assert attribute in cookie

    me = await client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["id"] == body["id"]


async def test_sign_up_refuses_a_taken_email_in_any_case(make_client) -> None:
    email = unique_email("taken")
    first = await make_client().post("/api/auth/register", json=registration(email))
    assert first.status_code == 201

    second = await make_client().post("/api/auth/register", json=registration(email.upper()))

    assert second.status_code == 409
    assert second.json() == {"detail": "An account already uses this email", "code": "email_taken"}


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"password": "short"}, "password"),
        ({"phone": "call me"}, "phone"),
        ({"date_of_birth": "2999-01-01"}, "date_of_birth"),
        ({"gender": "unknown"}, "gender"),
        ({"full_name": "   "}, "full_name"),
        ({"email": "no-at-sign"}, "email"),
    ],
)
async def test_sign_up_validates_the_patient_record(make_client, changes, field) -> None:
    response = await make_client().post(
        "/api/auth/register", json=registration(unique_email("bad")) | changes
    )

    assert response.status_code == 422
    assert [error["loc"][-1] for error in response.json()["detail"]] == [field]


async def test_sign_in_answers_the_same_for_a_wrong_password_and_an_unknown_email(
    make_client, test_session_factory
) -> None:
    user, _ = await add_patient(test_session_factory)
    client = make_client()

    wrong = await client.post("/api/auth/login", json={"email": user.email, "password": "nope!"})
    unknown = await client.post(
        "/api/auth/login", json={"email": unique_email("ghost"), "password": PASSWORD}
    )

    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"detail": "Email or password is incorrect"}
    assert "set-cookie" not in wrong.headers
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_the_database_keeps_only_a_digest_of_the_session_token(
    make_client, test_session_factory
) -> None:
    user, _ = await add_patient(test_session_factory)
    client = await sign_in(make_client(), user.email)
    token = client.cookies[SESSION_COOKIE_NAME]

    async with test_session_factory() as session:
        stored = (await session.scalars(select(UserSession.token_hash))).all()

    assert stored == [hashlib.sha256(token.encode()).hexdigest()]


async def test_sign_out_ends_the_session_on_the_server(make_client, test_session_factory) -> None:
    user, _ = await add_patient(test_session_factory)
    client = await sign_in(make_client(), user.email)
    token = client.cookies[SESSION_COOKIE_NAME]

    response = await client.post("/api/auth/logout")

    assert response.status_code == 204
    assert f'{SESSION_COOKIE_NAME}=""' in response.headers["set-cookie"]
    # A copy of the cookie taken before signing out no longer works either.
    replay = make_client()
    replay.cookies.set(SESSION_COOKIE_NAME, token, domain="test", path="/api")
    assert (await replay.get("/api/auth/me")).status_code == 401


async def test_an_expired_session_or_a_disabled_account_is_signed_out(
    make_client, test_session_factory
) -> None:
    expired_user, _ = await add_patient(test_session_factory)
    disabled_user, _ = await add_patient(test_session_factory)
    expired = await sign_in(make_client(), expired_user.email)
    disabled = await sign_in(make_client(), disabled_user.email)

    async with test_session_factory() as session:
        await session.execute(
            update(UserSession)
            .where(UserSession.user_id == expired_user.id)
            .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        await session.execute(
            update(User).where(User.id == disabled_user.id).values(is_active=False)
        )
        await session.commit()

    assert (await expired.get("/api/auth/me")).status_code == 401
    assert (await disabled.get("/api/auth/me")).status_code == 401
    login = await make_client().post(
        "/api/auth/login", json={"email": disabled_user.email, "password": PASSWORD}
    )
    assert login.status_code == 401


async def test_a_write_sent_from_another_site_is_refused(make_client, test_session_factory) -> None:
    user, _ = await add_patient(test_session_factory)
    client = make_client()

    cross_site = await client.post(
        "/api/auth/login",
        json={"email": user.email, "password": PASSWORD},
        headers={"Sec-Fetch-Site": "cross-site"},
    )
    same_origin = await client.post(
        "/api/auth/login",
        json={"email": user.email, "password": PASSWORD},
        headers={"Sec-Fetch-Site": "same-origin"},
    )

    assert cross_site.status_code == 403
    assert cross_site.json()["code"] == "cross_site_request"
    assert same_origin.status_code == 200
    # Reads stay open, so a link from another site still loads the app.
    read = await client.get("/api/auth/me", headers={"Sec-Fetch-Site": "cross-site"})
    assert read.status_code == 200


async def test_x_user_id_cannot_act_as_an_account(make_client, test_session_factory) -> None:
    user, _ = await add_patient(test_session_factory)

    response = await make_client().get(
        "/api/appointments", headers={"X-User-Id": f"user:{user.id}"}
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Identity is invalid or reserved"
    # The visits API takes no header identity at all.
    visits = await make_client().get("/api/visits", headers={"X-User-Id": "probe"})
    assert visits.status_code == 401


async def test_each_role_reaches_only_its_own_endpoints(make_client, test_session_factory) -> None:
    patient_user, _ = await add_patient(test_session_factory)
    reception_user = await add_staff(test_session_factory, UserRole.RECEPTIONIST)
    patient = await sign_in(make_client(), patient_user.email)
    reception = await sign_in(make_client(), reception_user.email)
    anonymous = make_client()

    assert (await anonymous.get("/api/staff/appointments?date=2030-01-01")).status_code == 401
    assert (await patient.get("/api/staff/appointments?date=2030-01-01")).status_code == 403
    assert (await reception.get("/api/staff/appointments?date=2030-01-01")).status_code == 200
    assert (await reception.get("/api/admin/staff")).status_code == 403
    assert (await reception.get("/api/visits")).status_code == 403
    assert (await anonymous.get("/api/specialties")).status_code == 200


async def test_an_administrator_creates_staff_accounts(make_client, test_session_factory) -> None:
    admin_user = await add_staff(test_session_factory, UserRole.ADMIN)
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    admin = await sign_in(make_client(), admin_user.email)
    doctor_email = unique_email("doctor")

    reception = await admin.post(
        "/api/admin/staff",
        json={
            "email": unique_email("reception"),
            "password": PASSWORD,
            "full_name": "Lễ tân Mai",
            "role": "receptionist",
        },
    )
    doctor_account = await admin.post(
        "/api/admin/staff",
        json={
            "email": doctor_email,
            "password": PASSWORD,
            "full_name": "BS. An",
            "role": "doctor",
            "doctor_id": str(doctor.id),
        },
    )
    second_link = await admin.post(
        "/api/admin/staff",
        json={
            "email": unique_email("doctor"),
            "password": PASSWORD,
            "full_name": "BS. An 2",
            "role": "doctor",
            "doctor_id": str(doctor.id),
        },
    )
    unlinked = await admin.post(
        "/api/admin/staff",
        json={
            "email": unique_email("doctor"),
            "password": PASSWORD,
            "full_name": "BS. Không liên kết",
            "role": "doctor",
        },
    )

    assert reception.status_code == 201, reception.text
    assert reception.json()["role"] == "receptionist"
    assert doctor_account.status_code == 201, doctor_account.text
    assert doctor_account.json()["doctor_id"] == str(doctor.id)
    assert second_link.status_code == 409
    assert second_link.json()["code"] == "catalog_conflict"
    assert unlinked.status_code == 422

    signed_in_doctor = await sign_in(make_client(), doctor_email)
    me = (await signed_in_doctor.get("/api/auth/me")).json()
    assert me["role"] == "doctor"
    assert me["doctor"] == {
        "id": str(doctor.id),
        "full_name": doctor.full_name,
        "specialty_name": "Tim mạch",
    }
    staff = (await admin.get("/api/admin/staff")).json()
    assert {member["role"] for member in staff} == {"admin", "receptionist", "doctor"}
