"""HTTP responses for booking domain errors and an unreachable database, shared by every route."""

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

from app.domain import (
    AccessDeniedError,
    AppointmentNotFound,
    BookingLimitReached,
    InvalidSlot,
    SlotAlreadyBooked,
)
from app.services import InjectedBookingFault

ERROR_LOGGER_NAME = "booking.errors"
DATABASE_UNAVAILABLE_DETAIL = "The booking database is temporarily unavailable"
DOMAIN_ERROR_STATUS: dict[type[Exception], int] = {
    InvalidSlot: 422,
    AppointmentNotFound: 404,
    AccessDeniedError: 403,
    SlotAlreadyBooked: 409,
    BookingLimitReached: 409,
    InjectedBookingFault: 500,
}
# Clients tell these 409s apart from a slot conflict by the code.
DOMAIN_ERROR_CODE: dict[type[Exception], str] = {
    BookingLimitReached: "booking_limit_reached",
}
# Losing PostgreSQL surfaces as an OSError (refused, DNS, timeout) before a connection exists,
# OperationalError or InterfaceError once one drops, or a pool timeout. Other database errors,
# such as IntegrityError, point at a bug and stay 500.
DATABASE_UNAVAILABLE_ERRORS: tuple[type[Exception], ...] = (
    OSError,
    OperationalError,
    InterfaceError,
    PoolTimeoutError,
)


async def domain_error_response(request: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, SlotAlreadyBooked):
        request.app.state.telemetry.record_booking_conflict()
    status_code = next(
        code for error, code in DOMAIN_ERROR_STATUS.items() if isinstance(exc, error)
    )
    content = {"detail": str(exc)}
    error_code = DOMAIN_ERROR_CODE.get(type(exc))
    if error_code is not None:
        content["code"] = error_code
    return JSONResponse(status_code=status_code, content=content)


def install_error_handlers(application: FastAPI, logger: logging.Logger | None = None) -> None:
    log = logger or logging.getLogger(ERROR_LOGGER_NAME)

    async def database_unavailable_response(request: Request, exc: Exception) -> JSONResponse:
        # Only the class: driver messages can carry host names and SQL.
        log.warning("booking.database_unavailable error=%s", type(exc).__name__)
        return JSONResponse(status_code=503, content={"detail": DATABASE_UNAVAILABLE_DETAIL})

    for error in DOMAIN_ERROR_STATUS:
        application.add_exception_handler(error, domain_error_response)
    for error in DATABASE_UNAVAILABLE_ERRORS:
        application.add_exception_handler(error, database_unavailable_response)
