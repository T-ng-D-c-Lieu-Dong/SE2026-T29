"""The administration page's patients, on PostgreSQL: finding them with their visits, one
patient's history, and locking an account, which signs the patient out at once.

Other tests add patients to the same database, so each test searches for its own.
"""

from __future__ import annotations

from datetime import datetime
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
    sign_in,
    unique_email,
)

from app.models import AppointmentStatus, UserRole

pytestmark = pytest.mark.integration


async def admin_client(make_client, factory):
    return await sign_in(make_client(), (await add_staff(factory, UserRole.ADMIN)).email)


async def test_patients_are_found_by_name_or_email_with_their_visits(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    token = uuid4().hex[:8]
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty)
    user, patient = await add_patient(
        test_session_factory, full_name=f"Trần Thị Lan {token}", email=unique_email(f"lan{token}")
    )
    await add_patient(test_session_factory, full_name=f"Lê Văn Minh {token}")
    seen = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=at(9, 0, days=-3),
        status=AppointmentStatus.COMPLETED,
    )
    await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=at(9, 0, days=-1),
        status=AppointmentStatus.CANCELLED,
    )
    await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(9, 0)
    )

    both = (await admin.get(f"/api/admin/patients?q={token}")).json()
    assert both["total"] == 2
    # Newest account first.
    assert [item["full_name"] for item in both["items"]] == [
        f"Lê Văn Minh {token}",
        f"Trần Thị Lan {token}",
    ]
    lan = both["items"][1]
    assert lan["visits"] == 3
    # The completed visit, not the later cancelled one nor the booked one to come.
    assert datetime.fromisoformat(lan["last_visit_at"]) == seen.starts_at
    assert lan["email"] == user.email
    assert lan["phone"] == "0912345678"
    assert lan["is_active"] is True
    assert both["items"][0]["visits"] == 0
    assert both["items"][0]["last_visit_at"] is None

    by_email = (await admin.get(f"/api/admin/patients?q=LAN{token}")).json()
    assert [item["id"] for item in by_email["items"]] == [str(patient.id)]
    paged = (await admin.get(f"/api/admin/patients?q={token}&limit=1&offset=1")).json()
    assert paged["total"] == 2 and [item["id"] for item in paged["items"]] == [str(patient.id)]
    assert (await admin.get("/api/admin/patients?q=%25%25nobody")).json()["total"] == 0


async def test_a_patient_s_history_is_newest_first_without_why_they_came(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory, name="Nhi khoa")
    doctor = await add_doctor(test_session_factory, specialty, full_name="BS. Hà")
    user, patient = await add_patient(test_session_factory)
    older = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=at(8, 0, days=-2),
        status=AppointmentStatus.COMPLETED,
    )
    newer = await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(8, 0)
    )

    response = await admin.get(f"/api/admin/patients/{patient.id}")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["full_name"] == patient.full_name
    assert body["date_of_birth"] == "1990-05-17"
    assert body["visits"] == 2
    assert [visit["id"] for visit in body["history"]] == [str(newer.id), str(older.id)]
    assert body["history"][0]["doctor"]["specialty_name"] == "Nhi khoa"
    assert body["history"][0]["reason"] is None
    assert (await admin.get(f"/api/admin/patients/{uuid4()}")).status_code == 404


async def test_locking_signs_the_patient_out_and_unlocking_lets_them_back(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    user, patient = await add_patient(test_session_factory)
    signed_in = await sign_in(make_client(), user.email)
    assert (await signed_in.get("/api/auth/me")).status_code == 200

    locked = await admin.post(f"/api/admin/patients/{patient.id}/lock")

    assert locked.status_code == 200, locked.text
    assert locked.json()["is_active"] is False
    assert (await signed_in.get("/api/auth/me")).status_code == 401
    refused = await make_client().post(
        "/api/auth/login", json={"email": user.email, "password": PASSWORD}
    )
    assert refused.status_code == 401
    listed = (await admin.get(f"/api/admin/patients/{patient.id}")).json()
    assert listed["is_active"] is False

    unlocked = await admin.post(f"/api/admin/patients/{patient.id}/unlock")
    assert unlocked.status_code == 200
    assert unlocked.json()["is_active"] is True
    await sign_in(make_client(), user.email)
    assert (await admin.post(f"/api/admin/patients/{uuid4()}/lock")).status_code == 404


async def test_patients_are_for_administrators_only(make_client, test_session_factory) -> None:
    reception = await sign_in(
        make_client(), (await add_staff(test_session_factory, UserRole.RECEPTIONIST)).email
    )
    user, patient = await add_patient(test_session_factory)
    patient_client = await sign_in(make_client(), user.email)

    assert (await reception.get("/api/admin/patients")).status_code == 403
    assert (await patient_client.get(f"/api/admin/patients/{patient.id}")).status_code == 403
    assert (await patient_client.post(f"/api/admin/patients/{patient.id}/lock")).status_code == 403
    assert (await make_client().get("/api/admin/patients")).status_code == 401
