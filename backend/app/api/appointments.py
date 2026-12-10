from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_session
from app.ownership import is_account_owner, is_quarantined_owner
from app.repositories import AppointmentRepository
from app.schemas import (
    AppointmentCreate,
    AppointmentCreated,
    AppointmentList,
    AppointmentRead,
    NotificationStatus,
)
from app.services import BookingFaultInjector, BookingService
from app.services.notifications import BookingNotifier, NotificationOutcome
from app.telemetry import TelemetryRuntime

router = APIRouter(prefix="/api/appointments", tags=["appointments"])
SessionDependency = Annotated[AsyncSession, Depends(get_session)]

NOTIFICATION_STATUS: dict[NotificationOutcome, NotificationStatus] = {
    NotificationOutcome.DELIVERED: "sent",
    NotificationOutcome.FAILED: "failed",
    NotificationOutcome.TIMED_OUT: "timeout",
}


def get_telemetry_runtime(request: Request) -> TelemetryRuntime:
    return request.app.state.telemetry


TelemetryDependency = Annotated[TelemetryRuntime, Depends(get_telemetry_runtime)]


def require_authenticated_caller(
    caller_id: Annotated[str | None, Header(alias="X-User-Id")] = None,
) -> str:
    if not caller_id or not caller_id.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required: X-User-Id header is missing or empty",
        )
    identity = caller_id.strip()
    # A header must never act as an account: a patient's visits are reached with a session only.
    if len(identity) > 100 or is_quarantined_owner(identity) or is_account_owner(identity):
        raise HTTPException(status_code=401, detail="Identity is invalid or reserved")
    return identity


AuthenticatedCallerDependency = Annotated[str, Depends(require_authenticated_caller)]


def get_booking_notifier(request: Request) -> BookingNotifier:
    return request.app.state.booking_notifier


NotifierDependency = Annotated[BookingNotifier, Depends(get_booking_notifier)]


def booking_service(
    session: AsyncSession,
    telemetry: TelemetryRuntime,
    notifier: BookingNotifier | None = None,
) -> BookingService:
    settings = get_settings()
    return BookingService(
        AppointmentRepository(session),
        fault_injector=BookingFaultInjector.from_settings(settings),
        telemetry=telemetry,
        notifier=notifier,
        notification_timeout_seconds=settings.notification_timeout_seconds,
        max_days_ahead=settings.max_days_ahead,
        max_upcoming_per_owner=settings.max_upcoming_per_owner,
    )


@router.post("", response_model=AppointmentCreated, status_code=status.HTTP_201_CREATED)
async def create_appointment(
    payload: AppointmentCreate,
    session: SessionDependency,
    telemetry: TelemetryDependency,
    caller_id: AuthenticatedCallerDependency,
    notifier: NotifierDependency,
) -> AppointmentCreated:
    if payload.owner_id is not None and payload.owner_id != caller_id:
        raise HTTPException(status_code=422, detail="owner_id must match the asserted caller")
    created = await booking_service(session, telemetry, notifier).create_and_notify(
        customer_name=payload.customer_name,
        starts_at=payload.starts_at,
        owner_id=caller_id,
    )
    appointment = AppointmentRead.model_validate(created.appointment)
    return AppointmentCreated(
        **appointment.model_dump(),
        notification_status=NOTIFICATION_STATUS[created.notification],
    )


@router.get("", response_model=AppointmentList)
async def list_appointments(
    session: SessionDependency,
    caller_id: AuthenticatedCallerDependency,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AppointmentList:
    appointments, total = await BookingService(AppointmentRepository(session)).list(
        limit,
        offset,
        owner_id=caller_id,
    )
    return AppointmentList(
        items=[AppointmentRead.model_validate(item) for item in appointments],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/trash", response_model=AppointmentList)
async def list_trash(
    session: SessionDependency,
    telemetry: TelemetryDependency,
    caller_id: AuthenticatedCallerDependency,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AppointmentList:
    appointments, total = await booking_service(session, telemetry).list_trash(
        caller_id=caller_id,
        limit=limit,
        offset=offset,
    )
    return AppointmentList(
        items=[AppointmentRead.model_validate(item) for item in appointments],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{appointment_id}", response_model=AppointmentRead)
async def get_appointment(
    appointment_id: UUID,
    session: SessionDependency,
    telemetry: TelemetryDependency,
    caller_id: AuthenticatedCallerDependency,
) -> AppointmentRead:
    appointment = await booking_service(session, telemetry).get(
        appointment_id,
        caller_id=caller_id,
    )
    return AppointmentRead.model_validate(appointment)


@router.patch("/{appointment_id}/soft-delete", response_model=AppointmentRead)
async def soft_delete_appointment(
    appointment_id: UUID,
    session: SessionDependency,
    telemetry: TelemetryDependency,
    caller_id: AuthenticatedCallerDependency,
) -> AppointmentRead:
    appointment = await booking_service(session, telemetry).soft_delete(
        appointment_id,
        caller_id=caller_id,
    )
    return AppointmentRead.model_validate(appointment)


@router.patch("/{appointment_id}/restore", response_model=AppointmentRead)
async def restore_appointment(
    appointment_id: UUID,
    session: SessionDependency,
    telemetry: TelemetryDependency,
    caller_id: AuthenticatedCallerDependency,
) -> AppointmentRead:
    appointment = await booking_service(session, telemetry).restore(
        appointment_id,
        caller_id=caller_id,
    )
    return AppointmentRead.model_validate(appointment)


@router.delete("/{appointment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_appointment(
    appointment_id: UUID,
    session: SessionDependency,
    telemetry: TelemetryDependency,
    caller_id: AuthenticatedCallerDependency,
) -> Response:
    await booking_service(session, telemetry).cancel(appointment_id, caller_id=caller_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
