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
    CancellationClosed,
    CatalogConflict,
    CheckInClosed,
    DoctorNotFound,
    DoctorUnavailable,
    EmailAlreadyRegistered,
    InvalidCredentials,
    InvalidSchedule,
    InvalidSlot,
    InvalidTransition,
    MedicineConflict,
    MedicineNotFound,
    MedicineUnavailable,
    NoShowTooEarly,
    PatientNotFound,
    PatientTimeConflict,
    PrescriptionDispensed,
    PrescriptionNotAllowed,
    PrescriptionNotFound,
    RoomClosed,
    RoomConflict,
    RoomInUse,
    RoomNotFound,
    SlotAlreadyBooked,
    SpecialtyDailyLimitReached,
    SpecialtyNotFound,
    StockShort,
    TimeOffNotFound,
    WrongPassword,
)
from app.services import InjectedBookingFault

ERROR_LOGGER_NAME = "booking.errors"
DATABASE_UNAVAILABLE_DETAIL = "The booking database is temporarily unavailable"
DOMAIN_ERROR_STATUS: dict[type[Exception], int] = {
    InvalidSlot: 422,
    InvalidSchedule: 422,
    AppointmentNotFound: 404,
    DoctorNotFound: 404,
    SpecialtyNotFound: 404,
    TimeOffNotFound: 404,
    PatientNotFound: 404,
    RoomNotFound: 404,
    MedicineNotFound: 404,
    PrescriptionNotFound: 404,
    InvalidCredentials: 401,
    # Not 401: the session is fine, and the page would take a 401 as signed out.
    WrongPassword: 400,
    AccessDeniedError: 403,
    SlotAlreadyBooked: 409,
    BookingLimitReached: 409,
    InvalidTransition: 409,
    CancellationClosed: 409,
    CheckInClosed: 409,
    NoShowTooEarly: 409,
    DoctorUnavailable: 409,
    PatientTimeConflict: 409,
    SpecialtyDailyLimitReached: 409,
    CatalogConflict: 409,
    EmailAlreadyRegistered: 409,
    RoomConflict: 409,
    RoomInUse: 409,
    RoomClosed: 409,
    MedicineConflict: 409,
    MedicineUnavailable: 409,
    PrescriptionNotAllowed: 409,
    PrescriptionDispensed: 409,
    StockShort: 409,
    InjectedBookingFault: 500,
}
# Clients tell these 409s apart from a slot conflict, which has no code, by the code.
DOMAIN_ERROR_CODE: dict[type[Exception], str] = {
    BookingLimitReached: "booking_limit_reached",
    InvalidTransition: "invalid_status",
    CancellationClosed: "cancellation_closed",
    CheckInClosed: "check_in_closed",
    NoShowTooEarly: "no_show_too_early",
    DoctorUnavailable: "doctor_unavailable",
    PatientTimeConflict: "patient_time_conflict",
    SpecialtyDailyLimitReached: "specialty_daily_limit",
    CatalogConflict: "catalog_conflict",
    EmailAlreadyRegistered: "email_taken",
    RoomConflict: "room_taken",
    RoomInUse: "room_in_use",
    RoomClosed: "room_closed",
    MedicineConflict: "medicine_taken",
    MedicineUnavailable: "medicine_inactive",
    PrescriptionNotAllowed: "visit_not_completed",
    PrescriptionDispensed: "prescription_dispensed",
    StockShort: "stock_short",
    WrongPassword: "wrong_password",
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
    content: dict[str, object] = {"detail": str(exc)}
    error_code = DOMAIN_ERROR_CODE.get(type(exc))
    if error_code is not None:
        content["code"] = error_code
    if isinstance(exc, StockShort):
        # Which medicines, how many the prescription needs and how many are left.
        content["lacking"] = exc.lacking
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
