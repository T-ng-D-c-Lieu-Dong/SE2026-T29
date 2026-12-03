"""HTTP responses for booking domain errors, shared by every booking route."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.domain import AccessDeniedError, AppointmentNotFound, InvalidSlot, SlotAlreadyBooked
from app.services import InjectedBookingFault

DOMAIN_ERROR_STATUS: dict[type[Exception], int] = {
    InvalidSlot: 422,
    AppointmentNotFound: 404,
    AccessDeniedError: 403,
    SlotAlreadyBooked: 409,
    InjectedBookingFault: 500,
}


async def domain_error_response(request: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, SlotAlreadyBooked):
        request.app.state.telemetry.record_booking_conflict()
    status_code = next(
        code for error, code in DOMAIN_ERROR_STATUS.items() if isinstance(exc, error)
    )
    return JSONResponse(status_code=status_code, content={"detail": str(exc)})


def install_error_handlers(application: FastAPI) -> None:
    for error in DOMAIN_ERROR_STATUS:
        application.add_exception_handler(error, domain_error_response)
