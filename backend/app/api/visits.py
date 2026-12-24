"""A signed-in patient's visits: book a doctor's slot, list, look up and cancel."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.appointments import NOTIFICATION_STATUS, NotifierDependency, TelemetryDependency
from app.api.deps import PatientAccount, SessionDependency, prescription_service
from app.config import get_settings
from app.domain import AccessDeniedError, AppointmentNotFound
from app.models import Appointment, AppointmentStatus, Doctor, Patient, Specialty, User
from app.ownership import account_owner_id
from app.repositories import AccountRepository, AppointmentRepository, ClinicRepository
from app.repositories.live import SlotHoldRepository
from app.schemas.visits import (
    VisitCreate,
    VisitCreated,
    VisitDoctor,
    VisitList,
    VisitRead,
    VisitStatus,
    VisitUpdate,
)
from app.services import BookingFaultInjector, BookingService
from app.services.booking import cancellable_until
from app.services.notifications import BookingNotifier
from app.services.patient_experience import DoctorDiscoveryService
from app.telemetry import TelemetryRuntime

router = APIRouter(prefix="/api/visits", tags=["visits"])


def visit_service(
    session: AsyncSession,
    telemetry: TelemetryRuntime | None = None,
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
        doctors=ClinicRepository(session),
        slot_holds=SlotHoldRepository(session),
        cancel_deadline=timedelta(minutes=settings.cancel_deadline_minutes),
        cancel_grace=timedelta(minutes=settings.cancel_grace_minutes),
    )


def visit_doctor(doctor: Doctor, specialty: Specialty) -> VisitDoctor:
    return VisitDoctor(
        id=doctor.id,
        full_name=doctor.full_name,
        title=doctor.title,
        room=doctor.room,
        specialty_id=specialty.id,
        specialty_name=specialty.name,
        consultation_fee=doctor.consultation_fee,
    )


def visit_read(
    appointment: Appointment,
    doctor: Doctor,
    specialty: Specialty,
    prescription_status: str | None = None,
    *,
    patient: Patient | None = None,
    review_rating: int | None = None,
    current_queue_number: int | None = None,
    ahead_in_queue: int | None = None,
    estimated_wait_minutes: int | None = None,
) -> VisitRead:
    settings = get_settings()
    deadline = cancellable_until(
        appointment.starts_at,
        appointment.created_at,
        timedelta(minutes=settings.cancel_deadline_minutes),
        timedelta(minutes=settings.cancel_grace_minutes),
    )
    now = datetime.now(UTC)
    cancellable = (
        appointment.status == AppointmentStatus.BOOKED.value
        and now <= deadline
        and now < appointment.starts_at
    )
    return VisitRead(
        id=appointment.id,
        booking_code=appointment.booking_code,
        starts_at=appointment.starts_at,
        ends_at=appointment.ends_at,
        status=appointment.status,
        reason=appointment.reason,
        doctor=visit_doctor(doctor, specialty),
        patient_id=appointment.patient_id,
        patient_name=patient.full_name if patient is not None else appointment.customer_name,
        patient_relationship=patient.relationship if patient is not None else None,
        created_at=appointment.created_at,
        checked_in_at=appointment.checked_in_at,
        started_at=appointment.started_at,
        completed_at=appointment.completed_at,
        queue_number=appointment.queue_number,
        queue_date=appointment.queue_date,
        booking_source=appointment.booking_source,
        cancelled_at=appointment.cancelled_at,
        cancelled_by=appointment.cancelled_by,
        cancel_reason=appointment.cancel_reason,
        cancellable_until=deadline if cancellable else None,
        prescription_status=prescription_status,
        current_queue_number=current_queue_number,
        ahead_in_queue=ahead_in_queue,
        estimated_wait_minutes=estimated_wait_minutes,
        review_rating=review_rating,
    )


async def _patient_record(session: AsyncSession, user: User) -> Patient:
    patient = await AccountRepository(session).get_patient_for_user(user.id)
    if patient is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="This account has no patient record"
        )
    return patient


async def _live_queue_for_checked_in(
    session: AsyncSession, appointment: Appointment, doctor: Doctor
) -> dict[str, int | None]:
    if appointment.status != AppointmentStatus.CHECKED_IN.value or appointment.queue_date is None:
        return {}
    in_prog = await session.scalar(
        select(Appointment.queue_number)
        .where(
            Appointment.doctor_id == appointment.doctor_id,
            Appointment.queue_date == appointment.queue_date,
            Appointment.status == AppointmentStatus.IN_PROGRESS.value,
            Appointment.is_deleted.is_(False),
        )
        .limit(1)
    )
    ahead = 0
    if appointment.queue_number is not None:
        ahead_count = await session.scalar(
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.doctor_id == appointment.doctor_id,
                Appointment.queue_date == appointment.queue_date,
                Appointment.status == AppointmentStatus.CHECKED_IN.value,
                Appointment.is_deleted.is_(False),
                Appointment.queue_number < appointment.queue_number,
            )
        )
        ahead = int(ahead_count or 0)
    est = ahead * doctor.slot_minutes + (doctor.slot_minutes // 2 if in_prog is not None else 0)
    return {
        "current_queue_number": in_prog,
        "ahead_in_queue": ahead,
        "estimated_wait_minutes": est,
    }


async def _read(session: AsyncSession, appointment: Appointment) -> VisitRead:
    doctors = await ClinicRepository(session).doctors_by_id({appointment.doctor_id})
    doc, spec = doctors[appointment.doctor_id]
    live = await _live_queue_for_checked_in(session, appointment, doc)
    patient = (
        await session.get(Patient, appointment.patient_id)
        if appointment.patient_id is not None
        else None
    )
    ratings = await DoctorDiscoveryService(session).review_ratings_for_appointments(
        [appointment.id]
    )
    return visit_read(
        appointment,
        doc,
        spec,
        patient=patient,
        review_rating=ratings.get(appointment.id),
        **live,
    )


@router.post("", response_model=VisitCreated, status_code=status.HTTP_201_CREATED)
async def book_visit(
    payload: VisitCreate,
    user: PatientAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
    notifier: NotifierDependency,
) -> VisitCreated:
    patient = await _patient_record(session, user)
    created = await visit_service(session, telemetry, notifier).book_visit(
        owner_id=account_owner_id(user.id),
        patient=patient,
        doctor_id=payload.doctor_id,
        starts_at=payload.starts_at,
        reason=payload.reason,
        holder_token=payload.holder_token,
        user_id=user.id,
    )
    visit = await _read(session, created.appointment)
    return VisitCreated(
        **visit.model_dump(), notification_status=NOTIFICATION_STATUS[created.notification]
    )


@router.get("", response_model=VisitList)
async def list_visits(
    user: PatientAccount,
    session: SessionDependency,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    visit_status: Annotated[VisitStatus | None, Query(alias="status")] = None,
    upcoming: Annotated[bool | None, Query()] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
) -> VisitList:
    """The patient's visits, latest start first, so upcoming ones lead."""
    statuses: list[str] | None = None
    if visit_status is not None:
        statuses = [visit_status]
    elif upcoming is True:
        statuses = [AppointmentStatus.BOOKED.value, AppointmentStatus.CHECKED_IN.value]
    elif upcoming is False:
        statuses = [
            AppointmentStatus.COMPLETED.value,
            AppointmentStatus.CANCELLED.value,
            AppointmentStatus.NO_SHOW.value,
        ]
    appointments, total = await AppointmentRepository(session).list(
        limit,
        offset,
        owner_id=account_owner_id(user.id),
        newest_first=True,
        statuses=statuses,
        search=q,
    )
    doctors = await ClinicRepository(session).doctors_by_id(
        {appointment.doctor_id for appointment in appointments}
    )
    statuses_map = await prescription_service(session).statuses(
        [appointment.id for appointment in appointments]
    )
    patient_ids = {
        appointment.patient_id for appointment in appointments if appointment.patient_id is not None
    }
    patients_map: dict[UUID, Patient] = {}
    if patient_ids:
        patient_rows = await session.scalars(select(Patient).where(Patient.id.in_(patient_ids)))
        patients_map = {p.id: p for p in patient_rows}
    ratings_map = await DoctorDiscoveryService(session).review_ratings_for_appointments(
        [appointment.id for appointment in appointments]
    )
    items: list[VisitRead] = []
    for appointment in appointments:
        doc, spec = doctors[appointment.doctor_id]
        live = await _live_queue_for_checked_in(session, appointment, doc)
        items.append(
            visit_read(
                appointment,
                doc,
                spec,
                statuses_map.get(appointment.id),
                patient=patients_map.get(appointment.patient_id)
                if appointment.patient_id is not None
                else None,
                review_rating=ratings_map.get(appointment.id),
                **live,
            )
        )
    return VisitList(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{visit_id}", response_model=VisitRead)
async def get_visit(visit_id: UUID, user: PatientAccount, session: SessionDependency) -> VisitRead:
    appointment = await visit_service(session).get(visit_id, caller_id=account_owner_id(user.id))
    return await _read(session, appointment)


@router.patch("/{visit_id}", response_model=VisitRead)
async def update_visit(
    visit_id: UUID,
    payload: VisitUpdate,
    user: PatientAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> VisitRead:
    try:
        appointment = await visit_service(session, telemetry).update_visit(
            visit_id,
            caller_id=account_owner_id(user.id),
            doctor_id=payload.doctor_id,
            starts_at=payload.starts_at,
            reason=payload.reason,
            update_reason="reason" in payload.model_fields_set,
        )
    except AccessDeniedError as exc:
        raise AppointmentNotFound("Appointment was not found") from exc
    return await _read(session, appointment)


@router.delete("/{visit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_visit(
    visit_id: UUID,
    user: PatientAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
    reason: Annotated[str | None, Query(max_length=200)] = None,
) -> Response:
    try:
        await visit_service(session, telemetry).cancel(
            visit_id, caller_id=account_owner_id(user.id), reason=reason
        )
    except AccessDeniedError as exc:
        # As for reading: another patient's visit does not exist for this one.
        raise AppointmentNotFound("Appointment was not found") from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
