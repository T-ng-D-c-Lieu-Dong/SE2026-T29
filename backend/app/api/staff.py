"""Reception and doctors: the day's visits, the days ahead that have visits, check-in,
no-shows and finished visits.

Reception is optional: a doctor checks in and marks no-shows on their own visits too.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.appointments import TelemetryDependency
from app.api.deps import (
    DoctorAccount,
    ReceptionOrAdmin,
    SessionDependency,
    StaffAccount,
    clinic_service,
    prescription_service,
)
from app.api.visits import visit_doctor
from app.domain import AccessDeniedError, AppointmentNotFound
from app.models import User, UserRole
from app.repositories import AccountRepository, AppointmentRepository, ClinicRepository, StaffVisit
from app.schemas.visits import (
    StaffPatient,
    StaffPatientSearchRead,
    StaffVisitRead,
    VisitDayRead,
    WalkInBookingCreate,
)

router = APIRouter(prefix="/api/staff", tags=["staff"])


async def _own_doctor_id(session: AsyncSession, user: User) -> UUID | None:
    """The doctor a doctor account signs in as; None for reception and administrators."""
    if user.role != UserRole.DOCTOR:
        return None
    doctor = await ClinicRepository(session).get_doctor_for_user(user.id)
    if doctor is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This doctor account is not linked to a doctor",
        )
    return doctor.id


def staff_visit_read(
    visit: StaffVisit, role: str, prescription_status: str | None = None
) -> StaffVisitRead:
    appointment = visit.appointment
    patient = None
    if visit.patient is not None:
        can_see_clinical = role in (UserRole.DOCTOR, UserRole.ADMIN)
        patient = StaffPatient(
            id=visit.patient.id,
            full_name=visit.patient.full_name,
            date_of_birth=visit.patient.date_of_birth,
            gender=visit.patient.gender,
            phone=visit.patient.phone if role != UserRole.DOCTOR else None,
            allergies=visit.patient.allergies if can_see_clinical else None,
            chronic_conditions=visit.patient.chronic_conditions if can_see_clinical else None,
        )
    return StaffVisitRead(
        id=appointment.id,
        booking_code=appointment.booking_code,
        starts_at=appointment.starts_at,
        ends_at=appointment.ends_at,
        status=appointment.status,
        reason=appointment.reason if role == UserRole.DOCTOR else None,
        doctor=visit_doctor(visit.doctor, visit.specialty),
        patient=patient,
        checked_in_at=appointment.checked_in_at,
        started_at=appointment.started_at,
        completed_at=appointment.completed_at,
        queue_number=appointment.queue_number,
        queue_date=appointment.queue_date,
        booking_source=appointment.booking_source,
        cancelled_at=appointment.cancelled_at,
        cancelled_by=appointment.cancelled_by,
        cancel_reason=appointment.cancel_reason,
        prescription_status=prescription_status,
    )


@router.get("/appointments", response_model=list[StaffVisitRead])
async def list_day_visits(
    user: StaffAccount,
    session: SessionDependency,
    day: Annotated[date, Query(alias="date")],
    doctor_id: Annotated[UUID | None, Query()] = None,
) -> list[StaffVisitRead]:
    """The day's visits in time order. A doctor always gets only their own."""
    own = await _own_doctor_id(session, user)
    visits = await clinic_service(session).day_visits(day, own or doctor_id)
    statuses = await prescription_service(session).statuses(
        [visit.appointment.id for visit in visits]
    )
    return [
        staff_visit_read(visit, user.role, statuses.get(visit.appointment.id)) for visit in visits
    ]


@router.get("/appointments/days", response_model=list[VisitDayRead])
async def list_visit_days(
    user: StaffAccount,
    session: SessionDependency,
    doctor_id: Annotated[UUID | None, Query()] = None,
) -> list[VisitDayRead]:
    """Days from today (clinic time) that have visits, with how many each has, oldest first.

    Cancelled visits do not count. A doctor always gets only their own days.
    """
    own = await _own_doctor_id(session, user)
    days = await clinic_service(session).visit_days(own or doctor_id)
    return [VisitDayRead(date=day, visits=count) for day, count in days]


