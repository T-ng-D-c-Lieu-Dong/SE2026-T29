"""The clinic's rooms, on PostgreSQL: adding and changing them, giving doctors one, closing a
room that has doctors and deleting one that has none.

Other tests add rooms to the same database, so each test uses codes of its own.
"""

from __future__ import annotations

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

from app.models import AppointmentStatus, Doctor, UserRole

pytestmark = pytest.mark.integration


async def admin_client(make_client, factory):
    return await sign_in(make_client(), (await add_staff(factory, UserRole.ADMIN)).email)


def code(prefix: str = "P") -> str:
    return f"{prefix}.{uuid4().hex[:6]}"


async def new_doctor(admin, specialty_id, room_id=None) -> dict:
    response = await admin.post(
        "/api/admin/doctors",
        json={
            "specialty_id": str(specialty_id),
            "full_name": "Nguyễn Văn An",
            "room_id": room_id,
            "account": {"email": unique_email("doctor"), "password": PASSWORD},
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_rooms_are_listed_by_floor_and_codes_are_unique(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory, name="Tim mạch")
    upstairs, ground = code("B"), code("A")

    created = await admin.post(
        "/api/admin/rooms",
        json={
            "code": f"  {upstairs} ",
            "name": "Phòng siêu âm",
            "floor": 2,
            "specialty_id": str(specialty.id),
        },
    )
    await admin.post("/api/admin/rooms", json={"code": ground, "floor": 1})

    assert created.status_code == 201, created.text
    body = created.json()
    assert body["code"] == upstairs
    assert body["specialty"] == {"id": str(specialty.id), "name": "Tim mạch"}
    assert body["is_active"] is True and body["doctors"] == 0
    listed = [room["code"] for room in (await admin.get("/api/admin/rooms")).json()]
    assert listed.index(ground) < listed.index(upstairs)

    taken = await admin.post("/api/admin/rooms", json={"code": upstairs})
    assert taken.status_code == 409 and taken.json()["code"] == "room_taken"
    unknown = await admin.post(
        "/api/admin/rooms", json={"code": code(), "specialty_id": str(uuid4())}
    )
    assert unknown.status_code == 404
    assert (await admin.post("/api/admin/rooms", json={"code": " "})).status_code == 422
    too_high = await admin.post("/api/admin/rooms", json={"code": code(), "floor": 999})
    assert too_high.status_code == 422
    renamed_taken = await admin.patch(f"/api/admin/rooms/{body['id']}", json={"code": ground})
    assert renamed_taken.status_code == 409


async def test_a_doctor_gets_a_room_and_its_new_code(make_client, test_session_factory) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    room = (await admin.post("/api/admin/rooms", json={"code": code(), "floor": 1})).json()

    doctor = await new_doctor(admin, specialty.id, room["id"])

    assert doctor["room"] == room["code"] and doctor["room_id"] == room["id"]
    rooms = {item["id"]: item for item in (await admin.get("/api/admin/rooms")).json()}
    assert rooms[room["id"]]["doctors"] == 1

    new_code = code("Q")
    renamed = await admin.patch(f"/api/admin/rooms/{room['id']}", json={"code": new_code})
    assert renamed.status_code == 200 and renamed.json()["code"] == new_code
    public = (await make_client().get(f"/api/doctors/{doctor['id']}")).json()
    assert public["room"] == new_code

    cleared = await admin.patch(f"/api/admin/doctors/{doctor['id']}", json={"room_id": None})
    assert cleared.json()["room"] is None and cleared.json()["room_id"] is None
    missing = await admin.patch(
        f"/api/admin/doctors/{doctor['id']}", json={"room_id": str(uuid4())}
    )
    assert missing.status_code == 404


async def test_a_room_with_doctors_is_closed_not_deleted(make_client, test_session_factory) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    room = (await admin.post("/api/admin/rooms", json={"code": code()})).json()
    doctor = await new_doctor(admin, specialty.id, room["id"])

    in_use = await admin.delete(f"/api/admin/rooms/{room['id']}")
    assert in_use.status_code == 409 and in_use.json()["code"] == "room_in_use"

    closed = await admin.patch(f"/api/admin/rooms/{room['id']}", json={"is_active": False})
    assert closed.status_code == 200
    assert closed.json()["is_active"] is False and closed.json()["doctors"] == 1
    # The doctor keeps the closed room, but no one new is given it.
    kept = await admin.patch(f"/api/admin/doctors/{doctor['id']}", json={"room_id": room["id"]})
    assert kept.status_code == 200
    refused = await admin.post(
        "/api/admin/doctors",
        json={
            "specialty_id": str(specialty.id),
            "full_name": "Lê Thu Hà",
            "room_id": room["id"],
            "account": {"email": unique_email("doctor"), "password": PASSWORD},
        },
    )
    assert refused.status_code == 409 and refused.json()["code"] == "room_closed"
    assert (
        await admin.patch(f"/api/admin/rooms/{room['id']}", json={"is_active": None})
    ).status_code == 422

    await admin.patch(f"/api/admin/doctors/{doctor['id']}", json={"room_id": None})
    deleted = await admin.delete(f"/api/admin/rooms/{room['id']}")
    assert deleted.status_code == 204
    assert (await admin.delete(f"/api/admin/rooms/{room['id']}")).status_code == 404


async def test_deleting_a_room_leaves_removed_doctors_their_room_for_patients(
    make_client, test_session_factory
) -> None:
    admin = await admin_client(make_client, test_session_factory)
    specialty = await add_specialty(test_session_factory)
    room = (await admin.post("/api/admin/rooms", json={"code": code()})).json()
    doctor = await new_doctor(admin, specialty.id, room["id"])
    user, patient = await add_patient(test_session_factory)
    async with test_session_factory() as session:
        saved = await session.get(Doctor, doctor["id"])
    await insert_visit(
        test_session_factory,
        doctor=saved,
        user=user,
        patient=patient,
        starts_at=at(9, 0, days=-1),
        status=AppointmentStatus.COMPLETED,
    )
    removed = await admin.delete(f"/api/admin/doctors/{doctor['id']}")
    assert removed.status_code == 200

    # The removed doctor no longer counts, so the room can go.
    assert (await admin.delete(f"/api/admin/rooms/{room['id']}")).status_code == 204
    patient_client = await sign_in(make_client(), user.email)
    history = (await patient_client.get("/api/visits")).json()["items"]
    assert history[0]["doctor"]["room"] == room["code"]


async def test_rooms_are_for_administrators_only(make_client, test_session_factory) -> None:
    reception = await sign_in(
        make_client(), (await add_staff(test_session_factory, UserRole.RECEPTIONIST)).email
    )
    assert (await reception.get("/api/admin/rooms")).status_code == 403
    assert (await reception.post("/api/admin/rooms", json={"code": code()})).status_code == 403
    assert (await make_client().get("/api/admin/rooms")).status_code == 401


async def test_a_doctor_added_straight_to_the_database_keeps_working_without_a_room(
    make_client, test_session_factory
) -> None:
    # As the release before rooms adds one: room text, no room_id.
    specialty = await add_specialty(test_session_factory)
    doctor = await add_doctor(test_session_factory, specialty, room="P.cũ")
    admin = await admin_client(make_client, test_session_factory)
    listed = {item["id"]: item for item in (await admin.get("/api/admin/doctors")).json()}
    assert listed[str(doctor.id)]["room"] == "P.cũ"
    assert listed[str(doctor.id)]["room_id"] is None
