"""Reception and doctors on PostgreSQL: the day list, the days that have visits, check-in,
no-shows and finished visits."""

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
    local_day,
    now_plus,
    sign_in,
)
from sqlalchemy import update

from app.models import Appointment, AppointmentStatus, Doctor, UserRole

pytestmark = pytest.mark.integration


@pytest.fixture
async def clinic(test_session_factory):
    """Two doctors of one specialty, a patient, and staff accounts for each role."""
    specialty = await add_specialty(test_session_factory, name="Nội tổng quát")
    first = await add_doctor(test_session_factory, specialty, full_name="BS. An")
    second = await add_doctor(test_session_factory, specialty, full_name="BS. Bình")
    user, patient = await add_patient(test_session_factory, full_name="Lê Văn Tâm")
    return {
        "doctor": first,
        "colleague": second,
        "user": user,
        "patient": patient,
        "reception": await add_staff(test_session_factory, UserRole.RECEPTIONIST),
        "doctor_account": await add_doctor_account(test_session_factory, first),
        "colleague_account": await add_doctor_account(test_session_factory, second),
        "admin": await add_staff(test_session_factory, UserRole.ADMIN),
    }


async def visit_at(factory, clinic, starts_at, *, doctor=None, status=AppointmentStatus.BOOKED):
    return await insert_visit(
        factory,
        doctor=doctor or clinic["doctor"],
        user=clinic["user"],
        patient=clinic["patient"],
        starts_at=starts_at,
        status=status,
    )


async def test_reception_sees_the_day_of_every_doctor_without_reasons(
    make_client, test_session_factory, clinic
) -> None:
    late = await visit_at(test_session_factory, clinic, at(10))
    early = await visit_at(test_session_factory, clinic, at(8), doctor=clinic["colleague"])
    await visit_at(test_session_factory, clinic, at(9, days=2))
    # A booking made through the old API, without a doctor, is not a visit.
    legacy = await make_client().post(
        "/api/appointments",
        json={"customer_name": "Probe", "starts_at": at(9).isoformat()},
        headers={"X-User-Id": "probe"},
    )
    assert legacy.status_code == 201
    reception = await sign_in(make_client(), clinic["reception"].email)

    day = (await reception.get(f"/api/staff/appointments?date={local_day()}")).json()
    one_doctor = (
        await reception.get(
            f"/api/staff/appointments?date={local_day()}&doctor_id={clinic['doctor'].id}"
        )
    ).json()

    assert [item["id"] for item in day] == [str(early.id), str(late.id)]
    assert [item["id"] for item in one_doctor] == [str(late.id)]
    assert day[0]["patient"] == {
        "id": str(clinic["patient"].id),
        "full_name": "Lê Văn Tâm",
        "date_of_birth": "1990-05-17",
        "gender": "female",
        "phone": "0912345678",
        "allergies": None,
        "chronic_conditions": None,
    }
    assert {item["reason"] for item in day} == {None}


async def test_a_doctor_sees_only_their_own_visits_with_reasons_and_no_phone(
    make_client, test_session_factory, clinic
) -> None:
    own = await visit_at(test_session_factory, clinic, at(10))
    await visit_at(test_session_factory, clinic, at(11), doctor=clinic["colleague"])
    doctor = await sign_in(make_client(), clinic["doctor_account"].email)

    # Asking for a colleague's list still returns the doctor's own.
    day = (
        await doctor.get(
            f"/api/staff/appointments?date={local_day()}&doctor_id={clinic['colleague'].id}"
        )
    ).json()

    assert [item["id"] for item in day] == [str(own.id)]
    assert day[0]["reason"] == "Đau ngực khi gắng sức"
    assert day[0]["patient"]["phone"] is None


@pytest.mark.parametrize(
    ("minutes_from_now", "status_code", "code"),
    [
        (30, 200, None),
        (-20, 200, None),
        (150, 409, "check_in_closed"),
        (-40, 409, "check_in_closed"),
    ],
)
async def test_check_in_is_open_from_two_hours_before_to_thirty_minutes_after(
    make_client, test_session_factory, clinic, minutes_from_now, status_code, code
) -> None:
    visit = await visit_at(test_session_factory, clinic, now_plus(minutes_from_now))
    reception = await sign_in(make_client(), clinic["reception"].email)

    response = await reception.post(f"/api/staff/appointments/{visit.id}/check-in")

    assert response.status_code == status_code, response.text
    if code is None:
        assert response.json()["status"] == "checked_in"
        assert response.json()["checked_in_at"] is not None
    else:
        assert response.json()["code"] == code


