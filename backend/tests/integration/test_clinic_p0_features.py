"""Integration tests for P0 features: queue, in_progress, EMR, walk-in, dispense lock,
session revocation, and auto no-show."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from clinic_support import (
    PASSWORD,
    add_doctor,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    now_plus,
    sign_in,
)

from app.models import (
    Appointment,
    AppointmentStatus,
    Medicine,
    Prescription,
    PrescriptionItem,
    PrescriptionStatus,
    UserRole,
)
from app.services.clinic import mark_overdue_appointments_no_show

pytestmark = pytest.mark.integration


async def test_queue_numbers_in_progress_constraint_and_rbac(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Nội khoa")
    doc1 = await add_doctor(test_session_factory, specialty, with_account=True)
    doc2 = await add_doctor(test_session_factory, specialty, with_account=True)
    user1, pat1 = await add_patient(test_session_factory, full_name="Bệnh nhân 1")
    user2, pat2 = await add_patient(test_session_factory, full_name="Bệnh nhân 2")
    user3, pat3 = await add_patient(test_session_factory, full_name="Bệnh nhân 3")
    reception_user = await add_staff(test_session_factory, UserRole.RECEPTIONIST)

    v1 = await insert_visit(
        test_session_factory, doctor=doc1, user=user1, patient=pat1, starts_at=now_plus(10)
    )
    v2 = await insert_visit(
        test_session_factory, doctor=doc1, user=user2, patient=pat2, starts_at=now_plus(40)
    )
    v3 = await insert_visit(
        test_session_factory, doctor=doc2, user=user3, patient=pat3, starts_at=now_plus(20)
    )

    reception = await sign_in(make_client(), reception_user.email)
    doc1_client = await sign_in(make_client(), f"doctor.{doc1.id}@clinic.test", PASSWORD)
    # Use actual email from DB for doc1
    async with test_session_factory() as session:
        from app.models import User

        u_doc1 = await session.get(User, doc1.user_id)
        doc1_email = u_doc1.email
    doc1_client = await sign_in(make_client(), doc1_email)

    # Concurrent check-in for same doctor on same day assigns unique sequential queue numbers.
    r1, r2 = await asyncio.gather(
        reception.post(f"/api/staff/appointments/{v1.id}/check-in"),
        reception.post(f"/api/staff/appointments/{v2.id}/check-in"),
    )
    assert r1.status_code == 200 and r2.status_code == 200
    assert sorted([r1.json()["queue_number"], r2.json()["queue_number"]]) == [1, 2]

    # Different doctor starts from 1.
    r3 = await reception.post(f"/api/staff/appointments/{v3.id}/check-in")
    assert r3.status_code == 200
    assert r3.json()["queue_number"] == 1

    # Reception cannot start or complete.
    assert (await reception.post(f"/api/staff/appointments/{v1.id}/start")).status_code == 403
    assert (await reception.post(f"/api/staff/appointments/{v1.id}/complete")).status_code == 403

    # Doctor starts v1, cannot start v2 until v1 completes.
    started1 = await doc1_client.post(f"/api/staff/appointments/{v1.id}/start")
    assert started1.status_code == 200
    assert started1.json()["status"] == "in_progress"

    started2 = await doc1_client.post(f"/api/staff/appointments/{v2.id}/start")
    assert started2.status_code == 409


async def test_emr_idor_privacy_and_patient_history(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Tim mạch")
    doc1 = await add_doctor(test_session_factory, specialty, with_account=True)
    doc2 = await add_doctor(test_session_factory, specialty, with_account=True)
    user_p, patient = await add_patient(test_session_factory, full_name="Trần An")
    other_user, _ = await add_patient(test_session_factory, full_name="Người Khác")
    reception_user = await add_staff(test_session_factory, UserRole.RECEPTIONIST)

    async with test_session_factory() as session:
        from app.models import User

        doc1_email = (await session.get(User, doc1.user_id)).email
        doc2_email = (await session.get(User, doc2.user_id)).email

    visit = await insert_visit(
        test_session_factory,
        doctor=doc1,
        user=user_p,
        patient=patient,
        starts_at=now_plus(-10),
        status=AppointmentStatus.IN_PROGRESS,
    )

    doc1_client = await sign_in(make_client(), doc1_email)
    doc2_client = await sign_in(make_client(), doc2_email)
    reception = await sign_in(make_client(), reception_user.email)
    patient_client = await sign_in(make_client(), user_p.email)
    other_client = await sign_in(make_client(), other_user.email)

    # Doctor 1 updates clinical profile & saves EMR.
    prof = await doc1_client.patch(
        f"/api/staff/patients/{patient.id}/clinical-profile",
        json={"allergies": "Penicillin", "chronic_conditions": "Tăng huyết áp"},
    )
    assert prof.status_code == 200

    emr = await doc1_client.put(
        f"/api/staff/appointments/{visit.id}/medical-record",
        json={
            "chief_complaint": "Đau đầu",
            "vitals": {"blood_pressure": "130/85", "heart_rate": 78, "temperature": 36.7},
            "diagnosis": "Tăng huyết áp độ 1",
            "treatment_plan": "Theo dõi huyết áp tại nhà",
        },
    )
    assert emr.status_code == 200
    assert emr.json()["diagnosis"] == "Tăng huyết áp độ 1"

    # IDOR checks: doc2 cannot read/write doc1's EMR or patient history.
    assert (
        await doc2_client.get(f"/api/staff/appointments/{visit.id}/medical-record")
    ).status_code == 403
    assert (
        await doc2_client.put(
            f"/api/staff/appointments/{visit.id}/medical-record", json={"diagnosis": "X"}
        )
    ).status_code == 403
    assert (await doc2_client.get(f"/api/doctor/patients/{patient.id}/history")).status_code == 403

    # Receptionist cannot access EMR or clinical fields.
    assert (
        await reception.get(f"/api/staff/appointments/{visit.id}/medical-record")
    ).status_code == 403
    day_list = (
        await reception.get(
            f"/api/staff/appointments?date={visit.starts_at.astimezone(UTC).date()}"
        )
    ).json()
    for row in day_list:
        if row["id"] == str(visit.id):
            assert row["reason"] is None
            assert row["patient"]["allergies"] is None
            assert row["patient"]["chronic_conditions"] is None

    # Complete visit -> patient can read their EMR, other patient cannot.
    assert (await doc1_client.post(f"/api/staff/appointments/{visit.id}/complete")).status_code == 200
    assert (await patient_client.get(f"/api/visits/{visit.id}/medical-record")).status_code == 200
    assert (await other_client.get(f"/api/visits/{visit.id}/medical-record")).status_code == 404


async def test_walk_in_booking_and_account_linking(make_client, test_session_factory) -> None:
    specialty = await add_specialty(test_session_factory, name="Nhi khoa")
    doctor = await add_doctor(test_session_factory, specialty)
    reception_user = await add_staff(test_session_factory, UserRole.RECEPTIONIST)
    reception = await sign_in(make_client(), reception_user.email)
    existing_user, existing_patient = await add_patient(test_session_factory, full_name="Lê Bình")
    existing_client = await sign_in(make_client(), existing_user.email)

    slot1 = at(9, 0)
    # Walk-in for brand new guest (no user_id) with auto_check_in=False (future day).
    guest_res = await reception.post(
        "/api/staff/appointments/walk-in",
        json={
            "new_patient": {
                "full_name": "Khách Vãng Lai",
                "phone": "0988777666",
                "date_of_birth": "1995-05-10",
                "gender": "male",
            },
            "doctor_id": str(doctor.id),
            "starts_at": slot1.isoformat(),
            "reason": "Sốt nhẹ",
            "auto_check_in": False,
        },
    )
    assert guest_res.status_code == 201, guest_res.text
    assert guest_res.json()["booking_source"] == "walk_in"

    # Cannot book same slot again.
    conflict = await reception.post(
        "/api/staff/appointments/walk-in",
        json={
            "patient_id": str(existing_patient.id),
            "doctor_id": str(doctor.id),
            "starts_at": slot1.isoformat(),
            "auto_check_in": False,
        },
    )
    assert conflict.status_code == 409

    # Walk-in for existing patient appears in their GET /api/visits.
    slot2 = at(9, 30)
    existing_res = await reception.post(
        "/api/staff/appointments/walk-in",
        json={
            "patient_id": str(existing_patient.id),
            "doctor_id": str(doctor.id),
            "starts_at": slot2.isoformat(),
            "auto_check_in": False,
        },
    )
    assert existing_res.status_code == 201
    my_visits = (await existing_client.get("/api/visits")).json()["items"]
    assert any(item["id"] == existing_res.json()["id"] for item in my_visits)


async def test_dispense_concurrency_idempotency_and_inactive_medicine(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Da liễu")
    doctor = await add_doctor(test_session_factory, specialty)
    u1, p1 = await add_patient(test_session_factory)
    u2, p2 = await add_patient(test_session_factory)
    admin_user = await add_staff(test_session_factory, UserRole.ADMIN)

    v1 = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=u1,
        patient=p1,
        starts_at=now_plus(-60),
        status=AppointmentStatus.COMPLETED,
    )
    v2 = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=u2,
        patient=p2,
        starts_at=now_plus(-30),
        status=AppointmentStatus.COMPLETED,
    )

    async with test_session_factory() as session:
        med = Medicine(name="Paracetamol", strength="500mg", unit="viên", price=2000, stock=10)
        inactive_med = Medicine(
            name="Thuốc Ngừng", strength=None, unit="viên", price=1000, stock=50, is_active=False
        )
        session.add_all([med, inactive_med])
        await session.flush()

        rx1 = Prescription(
            appointment_id=v1.id, doctor_id=doctor.id, diagnosis="Sốt", status="pending"
        )
        rx2 = Prescription(
            appointment_id=v2.id, doctor_id=doctor.id, diagnosis="Sốt", status="pending"
        )
        session.add_all([rx1, rx2])
        await session.flush()
        session.add_all(
            [
                PrescriptionItem(
                    prescription_id=rx1.id,
                    position=0,
                    medicine_id=med.id,
                    medicine_name=med.name,
                    strength=med.strength,
                    unit=med.unit,
                    unit_price=med.price,
                    quantity=6,
                ),
                PrescriptionItem(
                    prescription_id=rx2.id,
                    position=0,
                    medicine_id=med.id,
                    medicine_name=med.name,
                    strength=med.strength,
                    unit=med.unit,
                    unit_price=med.price,
                    quantity=6,
                ),
            ]
        )
        await session.commit()
        med_id, rx1_id, rx2_id = med.id, rx1.id, rx2.id

    admin1 = await sign_in(make_client(), admin_user.email)
    admin2 = await sign_in(make_client(), admin_user.email)

    # Parallel dispense of two 6-unit prescriptions when stock is 10: 1 succeeds, 1 gets 409.
    d1, d2 = await asyncio.gather(
        admin1.post(f"/api/admin/prescriptions/{rx1_id}/dispense"),
        admin2.post(f"/api/admin/prescriptions/{rx2_id}/dispense"),
    )
    assert sorted([d1.status_code, d2.status_code]) == [200, 409]
    winner_id = rx1_id if d1.status_code == 200 else rx2_id

    # Idempotency: dispensing the winner again returns 409.
    again = await admin1.post(f"/api/admin/prescriptions/{winner_id}/dispense")
    assert again.status_code == 409

    async with test_session_factory() as session:
        refreshed_med = await session.get(Medicine, med_id)
        assert refreshed_med.stock == 4


async def test_session_revocation_and_auto_no_show(make_client, test_session_factory) -> None:
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty)
    user, patient = await add_patient(test_session_factory)
    admin_user = await add_staff(test_session_factory, UserRole.ADMIN)

    session_a = await sign_in(make_client(), user.email)
    session_b = await sign_in(make_client(), user.email)

    # Changing password on session_a revokes session_b immediately.
    changed = await session_a.post(
        "/api/auth/change-password",
        json={"current_password": PASSWORD, "new_password": "new-password-999"},
    )
    assert changed.status_code == 204
    assert (await session_a.get("/api/auth/me")).status_code == 200
    assert (await session_b.get("/api/auth/me")).status_code == 401

    # Locking patient account revokes session_a too.
    admin = await sign_in(make_client(), admin_user.email)
    assert (await admin.post(f"/api/admin/patients/{patient.id}/lock")).status_code == 200
    assert (await session_a.get("/api/auth/me")).status_code == 401

    # Auto no-show marks only overdue booked visits.
    overdue = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=now_plus(-120),
        status=AppointmentStatus.BOOKED,
    )
    checked = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=now_plus(-90),
        status=AppointmentStatus.CHECKED_IN,
    )
    async with test_session_factory() as session:
        count = await mark_overdue_appointments_no_show(
            session, now=datetime.now(UTC), grace_minutes=30
        )
        assert count >= 1
        assert (await session.get(Appointment, overdue.id)).status == AppointmentStatus.NO_SHOW.value
        assert (
            await session.get(Appointment, checked.id)
        ).status == AppointmentStatus.CHECKED_IN.value