@router.get("/appointments/{appointment_id}", response_model=StaffVisitRead)
async def get_staff_visit(
    appointment_id: UUID, user: StaffAccount, session: SessionDependency
) -> StaffVisitRead:
    """Detail of a single appointment for staff; a doctor only accesses their own."""
    own = await _own_doctor_id(session, user)
    visit = await AppointmentRepository(session).staff_visit(appointment_id)
    if visit is None or visit.appointment.is_deleted:
        raise AppointmentNotFound("Appointment was not found")
    if own is not None and visit.appointment.doctor_id != own:
        raise AccessDeniedError("This visit belongs to another doctor")
    statuses = await prescription_service(session).statuses([appointment_id])
    return staff_visit_read(visit, user.role, statuses.get(appointment_id))


@router.post("/appointments/{appointment_id}/check-in", response_model=StaffVisitRead)
async def check_in(
    appointment_id: UUID,
    user: StaffAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> StaffVisitRead:
    own = await _own_doctor_id(session, user)
    visit = await clinic_service(session, telemetry).check_in(appointment_id, own)
    return staff_visit_read(visit, user.role)


@router.post("/appointments/{appointment_id}/no-show", response_model=StaffVisitRead)
async def mark_no_show(
    appointment_id: UUID,
    user: StaffAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> StaffVisitRead:
    own = await _own_doctor_id(session, user)
    visit = await clinic_service(session, telemetry).mark_no_show(appointment_id, own)
    return staff_visit_read(visit, user.role)


@router.post("/appointments/{appointment_id}/start", response_model=StaffVisitRead)
async def start_visit(
    appointment_id: UUID,
    user: DoctorAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> StaffVisitRead:
    own = await _own_doctor_id(session, user)
    visit = await clinic_service(session, telemetry).start_visit(appointment_id, own)
    return staff_visit_read(visit, user.role)


@router.post("/appointments/{appointment_id}/complete", response_model=StaffVisitRead)
async def complete(
    appointment_id: UUID,
    user: DoctorAccount,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> StaffVisitRead:
    own = await _own_doctor_id(session, user)
    visit = await clinic_service(session, telemetry).complete(appointment_id, own)
    return staff_visit_read(visit, user.role)


@router.get("/patients/search", response_model=list[StaffPatientSearchRead])
async def search_patients_at_desk(
    _: ReceptionOrAdmin,
    session: SessionDependency,
    q: Annotated[str, Query(min_length=1, max_length=100)],
) -> list[StaffPatientSearchRead]:
    patients = await AccountRepository(session).search_patients(q, limit=10)
    return [
        StaffPatientSearchRead(
            id=patient.id,
            full_name=patient.full_name,
            phone=patient.phone,
            date_of_birth=patient.date_of_birth,
            gender=patient.gender,
            has_account=patient.user_id is not None,
        )
        for patient in patients
    ]


@router.post(
    "/appointments/walk-in",
    response_model=StaffVisitRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_walk_in_visit(
    payload: WalkInBookingCreate,
    user: ReceptionOrAdmin,
    session: SessionDependency,
    telemetry: TelemetryDependency,
) -> StaffVisitRead:
    visit = await clinic_service(session, telemetry).book_walk_in(
        accounts=AccountRepository(session),
        patient_id=payload.patient_id,
        new_patient=payload.new_patient.model_dump() if payload.new_patient is not None else None,
        allow_duplicate_phone=payload.allow_duplicate_phone,
        doctor_id=payload.doctor_id,
        starts_at=payload.starts_at,
        reason=payload.reason,
        auto_check_in=payload.auto_check_in,
    )
    return staff_visit_read(visit, user.role)
