"""Real Alembic migrations on a scratch PostgreSQL database (TASK-001 migration review).

The shared integration database is built from the models, so it never runs the migration files.
These tests give the migrations a database of their own and walk them down and back up.
Production rollback never runs a downgrade (docs/releases/migration-policy.md), but a downgrade
used in development or manual recovery must still not corrupt bookings.
"""

import asyncio
import os
import sys
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

pytestmark = pytest.mark.integration

BACKEND_DIR = Path(__file__).resolve().parents[2]
# The last revision without soft delete, so downgrading to it runs 20261109_0002's downgrade.
BEFORE_SOFT_DELETE = "20261007_0001"
SLOT = datetime(2030, 1, 1, 3, 0, tzinfo=UTC)
CANCELLED_AT = datetime(2029, 11, 30, tzinfo=UTC)
DELETED_AT = datetime(2029, 12, 1, tzinfo=UTC)


@pytest_asyncio.fixture
async def scratch_database_url() -> AsyncIterator[str]:
    database_url = os.getenv("TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("TEST_DATABASE_URL is required for PostgreSQL integration tests")
    server = make_url(database_url)
    database_name = server.database or ""
    if not database_name.endswith("_test"):
        pytest.fail("Refusing to run integration tests against a non-test database")

    scratch = server.set(database=f"{database_name.removesuffix('_test')}_migrations_test")
    drop = text(f'DROP DATABASE IF EXISTS "{scratch.database}" WITH (FORCE)')
    admin = create_async_engine(server, isolation_level="AUTOCOMMIT")
    async with admin.connect() as connection:
        await connection.execute(drop)
        await connection.execute(text(f'CREATE DATABASE "{scratch.database}"'))
    try:
        yield scratch.render_as_string(hide_password=False)
    finally:
        async with admin.connect() as connection:
            await connection.execute(drop)
        await admin.dispose()


async def alembic(database_url: str, *arguments: str) -> None:
    # A separate process, as in CI: env.py caches settings and starts its own event loop.
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "alembic",
        "-c",
        "alembic.ini",
        *arguments,
        cwd=BACKEND_DIR,
        env={**os.environ, "BOOKING_DATABASE_URL": database_url},
    )
    assert await process.wait() == 0, f"alembic {' '.join(arguments)} failed"


def appointment(
    *,
    starts_at: datetime = SLOT,
    status: str = "booked",
    cancelled_at: datetime | None = None,
    deleted_at: datetime | None = None,
) -> dict[str, object]:
    return {
        "id": uuid4(),
        "starts_at": starts_at,
        "status": status,
        "cancelled_at": cancelled_at,
        "is_deleted": deleted_at is not None,
        "deleted_at": deleted_at,
    }


async def insert_appointments(database_url: str, *rows: dict[str, object]) -> None:
    engine = create_async_engine(database_url)
    async with engine.begin() as connection:
        await connection.execute(
            text(
                "INSERT INTO appointments (id, customer_name, owner_id, owner_access_enabled, "
                "starts_at, status, cancelled_at, is_deleted, deleted_at) VALUES (:id, "
                "'Migration', 'migration-owner', true, :starts_at, :status, :cancelled_at, "
                ":is_deleted, :deleted_at)"
            ),
            list(rows),
        )
    await engine.dispose()


async def statuses(database_url: str) -> dict[UUID, tuple[str, datetime | None]]:
    """Read only columns that exist both before and after soft delete."""
    engine = create_async_engine(database_url)
    async with engine.connect() as connection:
        result = await connection.execute(text("SELECT id, status, cancelled_at FROM appointments"))
        rows = {row.id: (row.status, row.cancelled_at) for row in result}
    await engine.dispose()
    return rows


async def test_migrations_match_models_and_reapply_after_full_downgrade(
    scratch_database_url: str,
) -> None:
    await alembic(scratch_database_url, "upgrade", "head")
    # Fails when the models and the migration files describe different schemas.
    await alembic(scratch_database_url, "check")
    await alembic(scratch_database_url, "downgrade", "base")
    await alembic(scratch_database_url, "upgrade", "head")


async def test_downgrade_frees_a_soft_deleted_slot_that_was_booked_again(
    scratch_database_url: str,
) -> None:
    await alembic(scratch_database_url, "upgrade", "head")
    deleted = appointment(deleted_at=DELETED_AT)
    rebooked = appointment()
    await insert_appointments(scratch_database_url, deleted, rebooked)

    await alembic(scratch_database_url, "downgrade", BEFORE_SOFT_DELETE)

    expected = {deleted["id"]: ("cancelled", DELETED_AT), rebooked["id"]: ("booked", None)}
    assert await statuses(scratch_database_url) == expected
    await alembic(scratch_database_url, "upgrade", "head")
    assert await statuses(scratch_database_url) == expected


async def test_downgrade_does_not_reactivate_soft_deleted_bookings(
    scratch_database_url: str,
) -> None:
    await alembic(scratch_database_url, "upgrade", "head")
    deleted = appointment(deleted_at=DELETED_AT)
    cancelled_then_deleted = appointment(
        starts_at=SLOT + timedelta(minutes=30),
        status="cancelled",
        cancelled_at=CANCELLED_AT,
        deleted_at=DELETED_AT,
    )
    await insert_appointments(scratch_database_url, deleted, cancelled_then_deleted)

    await alembic(scratch_database_url, "downgrade", BEFORE_SOFT_DELETE)

    assert await statuses(scratch_database_url) == {
        deleted["id"]: ("cancelled", DELETED_AT),
        cancelled_then_deleted["id"]: ("cancelled", CANCELLED_AT),
    }
