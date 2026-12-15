"""The administration page's visits, on PostgreSQL: the list with its filters, and cancelling a
visit for the clinic with a reason the patient sees.

Other tests write visits to the same database, so each test lists its own doctor's visits.
"""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
from clinic_support import (
    add_doctor,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    local_day,
    now_plus,
    sign_in,
)

from app.models import AppointmentStatus, UserRole

pytestmark = pytest.mark.integration


async def admin_client(make_client, factory):
    return await sign_in(make_client(), (await add_staff(factory, UserRole.ADMIN)).email)


async def test_the_list_filters_by_day_status_and_patient_and_pages(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty, full_name="BS. Lịch")
    lan_user, lan = await add_patient(test_session_factory, full_name="Trần Thị Lan")
    minh_user, minh = await add_patient(test_session_factory, full_name="Lê Văn Minh")
    first = await insert_visit(
        test_session_factory, doctor=doctor, user=lan_user, patient=lan, starts_at=at(8, 0)
    )
    await insert_visit(
        test_session_factory, doctor=doctor, user=minh_user, patient=minh, starts_at=at(9, 0)
    )
    later = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=minh_user,
        patient=minh,
        starts_at=at(9, 0, days=3),
        status=AppointmentStatus.COMPLETED,
    )
    base = f"/api/admin/visits?doctor_id={doctor.id}"

    everything = (await admin.get(base)).json()
    assert everything["total"] == 3
    assert [item["id"] for item in everything["items"]][0] == str(first.id)
    assert everything["items"][0]["patient"]["phone"] == "0912345678"
    assert everything["items"][0]["reason"] is None

    one_day = (await admin.get(f"{base}&date_from={local_day(1)}&date_to={local_day(1)}")).json()
    assert one_day["total"] == 2
    done = (await admin.get(f"{base}&status=completed")).json()
    assert [item["id"] for item in done["items"]] == [str(later.id)]
    by_name = (await admin.get(f"{base}&q=minh")).json()
    assert by_name["total"] == 2
    by_code = (await admin.get(f"{base}&q={first.booking_code.lower()}")).json()
    assert [item["id"] for item in by_code["items"]] == [str(first.id)]
    page = (await admin.get(f"{base}&limit=1&offset=1")).json()
    assert page["total"] == 3 and len(page["items"]) == 1
    assert page["limit"] == 1 and page["offset"] == 1
    assert (await admin.get(f"{base}&q=100%25")).json()["total"] == 0


async def test_the_list_rejects_a_backwards_range_and_is_for_administrators(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    backwards = await admin.get(
        f"/api/admin/visits?date_from={local_day(2)}&date_to={local_day(1)}"
    )
    assert backwards.status_code == 422
    assert (await admin.get("/api/admin/visits?status=lost")).status_code == 422

    reception = await sign_in(
        make_client(), (await add_staff(test_session_factory, UserRole.RECEPTIONIST)).email
    )
    assert (await reception.get("/api/admin/visits")).status_code == 403
    assert (await make_client().get("/api/admin/visits")).status_code == 401


async def test_cancelling_for_the_clinic_keeps_the_reason_for_the_patient(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty, full_name="BS. Bận")
    user, patient = await add_patient(test_session_factory)
    visit = await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(10, 0)
    )

    response = await admin.post(
        f"/api/admin/visits/{visit.id}/cancel", json={"reason": "  Bác sĩ đi hội chẩn  "}
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "cancelled"
    assert body["cancelled_by"] == "clinic"
    assert body["cancel_reason"] == "Bác sĩ đi hội chẩn"
    assert body["cancelled_at"] is not None
    cancelled = (
        await admin.get(f"/api/admin/visits?doctor_id={doctor.id}&status=cancelled")
    ).json()
    assert [item["cancel_reason"] for item in cancelled["items"]] == ["Bác sĩ đi hội chẩn"]

    patient_client = await sign_in(make_client(), user.email)
    mine = (await patient_client.get("/api/visits")).json()
    seen = next(item for item in mine["items"] if item["id"] == str(visit.id))
    assert seen["cancelled_by"] == "clinic"
    assert seen["cancel_reason"] == "Bác sĩ đi hội chẩn"

    # Only a booked visit can be cancelled, and twice is a conflict.
    again = await admin.post(f"/api/admin/visits/{visit.id}/cancel", json={})
    assert again.status_code == 409
    assert again.json()["code"] == "invalid_status"


async def test_a_visit_already_under_way_cannot_be_cancelled_and_others_are_not_found(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty)
    user, patient = await add_patient(test_session_factory)
    arrived = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=now_plus(10),
        status=AppointmentStatus.CHECKED_IN,
    )
    without_reason = await insert_visit(
        test_session_factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=now_plus(60) + timedelta(days=2),
    )

    blocked = await admin.post(f"/api/admin/visits/{arrived.id}/cancel", json={})
    assert blocked.status_code == 409
    missing = await admin.post(f"/api/admin/visits/{uuid4()}/cancel", json={})
    assert missing.status_code == 404
    too_long = await admin.post(
        f"/api/admin/visits/{without_reason.id}/cancel", json={"reason": "x" * 201}
    )
    assert too_long.status_code == 422
    plain = await admin.post(f"/api/admin/visits/{without_reason.id}/cancel", json={"reason": " "})
    assert plain.status_code == 200
    assert plain.json()["cancel_reason"] is None


async def test_time_off_passes_its_reason_to_the_visits_it_cancels(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty)
    user, patient = await add_patient(test_session_factory)
    visit = await insert_visit(
        test_session_factory, doctor=doctor, user=user, patient=patient, starts_at=at(10, 0)
    )

    response = await admin.post(
        f"/api/admin/doctors/{doctor.id}/time-off",
        json={
            "starts_at": at(7, 0).isoformat(),
            "ends_at": at(12, 0).isoformat(),
            "reason": "Nghỉ phép",
        },
    )

    assert response.status_code == 201, response.text
    assert response.json()["cancelled_visits"] == 1
    listed = (await admin.get(f"/api/admin/visits?doctor_id={doctor.id}")).json()
    assert listed["items"][0]["id"] == str(visit.id)
    assert listed["items"][0]["cancel_reason"] == "Nghỉ phép"
