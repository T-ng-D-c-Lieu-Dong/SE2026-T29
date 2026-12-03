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
from pathlib import Path

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

pytestmark = pytest.mark.integration

BACKEND_DIR = Path(__file__).resolve().parents[2]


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


async def test_migrations_match_models_and_reapply_after_full_downgrade(
    scratch_database_url: str,
) -> None:
    await alembic(scratch_database_url, "upgrade", "head")
    # Fails when the models and the migration files describe different schemas.
    await alembic(scratch_database_url, "check")
    await alembic(scratch_database_url, "downgrade", "base")
    await alembic(scratch_database_url, "upgrade", "head")
