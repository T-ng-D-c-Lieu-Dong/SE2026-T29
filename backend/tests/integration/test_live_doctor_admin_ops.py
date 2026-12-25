"""Integration tests for live clinic board, cinema slot map & holds, in-app notifications,
doctor self-service APIs, and admin dashboard / staff management."""

from __future__ import annotations

import pytest
from clinic_support import (
    add_doctor,
    add_doctor_account,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    now_plus,
    sign_in,
)

from app.models import AppointmentStatus, Medicine, UserRole

pytestmark = pytest.mark.integration


async def test_cinema_slot_map_slot_holds_and_conflict_protection(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Nội tổng quát")
    doctor = await add_doctor(test_session_factory, specialty, slot_minutes=30)
    u1, _ = await add_patient(test_session_factory, full_name="Khách 1")
    u2, _ = await add_patient(test_session_factory, full_name="Khách 2")
    c1 = await sign_in(make_client(), u1.email)
    c2 = await sign_in(make_client(), u2.email)

    target_slot = at(10, 0)
    other_slot = at(10, 30)
    day_str = target_slot.date().isoformat()

    # Patient 1 holds 10:00
    hold_res = await c1.post(
        f"/api/doctors/{doctor.id}/slot-holds",
        json={"starts_at": target_slot.isoformat(), "holder_token": "holder-token-client-1"},
    )
    assert hold_res.status_code == 201, hold_res.text
    hold_id = hold_res.json()["id"]

    # Slot map shows held_by_me=True for c1 and held_by_me=False for c2
    map_c1 = (
        await c1.get(
            f"/api/doctors/{doctor.id}/slot-map?date={day_str}&holder_token=holder-token-client-1"
        )
    ).json()
    entry_c1 = next(e for e in map_c1 if e["starts_at"] == target_slot.isoformat())
    assert entry_c1["state"] == "held" and entry_c1["held_by_me"] is True

    map_c2 = (
        await c2.get(
            f"/api/doctors/{doctor.id}/slot-map?date={day_str}&holder_token=holder-token-client-2"
        )
    ).json()
    entry_c2 = next(e for e in map_c2 if e["starts_at"] == target_slot.isoformat())
    assert entry_c2["state"] == "held" and entry_c2["held_by_me"] is False

    # Patient 2 cannot hold or book the held slot
    assert (
        await c2.post(
            f"/api/doctors/{doctor.id}/slot-holds",
            json={"starts_at": target_slot.isoformat(), "holder_token": "holder-token-client-2"},
        )
    ).status_code == 409
    assert (
        await c2.post(
            "/api/visits",
            json={
                "doctor_id": str(doctor.id),
                "starts_at": target_slot.isoformat(),
                "reason": "Tranh slot",
                "holder_token": "holder-token-client-2",
            },
        )
    ).status_code == 409

    # Patient 1 books their held slot successfully
    booked = await c1.post(
        "/api/visits",
        json={
            "doctor_id": str(doctor.id),
            "starts_at": target_slot.isoformat(),
            "reason": "Đặt đúng chỗ giữ",
            "holder_token": "holder-token-client-1",
        },
    )
    assert booked.status_code == 201, booked.text

    # Slot map now marks 10:00 as booked
    map_after = (await c2.get(f"/api/doctors/{doctor.id}/slot-map?date={day_str}")).json()
    assert (
        next(e for e in map_after if e["starts_at"] == target_slot.isoformat())["state"] == "booked"
    )

    # Hold and release another slot cleanly
    hold2 = (
        await c2.post(
            f"/api/doctors/{doctor.id}/slot-holds",
            json={"starts_at": other_slot.isoformat(), "holder_token": "holder-token-client-2"},
        )
    ).json()
    assert (
        await c2.delete(f"/api/slot-holds/{hold2['id']}?holder_token=holder-token-client-2")
    ).status_code == 204
    assert (
        await c1.delete(f"/api/slot-holds/{hold_id}?holder_token=holder-token-client-1")
    ).status_code == 204


async def test_live_status_queue_progress_and_notifications(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Tim mạch")
    doctor = await add_doctor(test_session_factory, specialty, slot_minutes=20)
    u_doc = await add_doctor_account(test_session_factory, doctor)
    u1, p1 = await add_patient(test_session_factory, full_name="Bệnh nhân A")
    u2, p2 = await add_patient(test_session_factory, full_name="Bệnh nhân B")

    v1 = await insert_visit(
        test_session_factory, doctor=doctor, user=u1, patient=p1, starts_at=now_plus(5)
    )
    v2 = await insert_visit(
        test_session_factory, doctor=doctor, user=u2, patient=p2, starts_at=now_plus(25)
    )

    doc_client = await sign_in(make_client(), u_doc.email)
    p1_client = await sign_in(make_client(), u1.email)
    p2_client = await sign_in(make_client(), u2.email)

    assert (await doc_client.post(f"/api/staff/appointments/{v1.id}/check-in")).status_code == 200
    assert (await doc_client.post(f"/api/staff/appointments/{v2.id}/check-in")).status_code == 200
    assert (await doc_client.post(f"/api/staff/appointments/{v1.id}/start")).status_code == 200

    # Public live clinic status reports current_queue_number=1 and waiting_count=1
    live = (await make_client().get("/api/clinic/live-status")).json()
    doc_live = next(item for item in live if item["doctor_id"] == str(doctor.id))
    assert doc_live["current_queue_number"] == 1
    assert doc_live["waiting_count"] == 1
    assert doc_live["estimated_wait_minutes"] > 0

    # Patient 2 sees live queue progress in GET /api/visits
    p2_visits = (await p2_client.get("/api/visits")).json()["items"]
    assert p2_visits[0]["current_queue_number"] == 1
    assert p2_visits[0]["ahead_in_queue"] == 0
    assert p2_visits[0]["estimated_wait_minutes"] is not None

    # Patient 1 received an in-app notification when called in
    notifs = (await p1_client.get("/api/notifications")).json()
    assert notifs["unread_count"] >= 1
    assert any(n["kind"] == "visit_called" for n in notifs["items"])

    first_id = notifs["items"][0]["id"]
    assert (await p1_client.patch(f"/api/notifications/{first_id}/read")).status_code == 200
    assert (await p1_client.post("/api/notifications/read-all")).status_code == 204
    assert (await p1_client.get("/api/notifications")).json()["unread_count"] == 0


async def test_doctor_detail_schedule_timeoff_followup_stats_and_idor(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Nhi khoa")
    doc1 = await add_doctor(test_session_factory, specialty)
    doc2 = await add_doctor(test_session_factory, specialty)
    u_doc1 = await add_doctor_account(test_session_factory, doc1)
    u_doc2 = await add_doctor_account(test_session_factory, doc2)
    u_pat, pat = await add_patient(test_session_factory, full_name="Bé Minh")

    past_visit = await insert_visit(
        test_session_factory,
        doctor=doc1,
        user=u_pat,
        patient=pat,
        starts_at=now_plus(-24 * 60),
        status=AppointmentStatus.COMPLETED,
    )
    future_visit = await insert_visit(
        test_session_factory,
        doctor=doc1,
        user=u_pat,
        patient=pat,
        starts_at=at(9, 0, days=2),
        status=AppointmentStatus.BOOKED,
    )

    doc1_client = await sign_in(make_client(), u_doc1.email)
    doc2_client = await sign_in(make_client(), u_doc2.email)
    pat_client = await sign_in(make_client(), u_pat.email)

    # Single visit detail works for past days; another doctor is forbidden (403)
    detail = await doc1_client.get(f"/api/staff/appointments/{past_visit.id}")
    assert detail.status_code == 200
    assert detail.json()["id"] == str(past_visit.id)
    assert (await doc2_client.get(f"/api/staff/appointments/{past_visit.id}")).status_code == 403

    # Self schedule & time-off cancels overlapping booked visit and notifies patient
    sched = await doc1_client.get("/api/doctor/schedule")
    assert sched.status_code == 200
    assert sched.json()["doctor"]["id"] == str(doc1.id)

    to_start = at(8, 0, days=2)
    to_end = at(12, 0, days=2)
    timeoff_res = await doc1_client.post(
        "/api/doctor/time-off",
        json={
            "starts_at": to_start.isoformat(),
            "ends_at": to_end.isoformat(),
            "reason": "Hội thảo",
        },
    )
    assert timeoff_res.status_code == 201, timeoff_res.text
    assert timeoff_res.json()["cancelled_visits"] == 1
    timeoff_id = timeoff_res.json()["id"]

    # Another doctor cannot delete doc1's time off
    assert (await doc2_client.delete(f"/api/doctor/time-off/{timeoff_id}")).status_code == 403
    assert (await doc1_client.delete(f"/api/doctor/time-off/{timeoff_id}")).status_code == 204

    # Follow-up booking creates a real visit and notifies patient; doc2 is forbidden
    followup_slot = at(10, 0, days=4)
    assert (
        await doc2_client.post(
            f"/api/doctor/appointments/{past_visit.id}/follow-up",
            json={"starts_at": followup_slot.isoformat(), "reason": "Tái khám"},
        )
    ).status_code == 403
    followup = await doc1_client.post(
        f"/api/doctor/appointments/{past_visit.id}/follow-up",
        json={"starts_at": followup_slot.isoformat(), "reason": "Tái khám sau 1 tuần"},
    )
    assert followup.status_code == 201, followup.text
    assert followup.json()["status"] == "booked"

    pat_notifs = (await pat_client.get("/api/notifications")).json()["items"]
    kinds = {n["kind"] for n in pat_notifs}
    assert {"visit_cancelled", "follow_up_booked"} <= kinds

    # Personal stats
    stats = await doc1_client.get("/api/doctor/stats?days=30")
    assert stats.status_code == 200
    body = stats.json()
    assert body["completed"] >= 1
    assert body["total_visits"] >= 1
    assert future_visit.id is not None


async def test_admin_dashboard_and_staff_management_rbac(make_client, test_session_factory) -> None:
    specialty = await add_specialty(test_session_factory, name="Da liễu")
    doc = await add_doctor(test_session_factory, specialty)
    await add_doctor_account(test_session_factory, doc)
    admin_user = await add_staff(test_session_factory, UserRole.ADMIN)
    pat_user, _ = await add_patient(test_session_factory)

    async with test_session_factory() as session:
        session.add(
            Medicine(
                name="Kem bôi da",
                strength="10g",
                unit="tuýp",
                price=25000,
                stock=3,
                low_stock_at=10,
                is_active=True,
            )
        )
        await session.commit()

    admin_client = await sign_in(make_client(), admin_user.email)
    pat_client = await sign_in(make_client(), pat_user.email)

    # Non-admin forbidden
    assert (await pat_client.get("/api/admin/dashboard")).status_code == 403
    assert (
        await pat_client.post(
            "/api/admin/staff",
            json={
                "email": "x@clinic.test",
                "password": "password123",
                "full_name": "X",
                "role": "receptionist",
            },
        )
    ).status_code == 403

    # Dashboard returns KPIs and low stock medicines
    dash = await admin_client.get("/api/admin/dashboard")
    assert dash.status_code == 200, dash.text
    dash_data = dash.json()
    assert dash_data["active_doctors_count"] >= 1
    assert any(m["name"] == "Kem bôi da" for m in dash_data["low_stock_medicines"])

    # Admin creates a receptionist account, signs them in, then locks them -> session revoked (401)
    created = await admin_client.post(
        "/api/admin/staff",
        json={
            "email": "letan.new@clinic.test",
            "password": "password123",
            "full_name": "Lễ Tân Mới",
            "role": "receptionist",
        },
    )
    assert created.status_code == 201, created.text
    staff_id = created.json()["id"]

    rec_client = await sign_in(make_client(), "letan.new@clinic.test", "password123")
    assert (await rec_client.get("/api/auth/me")).status_code == 200

    # Admin cannot lock themselves
    assert (
        await admin_client.patch(
            f"/api/admin/staff/{admin_user.id}/active", json={"is_active": False}
        )
    ).status_code == 409

    # Locking receptionist immediately revokes their session
    locked = await admin_client.patch(
        f"/api/admin/staff/{staff_id}/active", json={"is_active": False}
    )
    assert locked.status_code == 200
    assert locked.json()["is_active"] is False
    assert (await rec_client.get("/api/auth/me")).status_code == 401
