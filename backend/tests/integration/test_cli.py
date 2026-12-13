"""The administration commands against PostgreSQL."""

from __future__ import annotations

import pytest
from clinic_support import (
    PASSWORD,
    add_doctor,
    add_doctor_account,
    add_patient,
    add_specialty,
    at,
    insert_visit,
    sign_in,
    unique_email,
)
from sqlalchemy import select

from app import cli
from app.models import Appointment, AppointmentStatus, Doctor, User

pytestmark = pytest.mark.integration


@pytest.fixture
def cli_database(test_session_factory, monkeypatch):
    monkeypatch.setattr(cli, "SessionFactory", test_session_factory)


async def test_seed_demo_adds_the_specialties_once_and_no_doctors(
    cli_database, make_client, capsys
) -> None:
    assert await cli.seed_demo() == 0
    assert await cli.seed_demo() == 0

    output = capsys.readouterr().out
    assert output.count("added:") == 5
    assert output.count("skip:") == 5
    client = make_client()
    specialties = (await client.get("/api/specialties")).json()
    assert len(specialties) == 5
    # Doctors come only from the administrator, each with the account they sign in with.
    assert (await client.get("/api/doctors")).json() == []


async def test_create_staff_makes_an_administrator_with_the_password_from_the_environment(
    cli_database, make_client, monkeypatch, capsys
) -> None:
    email = unique_email("admin")
    monkeypatch.setenv(cli.PASSWORD_ENV, PASSWORD)

    created = await cli.create_admin(email, "Quản trị")
    again = await cli.create_admin(email, "Quản trị")

    assert (created, again) == (0, 1)
    assert "An account already uses this email" in capsys.readouterr().err
    admin = await sign_in(make_client(), email)
    assert (await admin.get("/api/auth/me")).json()["role"] == "admin"
    assert (await admin.get("/api/admin/staff")).status_code == 200


def test_create_staff_refuses_a_short_password(monkeypatch) -> None:
    monkeypatch.setenv(cli.PASSWORD_ENV, "short")

    with pytest.raises(SystemExit, match="at least 8 characters"):
        cli.main(["create-staff", "--email", "a@b.test", "--full-name", "A", "--role", "admin"])


@pytest.mark.parametrize("role", ["doctor", "receptionist"])
def test_create_staff_makes_only_administrators(role, monkeypatch, capsys) -> None:
    monkeypatch.setenv(cli.PASSWORD_ENV, PASSWORD)

    with pytest.raises(SystemExit) as refused:
        cli.main(["create-staff", "--email", "a@b.test", "--full-name", "A", "--role", role])

    assert refused.value.code == 2
    assert f"invalid choice: '{role}'" in capsys.readouterr().err


def test_create_staff_makes_an_administrator_without_a_role(monkeypatch) -> None:
    calls: list[tuple[str, str]] = []

    async def create_admin(email: str, full_name: str) -> int:
        calls.append((email, full_name))
        return 0

    monkeypatch.setattr(cli, "create_admin", create_admin)

    assert cli.main(["create-staff", "--email", "a@b.test", "--full-name", "A"]) == 0
    assert calls == [("a@b.test", "A")]


async def test_remove_demo_doctors_deletes_or_retires_them_and_leaves_the_rest(
    cli_database, make_client, test_session_factory, capsys
) -> None:
    factory = test_session_factory
    internal = await add_specialty(factory, code="noi-tong-quat", name="Nội tổng quát")
    heart = await add_specialty(factory, code="tim-mach", name="Tim mạch")

    async def demo_doctor(specialty, full_name: str, title: str, room: str) -> Doctor:
        return await add_doctor(factory, specialty, full_name=full_name, title=title, room=room)

    # Demo doctors: two who never had a visit, one of them with an account, and one who had.
    an = await demo_doctor(internal, "Nguyễn Văn An", "ThS.BS", "P.101")
    await demo_doctor(internal, "Trần Thị Bình", "BS.CKI", "P.102")
    dung = await demo_doctor(heart, "Phạm Quốc Dũng", "BS.CKII", "P.202")
    an_account = await add_doctor_account(factory, an)
    dung_account = await add_doctor_account(factory, dung)
    # The administrator's doctor: the same name, but another room, so not a demo doctor.
    real = await demo_doctor(heart, "Phạm Quốc Dũng", "BS.CKII", "P.205")
    real_account = await add_doctor_account(factory, real)
    user, patient = await add_patient(factory)
    past = await insert_visit(
        factory,
        doctor=dung,
        user=user,
        patient=patient,
        starts_at=at(8, days=-3),
        status=AppointmentStatus.COMPLETED,
    )
    upcoming = await insert_visit(
        factory, doctor=dung, user=user, patient=patient, starts_at=at(9, days=2)
    )
    signed_in_dung = await sign_in(make_client(), dung_account.email)

    async def snapshot() -> tuple[dict, dict, dict]:
        """Doctors by room, accounts by email and visits by id, as they are in the database."""
        async with factory() as session:
            doctors = {row.room: row for row in await session.scalars(select(Doctor))}
            accounts = {row.email: row for row in await session.scalars(select(User))}
            visits = {row.id: row for row in await session.scalars(select(Appointment))}
        return doctors, accounts, visits

    def summary(state: tuple[dict, dict, dict]) -> tuple[dict, dict, dict]:
        doctors, accounts, visits = state
        return (
            {room: doctor.is_active for room, doctor in doctors.items()},
            {email: account.is_active for email, account in accounts.items()},
            {visit_id: visit.status for visit_id, visit in visits.items()},
        )

    before = summary(await snapshot())

    assert await cli.remove_demo_doctors(apply=False) == 0
    dry_run = capsys.readouterr().out
    assert dry_run.count("delete:") == 2
    assert "stop bookings: BS.CKII Phạm Quốc Dũng (Tim mạch), who keeps 2 visits" in dry_run
    assert "1 booked visits cancelled" in dry_run
    assert f"account {an_account.email} deleted" in dry_run
    assert f"account {dung_account.email} disabled" in dry_run
    assert "dry run: nothing was changed" in dry_run
    assert summary(await snapshot()) == before

    assert await cli.remove_demo_doctors(apply=True) == 0
    assert "done: 3 demo doctors removed" in capsys.readouterr().out

    doctors, accounts, visits = await snapshot()
    # Deleted: the doctors who never had a visit, and the account of one of them.
    assert "P.101" not in doctors
    assert "P.102" not in doctors
    assert an_account.email not in accounts
    # Retired: the doctor with visits keeps them but takes no bookings and cannot sign in.
    assert doctors["P.202"].is_active is False
    assert visits[past.id].status == AppointmentStatus.COMPLETED.value
    assert visits[upcoming.id].status == AppointmentStatus.CANCELLED.value
    assert visits[upcoming.id].cancelled_by == "clinic"
    assert accounts[dung_account.email].is_active is False
    assert (await signed_in_dung.get("/api/auth/me")).status_code == 401
    login = await make_client().post(
        "/api/auth/login", json={"email": dung_account.email, "password": PASSWORD}
    )
    assert login.status_code == 401
    # Untouched: the administrator's doctor and their account, and the patient.
    assert doctors["P.205"].is_active is True
    assert accounts[real_account.email].is_active is True
    assert accounts[user.email].is_active is True

    assert await cli.remove_demo_doctors(apply=True) == 0
    again = capsys.readouterr().out
    assert "skip: BS.CKII Phạm Quốc Dũng already stopped taking bookings" in again
    assert "nothing to do" in again
