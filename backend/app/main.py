import asyncio
import contextlib
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api import (
    admin,
    admin_patients,
    admin_pharmacy,
    admin_prescriptions,
    admin_rooms,
    appointments,
    auth,
    clinic,
    doctor,
    exports,
    health,
    live,
    medical_records,
    patient_experience,
    prescriptions,
    slots,
    staff,
    version,
    visits,
)
from app.api.cross_site import CrossSiteWriteGuard
from app.api.errors import ERROR_LOGGER_NAME, install_error_handlers
from app.config import get_settings
from app.db import SessionFactory, engine
from app.request_logging import (
    REQUEST_LOGGER_NAME,
    configure_request_logger,
    install_request_logging,
)
from app.services.clinic import mark_overdue_appointments_no_show
from app.services.notifications import NOTIFICATION_LOGGER_NAME, LoggingBookingNotifier
from app.telemetry import TelemetryConfig, configure_telemetry

_NOSHOW_LOGGER = logging.getLogger("booking.auto_noshow")


async def _auto_noshow_loop(interval_seconds: int, grace_minutes: int) -> None:
    while True:
        await asyncio.sleep(interval_seconds)
        try:
            async with SessionFactory() as session:
                updated = await mark_overdue_appointments_no_show(
                    session, grace_minutes=grace_minutes
                )
            if updated:
                _NOSHOW_LOGGER.info("auto_noshow_marked count=%d", updated)
        except asyncio.CancelledError:
            raise
        except Exception:
            _NOSHOW_LOGGER.exception("auto_noshow_failed")


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    noshow_task: asyncio.Task[None] | None = None
    if (
        settings.auto_noshow_enabled
        and not os.environ.get("PYTEST_CURRENT_TEST")
        and "TEST_DATABASE_URL" not in os.environ
    ):
        noshow_task = asyncio.create_task(
            _auto_noshow_loop(
                settings.auto_noshow_interval_seconds,
                settings.auto_noshow_grace_minutes,
            )
        )
    try:
        yield
    finally:
        if noshow_task is not None:
            noshow_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await noshow_task
        application.state.telemetry.shutdown()


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title="Production Readiness Booking API",
        version="0.1.0",
        lifespan=lifespan,
    )

    @application.exception_handler(RequestValidationError)
    async def request_validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        # Keep field locations and useful messages, without echoing rejected customer data
        # (input) or validator exception objects (ctx) into potentially huge responses.
        errors = [
            {"type": error["type"], "loc": error["loc"], "msg": error["msg"]}
            for error in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": errors})

    request_logger = configure_request_logger(
        logger_name=f"{REQUEST_LOGGER_NAME}.{id(application):x}"
    )
    telemetry = configure_telemetry(
        TelemetryConfig(
            enabled=settings.telemetry_enabled,
            service_name=settings.service_name,
            release=settings.release,
            deployment_environment=settings.deployment_environment,
            commit_sha=settings.commit_sha,
            otlp_endpoint=settings.otlp_endpoint,
            otlp_insecure=settings.otlp_insecure,
            exporter_timeout_millis=settings.telemetry_exporter_timeout_millis,
            max_queue_size=settings.telemetry_max_queue_size,
            max_export_batch_size=settings.telemetry_max_export_batch_size,
            schedule_delay_millis=settings.telemetry_schedule_delay_millis,
            metric_export_interval_millis=settings.telemetry_metric_export_interval_millis,
            export_logs=settings.telemetry_export_logs,
        ),
        application=application,
        engine=engine.sync_engine,
        log_handler_logger=request_logger,
    )
    application.state.telemetry = telemetry
    # Same JSON-on-stdout format as request logs; without a handler INFO lines are dropped (F1).
    notification_logger = configure_request_logger(logger_name=NOTIFICATION_LOGGER_NAME)
    application.state.booking_notifier = LoggingBookingNotifier(notification_logger)
    # Added before request logging, which then wraps it and logs the 403s it sends too.
    application.add_middleware(CrossSiteWriteGuard)
    install_request_logging(
        application,
        release=settings.release,
        commit_sha=settings.commit_sha,
        logger=request_logger,
    )
    install_error_handlers(
        application, logger=configure_request_logger(logger_name=ERROR_LOGGER_NAME)
    )
    application.include_router(health.router)
    application.include_router(version.router)
    application.include_router(slots.router)
    application.include_router(appointments.router)
    application.include_router(exports.router)
    application.include_router(auth.router)
    application.include_router(clinic.router)
    application.include_router(visits.router)
    application.include_router(staff.router)
    application.include_router(admin.router)
    application.include_router(admin_patients.router)
    application.include_router(admin_rooms.router)
    application.include_router(admin_pharmacy.router)
    application.include_router(admin_prescriptions.router)
    application.include_router(prescriptions.router)
    application.include_router(medical_records.router)
    application.include_router(live.router)
    application.include_router(doctor.router)
    application.include_router(patient_experience.router)
    return application


app = create_app()