async def test_a_no_show_is_marked_only_after_the_late_arrival_window(
    make_client, test_session_factory, clinic
) -> None:
    missed = await visit_at(test_session_factory, clinic, now_plus(-40))
    running_late = await visit_at(test_session_factory, clinic, now_plus(-10))
    reception = await sign_in(make_client(), clinic["reception"].email)

    marked = await reception.post(f"/api/staff/appointments/{missed.id}/no-show")
    too_early = await reception.post(f"/api/staff/appointments/{running_late.id}/no-show")
    twice = await reception.post(f"/api/staff/appointments/{missed.id}/no-show")

    assert marked.status_code == 200
    assert marked.json()["status"] == "no_show"
    assert too_early.status_code == 409
    assert too_early.json()["code"] == "no_show_too_early"
    assert twice.status_code == 409
    assert twice.json()["code"] == "invalid_status"


async def test_only_the_visits_doctor_completes_a_checked_in_visit(
    make_client, test_session_factory, clinic
) -> None:
    waiting = await visit_at(
        test_session_factory, clinic, now_plus(-5), status=AppointmentStatus.IN_PROGRESS
    )
    not_arrived = await visit_at(test_session_factory, clinic, at(15))
    doctor = await sign_in(make_client(), clinic["doctor_account"].email)
    colleague = await sign_in(make_client(), clinic["colleague_account"].email)

    by_colleague = await colleague.post(f"/api/staff/appointments/{waiting.id}/complete")
    before_check_in = await doctor.post(f"/api/staff/appointments/{not_arrived.id}/complete")
    completed = await doctor.post(f"/api/staff/appointments/{waiting.id}/complete")

    assert by_colleague.status_code == 403
    assert before_check_in.status_code == 409
    assert before_check_in.json()["code"] == "invalid_status"
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"
    assert completed.json()["completed_at"] is not None


async def test_an_administrator_can_complete_any_visit(
    make_client, test_session_factory, clinic
) -> None:
    waiting = await visit_at(
        test_session_factory, clinic, now_plus(-5), status=AppointmentStatus.IN_PROGRESS
    )
    admin = await sign_in(make_client(), clinic["admin"].email)

    response = await admin.post(f"/api/staff/appointments/{waiting.id}/complete")

    assert response.status_code == 200
    assert response.json()["status"] == "completed"


async def test_each_step_belongs_to_its_role(make_client, test_session_factory, clinic) -> None:
    visit = await visit_at(test_session_factory, clinic, now_plus(30))
    reception = await sign_in(make_client(), clinic["reception"].email)
    patient = await sign_in(make_client(), clinic["user"].email)

    assert (await reception.post(f"/api/staff/appointments/{visit.id}/complete")).status_code == 403
    assert (await patient.post(f"/api/staff/appointments/{visit.id}/check-in")).status_code == 403
    assert (await patient.post(f"/api/staff/appointments/{visit.id}/no-show")).status_code == 403


async def test_without_reception_the_doctor_runs_their_own_visits(
    make_client, test_session_factory, clinic
) -> None:
    """Reception is optional: the doctor checks patients in and marks no-shows."""
    arriving = await visit_at(test_session_factory, clinic, now_plus(15))
    missed = await visit_at(test_session_factory, clinic, now_plus(-45))
    doctor = await sign_in(make_client(), clinic["doctor_account"].email)

    checked_in = await doctor.post(f"/api/staff/appointments/{arriving.id}/check-in")
    started = await doctor.post(f"/api/staff/appointments/{arriving.id}/start")
    assert started.status_code == 200
    completed = await doctor.post(f"/api/staff/appointments/{arriving.id}/complete")
    no_show = await doctor.post(f"/api/staff/appointments/{missed.id}/no-show")

    assert checked_in.status_code == 200, checked_in.text
    assert checked_in.json()["status"] == "checked_in"
    # The doctor still gets the reason and still not the phone number.
    assert checked_in.json()["reason"] == "Đau ngực khi gắng sức"
    assert checked_in.json()["patient"]["phone"] is None
    assert completed.json()["status"] == "completed"
    assert no_show.status_code == 200
    assert no_show.json()["status"] == "no_show"


