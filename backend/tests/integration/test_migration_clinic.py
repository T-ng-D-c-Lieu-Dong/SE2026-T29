"""Migrations 20261210_0004 to 20261216_0010 on a real PostgreSQL, run with Alembic like a
deploy does.

0004 must keep the release before it working (migration policy, E14): old rows land with the
default doctor, an insert without a doctor still works, and a double booking still violates
the index the old code maps to 409. 0005 adds the clinic's specialties once. 0006 marks removed
doctors with a column the release before it never writes, and 0007 keeps why the clinic
cancelled a visit the same way. 0008 turns the rooms doctors have as text into rooms and keeps
the text. 0009 adds the pharmacy's tables, whose stock never goes below zero, and 0010 the
prescriptions, one per visit. Each test runs in a fresh database of its own next to the test
database.
"""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import asyncpg
import pytest
from sqlalchemy.engine import make_url

pytestmark = pytest.mark.integration

BACKEND = Path(__file__).resolve().parents[2]
DEFAULT_DOCTOR_ID = "00000000-0000-4000-8000-000000000002"
VIETNAM = timezone(timedelta(hours=7))
NEW_YEAR = datetime(2030, 1, 1, 9, tzinfo=VIETNAM)
NEXT_DAY = datetime(2030, 1, 2, 9, tzinfo=VIETNAM)


HEAD = "20261216_0010"
CLINIC_SPECIALTIES = {
    "noi-tong-quat": "Nội tổng quát",
    "tim-mach": "Tim mạch",
    "nhi-khoa": "Nhi khoa",
    "da-lieu": "Da liễu",
    "tai-mui-hong": "Tai Mũi Họng",
}


@pytest.fixture
def migration_database() -> str:
    """A fresh database for one test: the URL Alembic gets, as the app would."""
    test_url = os.getenv("TEST_DATABASE_URL")
    if not test_url:
        pytest.skip("TEST_DATABASE_URL is required for PostgreSQL integration tests")
    url = make_url(test_url)
    name = f"{url.database.removesuffix('_test')}_migration_test"
    admin_dsn = url.set(drivername="postgresql", database="postgres").render_as_string(
        hide_password=False
    )

    async def recreate(drop_only: bool = False) -> None:
        connection = await asyncpg.connect(admin_dsn)
        try:
            await connection.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
            if not drop_only:
                await connection.execute(f'CREATE DATABASE "{name}"')
        finally:
            await connection.close()

    asyncio.run(recreate())
    yield url.set(database=name).render_as_string(hide_password=False)
    asyncio.run(recreate(drop_only=True))


def alembic(database_url: str, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env={**os.environ, "BOOKING_DATABASE_URL": database_url},
        capture_output=True,
        text=True,
        check=False,
    )


def sql(database_url: str, statement: str, *args: object) -> list[asyncpg.Record]:
    dsn = make_url(database_url).set(drivername="postgresql").render_as_string(hide_password=False)

    async def run() -> list[asyncpg.Record]:
        connection = await asyncpg.connect(dsn)
        try:
            return await connection.fetch(statement, *args)
        finally:
            await connection.close()

    return asyncio.run(run())


# What the release before doctors sends for a booking: no doctor, no visit fields.
OLD_INSERT = (
    "INSERT INTO appointments (id, customer_name, owner_id, owner_access_enabled, starts_at) "
    "VALUES (gen_random_uuid(), $1, 'probe', true, $2)"
)


