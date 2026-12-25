"""Integration tests for enriched doctor directory, verified reviews, family profiles,
public visit lookup, and slot waitlist notifications."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from clinic_support import (
    add_doctor,
    add_patient,
    add_specialty,
    at,
    insert_visit,
    sign_in,
)

from app.models import AppointmentStatus, Doctor, Patient, Specialty

pytestmark = pytest.mark.integration


async def test_doctor_directory_filters_sorting_and_inline_slots(
    make_client, test_session_factory
) -> None:
    cardio = await add_specialty(test_session_factory, code="tim-mach", name="Tim mạch")
    derm = await add_specialty(test_session_factory, code="da-lieu", name="Da liễu")
    doc_a = await add_doctor(test_session_factory, cardio, full_name="Lê Minh Châu")
    doc_b = await add_doctor(test_session_factory, derm, full_name="Đặng Ngọc Lan")

    async with test_session_factory() as session:
        s_cardio = await session.get(Specialty, cardio.id)
        s_derm = await session.get(Specialty, derm.id)
        a = await session.get(Doctor, doc_a.id)
        b = await session.get(Doctor, doc_b.id)
        assert s_cardio is not None and s_derm is not None
        assert a is not None and b is not None
        s_cardio.description = "Đau ngực, huyết áp cao, hồi hộp"
        s_derm.description = "Mề đay, dị ứng, viêm da cơ địa"
        a.consultation_fee = 400000
        a.experience_years = 18
        a.accepts_insurance = True
        a.bio = "Chuyên sâu tim mạch và huyết áp"
        b.consultation_fee = 200000
        b.experience_years = 8
        b.accepts_insurance = False
        b.bio = "Chuyên viêm da dị ứng"
        await session.commit()

    client = make_client()
    all_res = await client.get("/api/doctors/directory?sort=fee_asc")
    assert all_res.status_code == 200, all_res.text
    items = all_res.json()
    assert [d["full_name"] for d in items] == ["Đặng Ngọc Lan", "Lê Minh Châu"]
    assert items[0]["consultation_fee"] == 200000
    assert items[1]["consultation_fee"] == 400000
    assert items[0]["next_available_slot"] is not None
    assert len(items[0]["upcoming_slots"]) > 0

    # Symptom search matches specialty description + bio
    symptom_res = await client.get("/api/doctors/directory?q=huyết áp")
    assert symptom_res.status_code == 200
    assert [d["full_name"] for d in symptom_res.json()] == ["Lê Minh Châu"]

    # Insurance filter
    ins_res = await client.get("/api/doctors/directory?accepts_insurance=true")
    assert ins_res.status_code == 200
    assert [d["full_name"] for d in ins_res.json()] == ["Lê Minh Châu"]

    # Doctor detail endpoint returns profile + empty reviews summary
    detail_res = await client.get(f"/api/doctors/{doc_a.id}/detail")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["doctor"]["id"] == str(doc_a.id)
    assert detail["reviews"]["review_count"] == 0
    assert detail["reviews"]["avg_rating"] is None


async def test_verified_reviews_require_completed_visit_and_block_duplicates_and_idor(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Nội tổng quát")
    doctor = await add_doctor(test_session_factory, specialty, full_name="Nguyễn Văn An")
    u1, p1 = await add_patient(test_session_factory, full_name="Trần Thị Lan")
    u2, _ = await add_patient(test_session_factory, full_name="Người khác")
    c1 = await sign_in(make_client(), u1.email)
    c2 = await sign_in(make_client(), u2.email)

    booked = await insert_visit(
        test_session_factory,
        doctor=doctor,
        patient=p1,
        user=u1,
        starts_at=at(9, 0),
        status=AppointmentStatus.BOOKED,
    )
    completed = await insert_visit(
        test_session_factory,
        doctor=doctor,
        patient=p1,
        user=u1,
        starts_at=datetime.now(UTC) - timedelta(days=1),
        status=AppointmentStatus.COMPLETED,
    )

    # Cannot review a non-completed visit
    not_done = await c1.post(
        f"/api/visits/{booked.id}/review",
        json={"rating": 5, "tags": ["Đúng giờ"], "comment": "Chưa khám"},
    )
    assert not_done.status_code == 409

    # Another patient cannot review someone else's visit
    idor = await c2.post(
        f"/api/visits/{completed.id}/review",
        json={"rating": 1, "tags": [], "comment": "Fake"},
    )
    assert idor.status_code == 404

    # Owner submits verified review
    created = await c1.post(
        f"/api/visits/{completed.id}/review",
        json={
            "rating": 5,
            "tags": ["Bác sĩ tận tâm", "Giải thích dễ hiểu"],
            "comment": "Rất hài lòng!",
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["rating"] == 5
    assert body["reviewer_name"] == "Trần T*** Lan"

    # Duplicate review blocked
    dup = await c1.post(
        f"/api/visits/{completed.id}/review",
        json={"rating": 4, "tags": [], "comment": "Again"},
    )
    assert dup.status_code == 409

    # Aggregated on doctor detail + visit list
    detail = (await c1.get(f"/api/doctors/{doctor.id}/detail")).json()
    assert detail["doctor"]["avg_rating"] == 5.0
    assert detail["doctor"]["review_count"] == 1
    assert "Bác sĩ tận tâm" in detail["doctor"]["top_tags"]
    assert detail["reviews"]["items"][0]["reviewer_name"] == "Trần T*** Lan"

    visits = (await c1.get("/api/visits")).json()["items"]
    completed_row = next(v for v in visits if v["id"] == str(completed.id))
    assert completed_row["review_rating"] == 5


async def test_family_members_crud_booking_conflict_isolation_and_idor(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Nội tổng quát")
    doc1 = await add_doctor(test_session_factory, specialty, full_name="BS An")
    doc2 = await add_doctor(test_session_factory, specialty, full_name="BS Bình")
    u1, _ = await add_patient(test_session_factory, full_name="Con gái")
    u2, _ = await add_patient(test_session_factory, full_name="Người lạ")
    c1 = await sign_in(make_client(), u1.email)
    c2 = await sign_in(make_client(), u2.email)

    # Create family profile (mother)
    m_res = await c1.post(
        "/api/family-members",
        json={
            "full_name": "Nguyễn Thị Mẹ",
            "date_of_birth": "1962-04-10",
            "gender": "female",
            "phone": "0911222333",
            "relationship": "parent",
            "allergies": "Penicillin",
        },
    )
    assert m_res.status_code == 201, m_res.text
    mother_id = m_res.json()["id"]

    # Update mother profile
    patch_res = await c1.patch(
        f"/api/family-members/{mother_id}",
        json={"chronic_conditions": "Tăng huyết áp"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["chronic_conditions"] == "Tăng huyết áp"

    # Another user cannot view, edit, delete, or book for u1's mother (IDOR)
    assert (await c2.get("/api/family-members")).json() == []
    assert (
        await c2.patch(f"/api/family-members/{mother_id}", json={"full_name": "Hack"})
    ).status_code == 404
    assert (await c2.delete(f"/api/family-members/{mother_id}")).status_code == 404
    assert (
        await c2.post(
            "/api/visits",
            json={
                "doctor_id": str(doc1.id),
                "starts_at": at(9, 0).isoformat(),
                "patient_id": mother_id,
            },
        )
    ).status_code == 404

    # u1 books self with doc1 at 09:00 AND mother with doc2 at 09:00 same specialty/day!
    self_book = await c1.post(
        "/api/visits",
        json={
            "doctor_id": str(doc1.id),
            "starts_at": at(9, 0).isoformat(),
            "reason": "Khám cho mình",
        },
    )
    assert self_book.status_code == 201, self_book.text

    mother_book = await c1.post(
        "/api/visits",
        json={
            "doctor_id": str(doc2.id),
            "starts_at": at(9, 0).isoformat(),
            "patient_id": mother_id,
            "reason": "Khám huyết áp cho mẹ",
        },
    )
    assert mother_book.status_code == 201, mother_book.text
    assert mother_book.json()["patient_name"] == "Nguyễn Thị Mẹ"
    assert mother_book.json()["patient_relationship"] == "parent"

    # Mother cannot be double-booked at overlapping time or same specialty same day
    dup_mother = await c1.post(
        "/api/visits",
        json={
            "doctor_id": str(doc1.id),
            "starts_at": at(10, 0).isoformat(),
            "patient_id": mother_id,
        },
    )
    assert dup_mother.status_code == 409

    # Deleting a family member who has visits detaches them safely without losing visits
    assert (await c1.delete(f"/api/family-members/{mother_id}")).status_code == 204
    assert (await c1.get("/api/family-members")).json() == []
    assert len((await c1.get("/api/visits")).json()["items"]) == 2


async def test_public_visit_lookup_matches_normalized_phone_and_hides_private_fields(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Tim mạch")
    doctor = await add_doctor(test_session_factory, specialty, full_name="Lê Minh Châu")
    u1, p1 = await add_patient(test_session_factory, full_name="Phạm Văn Khách")
    async with test_session_factory() as session:
        pat = await session.get(Patient, p1.id)
        assert pat is not None
        pat.phone = "0987654321"
        await session.commit()
    visit = await insert_visit(
        test_session_factory,
        doctor=doctor,
        patient=p1,
        user=u1,
        starts_at=at(10, 0),
        status=AppointmentStatus.BOOKED,
    )
    code = visit.booking_code
    assert code is not None

    guest = make_client()
    # Wrong phone rejected with 404
    wrong = await guest.post(
        "/api/public/visits/lookup",
        json={"booking_code": code, "phone": "0900000000"},
    )
    assert wrong.status_code == 404

    # +84 normalized format and lowercase code accepted
    found = await guest.post(
        "/api/public/visits/lookup",
        json={"booking_code": code.lower(), "phone": "+84 987 654 321"},
    )
    assert found.status_code == 200, found.text
    data = found.json()
    assert data["booking_code"] == code
    assert data["patient_name_masked"] == "Phạm V*** Khách"
    assert "reason" not in data
    assert "phone" not in data
    assert "allergies" not in data


async def test_waitlist_triggers_notification_when_booked_slot_is_cancelled(
    make_client, test_session_factory
) -> None:
    specialty = await add_specialty(test_session_factory, name="Da liễu")
    doctor = await add_doctor(test_session_factory, specialty, full_name="Đặng Ngọc Lan")
    u1, _ = await add_patient(test_session_factory, full_name="Người đặt trước")
    u2, _ = await add_patient(test_session_factory, full_name="Người chờ slot")
    c1 = await sign_in(make_client(), u1.email)
    c2 = await sign_in(make_client(), u2.email)

    slot = at(9, 30)
    day_str = slot.date().isoformat()

    booked = await c1.post(
        "/api/visits",
        json={"doctor_id": str(doctor.id), "starts_at": slot.isoformat(), "reason": "Khám da"},
    )
    assert booked.status_code == 201
    visit_id = booked.json()["id"]

    # u2 joins waitlist for morning of that day
    wl = await c2.post(
        "/api/waitlist",
        json={"doctor_id": str(doctor.id), "desired_date": day_str, "period": "morning"},
    )
    assert wl.status_code == 201, wl.text
    assert wl.json()["status"] == "active"

    # u1 cancels their morning visit -> u2 automatically receives in-app notification
    cancelled = await c1.delete(f"/api/visits/{visit_id}")
    assert cancelled.status_code == 204

    notifs = (await c2.get("/api/notifications")).json()
    assert any(n["kind"] == "waitlist_open" for n in notifs["items"])

    wl_list = (await c2.get("/api/waitlist")).json()
    assert wl_list[0]["status"] == "notified"
