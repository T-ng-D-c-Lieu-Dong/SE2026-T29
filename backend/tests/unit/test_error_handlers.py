"""Booking domain errors get one HTTP status each, whichever route raises them."""

import logging
import socket
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy.exc import IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.errors import install_error_handlers
from app.db import get_session
from app.domain import (
    AccessDeniedError,
    AppointmentNotFound,
    BookingLimitReached,
    InvalidSlot,
    SlotAlreadyBooked,
)
from app.main import create_app
from app.services import InjectedBookingFault

UNAVAILABLE = {"detail": "The booking database is temporarily unavailable"}


class CountingTelemetry:
    def __init__(self) -> None:
        self.conflicts = 0

    def record_booking_conflict(self) -> None:
        self.conflicts += 1


async def get_raising(
    error: Exception, logger: logging.Logger | None = None
) -> tuple[FastAPI, Response]:
    application = FastAPI()
    application.state.telemetry = CountingTelemetry()
    install_error_handlers(application, logger=logger)

    @application.get("/raise")
    async def raise_error() -> None:
        raise error

    transport = ASGITransport(app=application, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/raise")
    return application, response


@pytest.mark.parametrize(
    ("error", "expected_status"),
    [
        (InvalidSlot("starts_at must be in the future"), 422),
        (AppointmentNotFound("Appointment was not found"), 404),
        (AccessDeniedError("You do not have permission to cancel this appointment"), 403),
        (SlotAlreadyBooked("This slot already has an active booking"), 409),
        (InjectedBookingFault("Injected booking failure"), 500),
    ],
)
async def test_domain_error_keeps_its_status_and_message(
    error: Exception, expected_status: int
) -> None:
    _, response = await get_raising(error)

    assert response.status_code == expected_status
    assert response.json() == {"detail": str(error)}


async def test_every_slot_conflict_is_counted_once() -> None:
    application, response = await get_raising(SlotAlreadyBooked("slot taken"))

    assert response.status_code == 409
    # Create and restore both end here, so restore conflicts are counted as well.
    assert application.state.telemetry.conflicts == 1


async def test_other_domain_errors_are_not_counted_as_conflicts() -> None:
    application, _ = await get_raising(InvalidSlot("starts_at must be in the future"))

    assert application.state.telemetry.conflicts == 0


async def test_booking_limit_is_a_409_with_its_own_code_and_not_a_slot_conflict() -> None:
    error = BookingLimitReached("One identity may hold at most 5 upcoming bookings")

    application, response = await get_raising(error)

    assert response.status_code == 409
    assert response.json() == {"detail": str(error), "code": "booking_limit_reached"}
    assert application.state.telemetry.conflicts == 0


@pytest.mark.parametrize(
    "error",
    [
        ConnectionRefusedError(111, "Connect call failed ('10.0.0.5', 5432)"),
        socket.gaierror(-3, "Temporary failure in name resolution"),
        TimeoutError(),
        OperationalError("SELECT 1", {}, Exception("server closed the connection unexpectedly")),
        InterfaceError("SELECT 1", {}, Exception("connection is closed")),
        PoolTimeoutError("QueuePool limit of size 5 overflow 10 reached"),
    ],
    ids=["refused", "dns", "timeout", "operational", "interface", "pool-timeout"],
)
async def test_unreachable_database_is_503_without_driver_details(error: Exception) -> None:
    _, response = await get_raising(error)

    assert response.status_code == 503
    assert response.json() == UNAVAILABLE


class ListHandler(logging.Handler):
    def __init__(self) -> None:
        super().__init__()
        self.records: list[logging.LogRecord] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)


async def test_outage_is_logged_by_error_class_only() -> None:
    logger = logging.getLogger("tests.booking.errors")
    handler = ListHandler()
    logger.addHandler(handler)
    try:
        await get_raising(
            ConnectionRefusedError(111, "Connect call failed ('10.0.0.5', 5432)"), logger
        )
    finally:
        logger.removeHandler(handler)

    assert [record.getMessage() for record in handler.records] == [
        "booking.database_unavailable error=ConnectionRefusedError"
    ]


async def test_integrity_errors_stay_500_because_they_are_bugs() -> None:
    error = IntegrityError("INSERT", {}, Exception('violates check constraint "ck_status"'))

    _, response = await get_raising(error)

    assert response.status_code == 500


async def test_booking_routes_answer_503_when_postgres_refuses_connections() -> None:
    dead_engine = create_async_engine("postgresql+asyncpg://booking:booking@127.0.0.1:1/down")
    dead_sessions = async_sessionmaker(dead_engine, expire_on_commit=False)
    application = create_app()

    async def dead_session():
        async with dead_sessions() as session:
            yield session

    application.dependency_overrides[get_session] = dead_session
    starts_at = (datetime.now(UTC) + timedelta(days=2)).replace(minute=0, second=0, microsecond=0)
    headers = {"X-User-Id": "outage-user"}
    try:
        transport = ASGITransport(app=application, raise_app_exceptions=False)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            responses = [
                await client.get("/api/appointments", headers=headers),
                await client.post(
                    "/api/appointments",
                    json={"customer_name": "Outage", "starts_at": starts_at.isoformat()},
                    headers=headers,
                ),
                await client.get("/api/slots", params={"date": starts_at.date().isoformat()}),
            ]
    finally:
        await dead_engine.dispose()

    assert [response.status_code for response in responses] == [503, 503, 503]
    assert all(response.json() == UNAVAILABLE for response in responses)
