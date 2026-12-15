"""Removing a doctor from the administration page, on PostgreSQL.

A doctor who never had a visit goes, with their account. One who had visits stays on record:
they stop taking bookings, the clinic cancels their booked visits from now on, and their
account is disabled.
"""

from __future__ import annotations

from uuid import uuid4

import pytest
from clinic_support import (
    PASSWORD,
    add_doctor,
    add_doctor_account,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    sign_in,
)
from sqlalchemy import select

from app.models import (
    DEFAULT_DOCTOR_ID,
    Appointment,
    AppointmentStatus,
    Doctor,
    User,
    UserRole,
)

pytestmark = pytest.mark.integration


async def admin_client(make_client, factory):
    return await sign_in(make_client(), (await add_staff(factory, UserRole.ADMIN)).email)


async def test_a_doctor_who_never_had_a_visit_is_deleted_with_their_account(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty, full_name="BS. Mới")
    account = await add_doctor_account(test_session_factory, doctor)
    signed_in = await sign_in(make_client(), account.email)
    colleague = await add_doctor(test_session_factory, specialty, full_name="BS. Ở lại")

    response = await admin.delete(f"/api/admin/doctors/{doctor.id}")

    assert response.status_code == 200, response.text
    assert response.json() == {
        "id": str(doctor.id),
        "full_name": "BS. Mới",
        "deleted": True,
        "visits": 0,
        "cancelled_visits": 0,
        "account_email": account.email,
    }
    listed = (await admin.get("/api/admin/doctors")).json()
    assert [entry["id"] for entry in listed] == [str(colleague.id)]
    staff = (await admin.get("/api/admin/staff")).json()
    assert account.email not in {member["email"] for member in staff}
    async with test_session_factory() as session:
        assert await session.get(Doctor, doctor.id) is None
        assert await session.get(User, account.id) is None
    # The account's session ended with it, and it cannot sign in again.
    assert (await signed_in.get("/api/auth/me")).status_code == 401
    login = await make_client().post(
        "/api/auth/login", json={"email": account.email, "password": PASSWORD}
    )
    assert login.status_code == 401
    assert (await admin.delete(f"/api/admin/doctors/{doctor.id}")).status_code == 404


async def test_a_doctor_with_visits_stays_on_record_but_stops_taking_bookings(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty, full_name="BS. Nghỉ việc")
    colleague = await add_doctor(test_session_factory, specialty, full_name="BS. Ở lại")
    account = await add_doctor_account(test_session_factory, doctor)
    signed_in = await sign_in(make_client(), account.email)
    user, patient = await add_patient(test_session_factory)

    def visit(owner: Doctor, **fields):
        return insert_visit(
            test_session_factory, doctor=owner, user=user, patient=patient, **fields
        )

    done = await visit(doctor, starts_at=at(9, 0, days=-1), status=AppointmentStatus.COMPLETED)
    tomorrow = await visit(doctor, starts_at=at(9, 0))
    later = await visit(doctor, starts_at=at(10, 0, days=3))
    others = await visit(colleague, starts_at=at(9, 0))

    response = await admin.delete(f"/api/admin/doctors/{doctor.id}")

    assert response.status_code == 200, response.text
    assert response.json() == {
        "id": str(doctor.id),
        "full_name": "BS. Nghỉ việc",
        "deleted": False,
        "visits": 3,
        "cancelled_visits": 2,
        "account_email": account.email,
    }
    async with test_session_factory() as session:
        rows = {
            row.id: row
            for row in await session.scalars(
                select(Appointment).where(
                    Appointment.id.in_([done.id, tomorrow.id, later.id, others.id])
                )
            )
        }
        kept = await session.get(Doctor, doctor.id)
        disabled = await session.get(User, account.id)
    assert rows[done.id].status == "completed"
    for cancelled in (tomorrow, later):
        assert (rows[cancelled.id].status, rows[cancelled.id].cancelled_by) == (
            "cancelled",
            "clinic",
        )
    assert rows[others.id].status == "booked"
    assert kept is not None and kept.is_active is False
    assert disabled is not None and disabled.is_active is False

    # Still listed for the administrator, and gone for patients.
    listed = {entry["id"]: entry for entry in (await admin.get("/api/admin/doctors")).json()}
    assert listed[str(doctor.id)]["is_active"] is False
    staff = {member["email"]: member for member in (await admin.get("/api/admin/staff")).json()}
    assert staff[account.email]["is_active"] is False
    assert (await make_client().get(f"/api/doctors/{doctor.id}")).status_code == 404
    assert (await signed_in.get("/api/auth/me")).status_code == 401
    login = await make_client().post(
        "/api/auth/login", json={"email": account.email, "password": PASSWORD}
    )
    assert login.status_code == 401

    # Removing them again changes nothing more.
    again = await admin.delete(f"/api/admin/doctors/{doctor.id}")
    assert again.status_code == 200, again.text
    assert (again.json()["deleted"], again.json()["cancelled_visits"]) == (False, 0)


async def test_a_doctor_without_an_account_is_deleted_alone(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))

    response = await admin.delete(f"/api/admin/doctors/{doctor.id}")

    assert response.status_code == 200, response.text
    assert (response.json()["deleted"], response.json()["account_email"]) == (True, None)


async def test_only_an_administrator_removes_a_doctor_the_clinic_lists(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    doctor = await add_doctor(test_session_factory, await add_specialty(test_session_factory))
    reception = await sign_in(
        make_client(), (await add_staff(test_session_factory, UserRole.RECEPTIONIST)).email
    )
    doctor_client = await sign_in(
        make_client(), (await add_doctor_account(test_session_factory, doctor)).email
    )
    patient_user, _ = await add_patient(test_session_factory)
    patient = await sign_in(make_client(), patient_user.email)
    url = f"/api/admin/doctors/{doctor.id}"

    assert (await make_client().delete(url)).status_code == 401
    for client in (reception, doctor_client, patient):
        assert (await client.delete(url)).status_code == 403
    assert (await admin.delete(f"/api/admin/doctors/{uuid4()}")).status_code == 404
    # The hidden doctor that holds bookings from the old API is not one the clinic lists.
    assert (await admin.delete(f"/api/admin/doctors/{DEFAULT_DOCTOR_ID}")).status_code == 404
    async with test_session_factory() as session:
        assert await session.get(Doctor, DEFAULT_DOCTOR_ID) is not None
        assert await session.get(Doctor, doctor.id) is not None
