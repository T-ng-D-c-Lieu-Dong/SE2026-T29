import os
from collections.abc import AsyncIterator

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.db import Base, get_session
from app.main import create_app
from app.models import DEFAULT_DOCTOR_ID, DEFAULT_SPECIALTY_ID, Doctor, Specialty

TABLES = (
    "slot_waitlists, doctor_reviews, notifications, slot_holds, medical_records, "
    "stock_movements, prescription_items, prescriptions, medicines, appointments, "
    "user_sessions, patients, doctor_time_off, doctor_schedules, doctors, rooms, users, "
    "specialties"
)


async def reset_database(session: AsyncSession) -> None:
    await session.execute(text(f"TRUNCATE TABLE {TABLES}"))
    # Bookings without a doctor go to this one, as after migration 20261210_0004.
    session.add(
        Specialty(id=DEFAULT_SPECIALTY_ID, code="general", name="Lịch hẹn chung", is_active=False)
    )
    await session.flush()
    session.add(
        Doctor(
            id=DEFAULT_DOCTOR_ID,
            specialty_id=DEFAULT_SPECIALTY_ID,
            full_name="Lịch hẹn chung",
            is_active=False,
        )
    )
    await session.commit()


@pytest_asyncio.fixture(scope="session")
async def test_session_factory():
    database_url = os.getenv("TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("TEST_DATABASE_URL is required for PostgreSQL integration tests")

    database_name = make_url(database_url).database or ""
    if not database_name.endswith("_test"):
        pytest.fail("Refusing to run integration tests against a non-test database")

    engine = create_async_engine(database_url, pool_pre_ping=True)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    factory = async_sessionmaker(engine, expire_on_commit=False)
    yield factory

    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest_asyncio.fixture(autouse=True)
async def clean_database(test_session_factory) -> None:
    async with test_session_factory() as session:
        await reset_database(session)


@pytest_asyncio.fixture
async def client(test_session_factory) -> AsyncIterator[AsyncClient]:
    app = create_app()

    async def override_get_session() -> AsyncIterator[AsyncSession]:
        async with test_session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = override_get_session
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest_asyncio.fixture
async def make_client(test_session_factory):
    """Clients with their own cookie jar on one app, one per signed-in person.

    HTTPS, because the session cookie is Secure and a cookie jar keeps it off plain HTTP.
    """
    app = create_app()

    async def override_get_session() -> AsyncIterator[AsyncSession]:
        async with test_session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = override_get_session
    opened: list[AsyncClient] = []

    def new_client() -> AsyncClient:
        test_client = AsyncClient(transport=ASGITransport(app=app), base_url="https://test")
        opened.append(test_client)
        return test_client

    yield new_client
    for test_client in opened:
        await test_client.aclose()
    app.dependency_overrides.clear()
