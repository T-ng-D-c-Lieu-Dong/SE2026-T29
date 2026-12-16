"""Prescriptions on PostgreSQL: a doctor writes one for a finished visit and changes it until
the pharmacy hands it out; the patient reads theirs; handing it out takes every medicine off the
stock, or nothing when one is short.

Other tests add medicines to the same database, so each test uses names of its own.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import uuid4

import pytest
from clinic_support import (
    add_doctor,
    add_doctor_account,
    add_patient,
    add_specialty,
    add_staff,
    at,
    insert_visit,
    local_day,
    sign_in,
)

from app.models import Appointment, AppointmentStatus, Doctor, UserRole

pytestmark = pytest.mark.integration


@dataclass
class Visit:
    appointment: Appointment
    doctor: Doctor
    doctor_email: str
    patient_email: str


async def admin_client(make_client, factory):
    return await sign_in(make_client(), (await add_staff(factory, UserRole.ADMIN)).email)


async def visit_of(
    factory,
    *,
    status: AppointmentStatus = AppointmentStatus.COMPLETED,
    full_name: str = "Trần Thị Lan",
) -> Visit:
    """A visit yesterday at 09:00 of a new doctor who has an account."""
    specialty = await add_specialty(factory)
    doctor = await add_doctor(factory, specialty, full_name="Nguyễn Văn An", title="BS")
    account = await add_doctor_account(factory, doctor)
    user, patient = await add_patient(factory, full_name=full_name)
    appointment = await insert_visit(
        factory,
        doctor=doctor,
        user=user,
        patient=patient,
        starts_at=at(9, 0, days=-1),
        status=status,
    )
    return Visit(
        appointment=appointment,
        doctor=doctor,
        doctor_email=account.email,
        patient_email=user.email,
    )


async def doctor_client(make_client, visit: Visit):
    return await sign_in(make_client(), visit.doctor_email)


async def medicine(admin, *, price: int = 1500, stock: int = 0, **fields) -> dict:
    payload = {
        "name": f"Thuốc {uuid4().hex[:6]}",
        "strength": "500 mg",
        "unit": "viên",
        "price": price,
    } | fields
    created = await admin.post("/api/admin/medicines", json=payload)
    assert created.status_code == 201, created.text
    body = created.json()
    if stock:
        received = await admin.post(
            f"/api/admin/medicines/{body['id']}/import", json={"quantity": stock}
        )
        body = received.json()
    return body


def prescription(*lines, diagnosis: str = "Viêm họng cấp", advice: str | None = None) -> dict:
    return {
        "diagnosis": diagnosis,
        "advice": advice,
        "items": [
            {"medicine_id": item["id"], "quantity": quantity, **extra}
            for item, quantity, extra in lines
        ],
    }


async def stock_of(admin, medicine_id: str) -> int:
    medicines = (await admin.get("/api/admin/medicines")).json()
    return next(item["stock"] for item in medicines if item["id"] == medicine_id)


async def test_a_doctor_prescribes_for_a_finished_visit_and_changes_it(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    visit = await visit_of(test_session_factory)
    doctor = await doctor_client(make_client, visit)
    amoxicillin = await medicine(admin, price=1500, stock=40, name=f"Amoxicillin {uuid4().hex[:4]}")
    siro = await medicine(admin, price=2000, stock=5, unit="chai", strength=None)
    stopped = await medicine(admin)
    await admin.patch(f"/api/admin/medicines/{stopped['id']}", json={"is_active": False})
    url = f"/api/staff/appointments/{visit.appointment.id}/prescription"

    choices = {item["id"]: item for item in (await doctor.get("/api/staff/medicines")).json()}
    assert choices[amoxicillin["id"]]["stock"] == 40
    assert stopped["id"] not in choices
    assert (await doctor.get(url)).status_code == 404

    saved = await doctor.put(
        url,
        json=prescription(
            (amoxicillin, 10, {"usage": " Uống 1 viên sau ăn ", "days": 5}),
            (siro, 2, {}),
            diagnosis=" Viêm họng cấp ",
            advice="Uống nhiều nước",
        ),
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["status"] == "pending" and body["diagnosis"] == "Viêm họng cấp"
    assert body["visit_id"] == str(visit.appointment.id)
    assert body["doctor"]["id"] == str(visit.doctor.id)
    first, second = body["items"]
    assert first["name"] == amoxicillin["name"] and first["usage"] == "Uống 1 viên sau ăn"
    assert first["days"] == 5 and first["amount"] == 15000
    assert second["unit"] == "chai" and second["strength"] is None
    assert body["total"] == 19000
    day = (await doctor.get("/api/staff/appointments", params={"date": str(local_day(-1))})).json()
    assert day[0]["prescription_status"] == "pending"

    # The price at the last save is the one the prescription keeps.
    await admin.patch(f"/api/admin/medicines/{amoxicillin['id']}", json={"price": 1800})
    changed = await doctor.put(url, json=prescription((amoxicillin, 5, {})))
    assert changed.json()["id"] == body["id"]
    assert [item["unit_price"] for item in changed.json()["items"]] == [1800]
    assert changed.json()["total"] == 9000
    assert (await doctor.get(url)).json()["total"] == 9000

    twice = prescription((amoxicillin, 1, {}), (amoxicillin, 2, {}))
    assert (await doctor.put(url, json=twice)).status_code == 422
    assert (await doctor.put(url, json={"diagnosis": "x", "items": []})).status_code == 422
    assert (
        await doctor.put(url, json=prescription((siro, 1, {}), diagnosis="  "))
    ).status_code == 422
    inactive = await doctor.put(url, json=prescription((stopped, 1, {})))
    assert inactive.status_code == 409 and inactive.json()["code"] == "medicine_inactive"
    unknown = await doctor.put(url, json=prescription(({"id": str(uuid4())}, 1, {})))
    assert unknown.status_code == 404


async def test_only_a_finished_visit_of_the_doctor_gets_one(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    booked = await visit_of(test_session_factory, status=AppointmentStatus.CHECKED_IN)
    finished = await visit_of(test_session_factory)
    doctor = await doctor_client(make_client, booked)
    item = await medicine(admin, stock=3)
    payload = prescription((item, 1, {}))

    early = await doctor.put(
        f"/api/staff/appointments/{booked.appointment.id}/prescription", json=payload
    )
    assert early.status_code == 409 and early.json()["code"] == "visit_not_completed"
    # Another doctor's visit is not there for them.
    other = await doctor.put(
        f"/api/staff/appointments/{finished.appointment.id}/prescription", json=payload
    )
    assert other.status_code == 404
    reception = await sign_in(
        make_client(), (await add_staff(test_session_factory, UserRole.RECEPTIONIST)).email
    )
    url = f"/api/staff/appointments/{finished.appointment.id}/prescription"
    assert (await reception.put(url, json=payload)).status_code == 403
    assert (await reception.get("/api/staff/medicines")).status_code == 403
    # An administrator may write it for any doctor.
    assert (await admin.put(url, json=payload)).status_code == 200


async def test_the_patient_reads_their_own_prescription(make_client, test_session_factory) -> None:
    admin = await admin_client(make_client, test_session_factory)
    visit = await visit_of(test_session_factory)
    doctor = await doctor_client(make_client, visit)
    patient = await sign_in(make_client(), visit.patient_email)
    item = await medicine(admin, stock=3)
    url = f"/api/visits/{visit.appointment.id}/prescription"

    assert (await patient.get(url)).status_code == 404
    assert (await patient.get("/api/visits")).json()["items"][0]["prescription_status"] is None
    await doctor.put(
        f"/api/staff/appointments/{visit.appointment.id}/prescription",
        json=prescription((item, 2, {"usage": "Ngày 2 lần"}), advice="Tái khám sau 5 ngày"),
    )

    read = await patient.get(url)
    assert read.status_code == 200
    assert read.json()["advice"] == "Tái khám sau 5 ngày"
    assert read.json()["items"][0]["usage"] == "Ngày 2 lần"
    listed = (await patient.get("/api/visits")).json()["items"][0]
    assert listed["prescription_status"] == "pending"
    stranger, _ = await add_patient(test_session_factory)
    other = await sign_in(make_client(), stranger.email)
    assert (await other.get(url)).status_code == 404


async def test_handing_out_takes_all_the_stock_or_nothing(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    visit = await visit_of(test_session_factory, full_name="Lê Minh Châu")
    doctor = await doctor_client(make_client, visit)
    plenty = await medicine(admin, stock=10)
    scarce = await medicine(admin, stock=1, unit="chai", strength=None)
    written = await doctor.put(
        f"/api/staff/appointments/{visit.appointment.id}/prescription",
        json=prescription((plenty, 4, {}), (scarce, 3, {})),
    )
    prescription_id = written.json()["id"]

    waiting = await admin.get(
        "/api/admin/prescriptions", params={"status": "pending", "q": "Minh Châu"}
    )
    assert waiting.json()["total"] == 1
    summary = waiting.json()["items"][0]
    assert summary["patient_name"] == "Lê Minh Châu" and summary["items"] == 2
    assert summary["total"] == 4 * 1500 + 3 * 1500
    detail = (await admin.get(f"/api/admin/prescriptions/{prescription_id}")).json()
    assert [item["in_stock"] for item in detail["items"]] == [10, 1]

    short = await admin.post(f"/api/admin/prescriptions/{prescription_id}/dispense")
    assert short.status_code == 409 and short.json()["code"] == "stock_short"
    assert short.json()["lacking"] == [
        {
            "medicine_id": scarce["id"],
            "name": scarce["name"],
            "strength": None,
            "unit": "chai",
            "needed": 3,
            "in_stock": 1,
        }
    ]
    # Nothing came off the stock, not even the medicine there was enough of.
    assert await stock_of(admin, plenty["id"]) == 10
    dispensed_moves = await admin.get(
        "/api/admin/stock-movements", params={"medicine_id": plenty["id"], "kind": "dispense"}
    )
    assert dispensed_moves.json()["total"] == 0

    await admin.post(f"/api/admin/medicines/{scarce['id']}/import", json={"quantity": 5})
    handed = await admin.post(f"/api/admin/prescriptions/{prescription_id}/dispense")
    assert handed.status_code == 200, handed.text
    assert handed.json()["status"] == "dispensed" and handed.json()["dispensed_at"]
    assert [item["in_stock"] for item in handed.json()["items"]] == [6, 3]
    assert await stock_of(admin, plenty["id"]) == 6
    moves = (
        await admin.get(
            "/api/admin/stock-movements", params={"medicine_id": plenty["id"], "kind": "dispense"}
        )
    ).json()["items"]
    assert [(move["quantity"], move["stock_after"]) for move in moves] == [(-4, 6)]
    assert moves[0]["actor_name"] == "Admin Test"

    again = await admin.post(f"/api/admin/prescriptions/{prescription_id}/dispense")
    assert again.status_code == 409 and again.json()["code"] == "prescription_dispensed"
    locked = await doctor.put(
        f"/api/staff/appointments/{visit.appointment.id}/prescription",
        json=prescription((plenty, 1, {})),
    )
    assert locked.status_code == 409 and locked.json()["code"] == "prescription_dispensed"
    handed_out = await admin.get(
        "/api/admin/prescriptions", params={"status": "dispensed", "q": "Minh Châu"}
    )
    assert handed_out.json()["total"] == 1
    still_waiting = await admin.get(
        "/api/admin/prescriptions", params={"status": "pending", "q": "Minh Châu"}
    )
    assert still_waiting.json()["total"] == 0
    missing = await admin.post(f"/api/admin/prescriptions/{uuid4()}/dispense")
    assert missing.status_code == 404


async def test_prescriptions_are_handed_out_by_administrators_only(
    make_client, test_session_factory
) -> None:
    visit = await visit_of(test_session_factory)
    doctor = await doctor_client(make_client, visit)
    assert (await doctor.get("/api/admin/prescriptions")).status_code == 403
    assert (await doctor.post(f"/api/admin/prescriptions/{uuid4()}/dispense")).status_code == 403
    assert (await make_client().get("/api/admin/prescriptions")).status_code == 401
