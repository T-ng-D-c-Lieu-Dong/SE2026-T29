"""Booking domain errors get one HTTP status each, whichever route raises them."""

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api.errors import install_error_handlers
from app.domain import AccessDeniedError, AppointmentNotFound, InvalidSlot, SlotAlreadyBooked
from app.services import InjectedBookingFault


class CountingTelemetry:
    def __init__(self) -> None:
        self.conflicts = 0

    def record_booking_conflict(self) -> None:
        self.conflicts += 1


async def get_raising(error: Exception) -> tuple[FastAPI, int, dict[str, object]]:
    application = FastAPI()
    application.state.telemetry = CountingTelemetry()
    install_error_handlers(application)

    @application.get("/raise")
    async def raise_error() -> None:
        raise error

    transport = ASGITransport(app=application, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/raise")
    return application, response.status_code, response.json()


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
    _, status_code, body = await get_raising(error)

    assert status_code == expected_status
    assert body == {"detail": str(error)}


async def test_every_slot_conflict_is_counted_once() -> None:
    application, status_code, _ = await get_raising(SlotAlreadyBooked("slot taken"))

    assert status_code == 409
    # Create and restore both end here, so restore conflicts are counted as well.
    assert application.state.telemetry.conflicts == 1


async def test_other_domain_errors_are_not_counted_as_conflicts() -> None:
    application, _, _ = await get_raising(InvalidSlot("starts_at must be in the future"))

    assert application.state.telemetry.conflicts == 0