def test_the_clinic_migration_keeps_the_previous_release_working(migration_database) -> None:
    upgraded = alembic(migration_database, "upgrade", "20261109_0003")
    assert upgraded.returncode == 0, upgraded.stderr
    sql(migration_database, OLD_INSERT, "Khách cũ", NEW_YEAR)
    sql(
        migration_database,
        "UPDATE appointments SET status = 'cancelled', cancelled_at = now()",
    )
    sql(migration_database, OLD_INSERT, "Khách cũ 2", NEW_YEAR)

    upgraded = alembic(migration_database, "upgrade", "head")
    assert upgraded.returncode == 0, upgraded.stderr

    rows = sql(migration_database, "SELECT DISTINCT doctor_id::text AS doctor FROM appointments")
    assert [row["doctor"] for row in rows] == [DEFAULT_DOCTOR_ID]
    doctor = sql(
        migration_database, "SELECT is_active FROM doctors WHERE id = $1::uuid", DEFAULT_DOCTOR_ID
    )
    assert doctor[0]["is_active"] is False

    # The previous release inserts without a doctor and gets the default one.
    inserted = sql(
        migration_database,
        f"{OLD_INSERT} RETURNING doctor_id::text",
        "Khách mới",
        NEXT_DAY,
    )
    assert inserted[0]["doctor_id"] == DEFAULT_DOCTOR_ID
    # Its double booking still fails on the index name it maps to 409.
    with pytest.raises(asyncpg.UniqueViolationError) as error:
        sql(migration_database, OLD_INSERT, "Trùng", NEXT_DAY)
    assert error.value.constraint_name == "uq_appointments_active_starts_at"

    # Another doctor may see a patient at the same time.
    sql(
        migration_database,
        "INSERT INTO doctors (id, specialty_id, full_name) "
        "SELECT gen_random_uuid(), id, 'BS. Mới' FROM specialties LIMIT 1",
    )
    sql(
        migration_database,
        "INSERT INTO appointments (id, customer_name, owner_id, starts_at, doctor_id) "
        "SELECT gen_random_uuid(), 'Bệnh nhân', 'user:x', '2030-01-02T09:00:00+07:00', id "
        "FROM doctors WHERE full_name = 'BS. Mới'",
    )

    refused = alembic(migration_database, "downgrade", "20261109_0003")
    assert refused.returncode != 0
    assert "export and remove them before downgrading" in refused.stderr
    assert sql(migration_database, "SELECT version_num FROM alembic_version")[0][0] == HEAD

    sql(migration_database, "DELETE FROM appointments WHERE owner_id = 'user:x'")
    downgraded = alembic(migration_database, "downgrade", "20261109_0003")
    assert downgraded.returncode == 0, downgraded.stderr
    assert sql(migration_database, "SELECT count(*) FROM appointments")[0][0] == 3
    index = sql(
        migration_database,
        "SELECT indexdef FROM pg_indexes WHERE indexname = 'uq_appointments_active_starts_at'",
    )
    assert "(starts_at)" in index[0]["indexdef"]

    # And up again, as a redeploy after the rollback would.
    assert alembic(migration_database, "upgrade", "head").returncode == 0


def test_the_specialties_migration_adds_the_clinic_specialties_once(migration_database) -> None:
    def specialties() -> dict[str, tuple[str, bool]]:
        rows = sql(migration_database, "SELECT code, name, is_active FROM specialties")
        return {row["code"]: (row["name"], row["is_active"]) for row in rows}

    assert alembic(migration_database, "upgrade", "20261210_0004").returncode == 0
    # As on a database where seed-demo added it and an administrator changed it since.
    sql(
        migration_database,
        "INSERT INTO specialties (id, code, name, is_active) "
        "VALUES (gen_random_uuid(), 'tim-mach', 'Tim mạch (cũ)', false)",
    )

    upgraded = alembic(migration_database, "upgrade", "head")
    assert upgraded.returncode == 0, upgraded.stderr

    expected = {
        "general": ("Lịch hẹn chung", False),
        **{code: (name, True) for code, name in CLINIC_SPECIALTIES.items()},
        "tim-mach": ("Tim mạch (cũ)", False),
    }
    assert specialties() == expected

    # Down and up again, as a rollback and a redeploy would: kept, and not added twice.
    downgraded = alembic(migration_database, "downgrade", "20261210_0004")
    assert downgraded.returncode == 0, downgraded.stderr
    assert specialties() == expected
    assert alembic(migration_database, "upgrade", "head").returncode == 0
    assert specialties() == expected
    assert sql(migration_database, "SELECT count(*) FROM specialties")[0][0] == len(expected)


def test_the_removed_doctor_mark_keeps_doctors_as_they_were(migration_database) -> None:
    assert alembic(migration_database, "upgrade", "20261213_0005").returncode == 0
    # A doctor as the release before it adds one: it knows nothing of removed_at.
    sql(
        migration_database,
        "INSERT INTO doctors (id, specialty_id, full_name) "
        "SELECT gen_random_uuid(), id, 'BS. Trước' FROM specialties WHERE code = 'da-lieu'",
    )

    upgraded = alembic(migration_database, "upgrade", "head")
    assert upgraded.returncode == 0, upgraded.stderr
    rows = sql(
        migration_database,
        "SELECT full_name, removed_at FROM doctors WHERE full_name = 'BS. Trước'",
    )
    assert [(row["full_name"], row["removed_at"]) for row in rows] == [("BS. Trước", None)]
    # The release before it still adds doctors on the new schema.
    sql(
        migration_database,
        "INSERT INTO doctors (id, specialty_id, full_name) "
        "SELECT gen_random_uuid(), id, 'BS. Sau' FROM specialties WHERE code = 'da-lieu'",
    )

    # Down and up again, as a rollback and a redeploy would.
    downgraded = alembic(migration_database, "downgrade", "20261213_0005")
    assert downgraded.returncode == 0, downgraded.stderr
    assert alembic(migration_database, "upgrade", "head").returncode == 0
    names = sql(migration_database, "SELECT full_name FROM doctors WHERE removed_at IS NULL")
    assert {"BS. Trước", "BS. Sau"} <= {row["full_name"] for row in names}


