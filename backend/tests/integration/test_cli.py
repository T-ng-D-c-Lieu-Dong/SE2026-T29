"""The administration commands against PostgreSQL."""

from __future__ import annotations

import pytest
from clinic_support import PASSWORD, sign_in, unique_email

from app import cli

pytestmark = pytest.mark.integration


@pytest.fixture
def cli_database(test_session_factory, monkeypatch):
    monkeypatch.setattr(cli, "SessionFactory", test_session_factory)


async def test_seed_demo_adds_the_catalog_once(cli_database, make_client, capsys) -> None:
    assert await cli.seed_demo() == 0
    assert await cli.seed_demo() == 0

    output = capsys.readouterr().out
    assert output.count("added:") == 5
    assert output.count("skip:") == 5
    client = make_client()
    specialties = (await client.get("/api/specialties")).json()
    doctors = (await client.get("/api/doctors")).json()
    assert len(specialties) == 5
    assert len(doctors) == 9
    # Monday to Friday mornings and afternoons, Saturday mornings.
    assert len(doctors[0]["working_hours"]) == 11


async def test_create_staff_reads_the_password_from_the_environment(
    cli_database, make_client, monkeypatch, capsys
) -> None:
    email = unique_email("admin")
    monkeypatch.setenv(cli.PASSWORD_ENV, PASSWORD)

    created = await cli.create_staff(email, "Quản trị", cli.UserRole.ADMIN, None)
    again = await cli.create_staff(email, "Quản trị", cli.UserRole.ADMIN, None)

    assert (created, again) == (0, 1)
    assert "An account already uses this email" in capsys.readouterr().err
    admin = await sign_in(make_client(), email)
    assert (await admin.get("/api/admin/staff")).status_code == 200


def test_create_staff_refuses_a_short_password(monkeypatch) -> None:
    monkeypatch.setenv(cli.PASSWORD_ENV, "short")

    with pytest.raises(SystemExit, match="at least 8 characters"):
        cli.main(["create-staff", "--email", "a@b.test", "--full-name", "A", "--role", "admin"])