async def test_a_doctor_cannot_step_a_colleagues_visit(
    make_client, test_session_factory, clinic
) -> None:
    arriving = await visit_at(
        test_session_factory, clinic, now_plus(15), doctor=clinic["colleague"]
    )
    missed = await visit_at(test_session_factory, clinic, now_plus(-45), doctor=clinic["colleague"])
    doctor = await sign_in(make_client(), clinic["doctor_account"].email)

    check_in = await doctor.post(f"/api/staff/appointments/{arriving.id}/check-in")
    no_show = await doctor.post(f"/api/staff/appointments/{missed.id}/no-show")

    assert check_in.status_code == no_show.status_code == 403
    assert check_in.json()["detail"] == "This visit belongs to another doctor"
    # Nothing changed.
    reception = await sign_in(make_client(), clinic["reception"].email)
    day = (await reception.get(f"/api/staff/appointments?date={local_day(0)}")).json()
    statuses = {item["id"]: item["status"] for item in day}
    assert statuses.get(str(arriving.id), "booked") == "booked"


async def test_a_cancelled_or_old_style_booking_cannot_be_checked_in(
    make_client, test_session_factory, clinic
) -> None:
    cancelled = await visit_at(
        test_session_factory, clinic, now_plus(30), status=AppointmentStatus.CANCELLED
    )
    legacy = await make_client().post(
        "/api/appointments",
        json={"customer_name": "Probe", "starts_at": at(9).isoformat()},
        headers={"X-User-Id": "probe"},
    )
    reception = await sign_in(make_client(), clinic["reception"].email)

    on_cancelled = await reception.post(f"/api/staff/appointments/{cancelled.id}/check-in")
    on_legacy = await reception.post(f"/api/staff/appointments/{legacy.json()['id']}/check-in")

    assert on_cancelled.status_code == 409
    assert on_cancelled.json()["code"] == "invalid_status"
    assert on_legacy.status_code == 404


async def test_a_doctor_account_without_a_doctor_is_refused(
    make_client, test_session_factory, clinic
) -> None:
    # Unlink the account as if the doctor had been replaced.
    async with test_session_factory() as session:
        await session.execute(
            update(Doctor).where(Doctor.id == clinic["doctor"].id).values(user_id=None)
        )
        await session.commit()
    doctor = await sign_in(make_client(), clinic["doctor_account"].email)

    response = await doctor.get(f"/api/staff/appointments?date={local_day()}")

    assert response.status_code == 403


async def test_the_days_with_visits_count_each_day_list_from_today_in_clinic_time(
    make_client, test_session_factory, clinic
) -> None:
    factory = test_session_factory
    colleague = clinic["colleague"]
    await visit_at(factory, clinic, at(0, 30, days=0))
    await visit_at(factory, clinic, at(23, 30, days=-1), status=AppointmentStatus.COMPLETED)
    await visit_at(factory, clinic, at(9))
    await visit_at(factory, clinic, at(10), doctor=colleague)
    for when in (at(1, days=0), at(11)):
        await visit_at(factory, clinic, when, status=AppointmentStatus.CANCELLED)
    # 00:30 in Vietnam is 17:30 UTC the day before: it counts on the clinic's day.
    await visit_at(factory, clinic, at(0, 30, days=2))
    deleted = await visit_at(factory, clinic, at(9, days=3))
    async with factory() as session:
        await session.execute(
            update(Appointment).where(Appointment.id == deleted.id).values(is_deleted=True)
        )
        await session.commit()
    legacy = await make_client().post(
        "/api/appointments",
        json={"customer_name": "Probe", "starts_at": at(9, days=4).isoformat()},
        headers={"X-User-Id": "probe"},
    )
    assert legacy.status_code == 201
    doctor = await sign_in(make_client(), clinic["doctor_account"].email)
    reception = await sign_in(make_client(), clinic["reception"].email)

    def day(days: int, visits: int) -> dict[str, object]:
        return {"date": local_day(days).isoformat(), "visits": visits}

    own = await doctor.get(f"/api/staff/appointments/days?doctor_id={colleague.id}")
    every = await reception.get("/api/staff/appointments/days")
    one = await reception.get(f"/api/staff/appointments/days?doctor_id={colleague.id}")

    # A doctor gets only their own days, whatever doctor_id says.
    assert own.status_code == 200, own.text
    assert own.json() == [day(0, 1), day(1, 1), day(2, 1)]
    assert every.json() == [day(0, 1), day(1, 2), day(2, 1)]
    assert one.json() == [day(1, 1)]
    patient = await sign_in(make_client(), clinic["user"].email)
    assert (await patient.get("/api/staff/appointments/days")).status_code == 403
    assert (await make_client().get("/api/staff/appointments/days")).status_code == 401