def test_the_cancel_reason_keeps_visits_as_they_were(migration_database) -> None:
    assert alembic(migration_database, "upgrade", "20261215_0006").returncode == 0
    sql(migration_database, OLD_INSERT, "Trước", NEW_YEAR)

    upgraded = alembic(migration_database, "upgrade", "head")
    assert upgraded.returncode == 0, upgraded.stderr
    rows = sql(migration_database, "SELECT customer_name, cancel_reason FROM appointments")
    assert [(row["customer_name"], row["cancel_reason"]) for row in rows] == [("Trước", None)]
    # The release before it still books and cancels without knowing the column.
    sql(migration_database, OLD_INSERT, "Sau", NEXT_DAY)
    sql(
        migration_database,
        "UPDATE appointments SET status = 'cancelled', cancelled_by = 'clinic' "
        "WHERE customer_name = 'Sau'",
    )

    downgraded = alembic(migration_database, "downgrade", "20261215_0006")
    assert downgraded.returncode == 0, downgraded.stderr
    assert alembic(migration_database, "upgrade", "head").returncode == 0
    names = sql(migration_database, "SELECT customer_name FROM appointments ORDER BY starts_at")
    assert [row["customer_name"] for row in names] == ["Trước", "Sau"]


def test_the_rooms_migration_turns_room_text_into_rooms_once(migration_database) -> None:
    assert alembic(migration_database, "upgrade", "20261216_0007").returncode == 0
    for name, room in (
        ("BS. Một", "P.101"),
        ("BS. Hai", " P.101 "),
        ("BS. Ba", "P.202"),
        ("BS. Bốn", None),
        ("BS. Năm", "  "),
    ):
        sql(
            migration_database,
            "INSERT INTO doctors (id, specialty_id, full_name, room) "
            "SELECT gen_random_uuid(), id, $1, $2 FROM specialties WHERE code = 'da-lieu'",
            name,
            room,
        )

    upgraded = alembic(migration_database, "upgrade", "head")
    assert upgraded.returncode == 0, upgraded.stderr
    rooms = sql(migration_database, "SELECT code, is_active FROM rooms ORDER BY code")
    assert [(row["code"], row["is_active"]) for row in rooms] == [
        ("P.101", True),
        ("P.202", True),
    ]
    doctors = sql(
        migration_database,
        "SELECT doctors.full_name, doctors.room, rooms.code FROM doctors "
        "LEFT JOIN rooms ON rooms.id = doctors.room_id WHERE doctors.full_name LIKE 'BS. %' "
        "ORDER BY doctors.full_name",
    )
    assert [(row["full_name"], row["room"], row["code"]) for row in doctors] == [
        ("BS. Ba", "P.202", "P.202"),
        ("BS. Bốn", None, None),
        ("BS. Hai", " P.101 ", "P.101"),
        ("BS. Một", "P.101", "P.101"),
        ("BS. Năm", "  ", None),
    ]
    # The release before it still adds doctors with room text only.
    sql(
        migration_database,
        "INSERT INTO doctors (id, specialty_id, full_name, room) "
        "SELECT gen_random_uuid(), id, 'BS. Sáu', 'P.303' FROM specialties WHERE code = 'da-lieu'",
    )

    downgraded = alembic(migration_database, "downgrade", "20261216_0007")
    assert downgraded.returncode == 0, downgraded.stderr
    assert alembic(migration_database, "upgrade", "head").returncode == 0
    codes = sql(migration_database, "SELECT code FROM rooms ORDER BY code")
    assert [row["code"] for row in codes] == ["P.101", "P.202", "P.303"]


def test_the_pharmacy_migration_keeps_stock_from_going_below_zero(migration_database) -> None:
    assert alembic(migration_database, "upgrade", "head").returncode == 0
    sql(
        migration_database,
        "INSERT INTO medicines (id, name, unit, price) "
        "VALUES (gen_random_uuid(), 'Paracetamol', 'viên', 1500)",
    )
    medicine = sql(migration_database, "SELECT stock, low_stock_at, is_active FROM medicines")
    assert dict(medicine[0]) == {"stock": 0, "low_stock_at": 0, "is_active": True}
    # Without a strength the same name counts once, as at one strength.
    with pytest.raises(asyncpg.UniqueViolationError):
        sql(
            migration_database,
            "INSERT INTO medicines (id, name, unit, price) "
            "VALUES (gen_random_uuid(), 'Paracetamol', 'viên', 2000)",
        )
    with pytest.raises(asyncpg.CheckViolationError):
        sql(migration_database, "UPDATE medicines SET stock = -1")

    downgraded = alembic(migration_database, "downgrade", "20261216_0008")
    assert downgraded.returncode == 0, downgraded.stderr
    tables = sql(
        migration_database,
        "SELECT count(*) FROM information_schema.tables "
        "WHERE table_name IN ('prescriptions', 'prescription_items')",
    )
    assert tables[0][0] == 0
    tables = sql(
        migration_database,
        "SELECT count(*) FROM information_schema.tables "
        "WHERE table_name IN ('medicines', 'stock_movements')",
    )
    assert tables[0][0] == 0
    assert alembic(migration_database, "upgrade", "head").returncode == 0
