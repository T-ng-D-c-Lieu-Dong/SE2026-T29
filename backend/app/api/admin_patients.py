"""Administration: patients, found by name, phone or email, each with their visits, and
locking or unlocking a patient's account. Locking signs the patient out at once."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.api.deps import AdminAccount, SessionDependency, account_service
from app.api.staff import staff_visit_read
from app.domain import PatientNotFound
from app.models import UserRole
from app.repositories import AccountRepository, AppointmentRepository, PatientSummary
from app.schemas.patients import AdminPatientDetail, AdminPatientList, AdminPatientRead

router = APIRouter(prefix="/api/admin/patients", tags=["admin"])


def patient_read(summary: PatientSummary) -> AdminPatientRead:
    patient, user = summary.patient, summary.user
    return AdminPatientRead(
        id=patient.id,
        full_name=patient.full_name,
        date_of_birth=patient.date_of_birth,
        gender=patient.gender,
        phone=patient.phone,
        email=user.email,
        is_active=user.is_active,
        created_at=patient.created_at,
        visits=summary.visits,
        last_visit_at=summary.last_visit_at,
    )


async def _summary(session: SessionDependency, patient_id: UUID) -> PatientSummary:
    found, _ = await AccountRepository(session).patient_summaries(
        search=None, limit=1, offset=0, patient_id=patient_id
    )
    if not found:
        raise PatientNotFound("Patient was not found")
    return found[0]


@router.get("", response_model=AdminPatientList)
async def list_patients(
    _: AdminAccount,
    session: SessionDependency,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AdminPatientList:
    """Patients, newest account first. ``q`` matches the name, the phone or the email."""
    summaries, total = await AccountRepository(session).patient_summaries(
        search=(q or "").strip() or None, limit=limit, offset=offset
    )
    return AdminPatientList(
        items=[patient_read(summary) for summary in summaries],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{patient_id}", response_model=AdminPatientDetail)
async def get_patient(
    patient_id: UUID, _: AdminAccount, session: SessionDependency
) -> AdminPatientDetail:
    """The patient's profile and their visits, newest first. Why they came stays with the
    doctor, as on the clinic's day list."""
    summary = await _summary(session, patient_id)
    history = await AppointmentRepository(session).patient_visits(patient_id)
    return AdminPatientDetail(
        **patient_read(summary).model_dump(),
        history=[staff_visit_read(visit, UserRole.ADMIN) for visit in history],
    )


@router.post("/{patient_id}/lock", response_model=AdminPatientRead)
async def lock_patient(
    patient_id: UUID, _: AdminAccount, session: SessionDependency
) -> AdminPatientRead:
    """Lock the account: the patient is signed out and cannot sign in. Visits stay."""
    await account_service(session).set_patient_active(patient_id, False)
    return patient_read(await _summary(session, patient_id))


@router.post("/{patient_id}/unlock", response_model=AdminPatientRead)
async def unlock_patient(
    patient_id: UUID, _: AdminAccount, session: SessionDependency
) -> AdminPatientRead:
    await account_service(session).set_patient_active(patient_id, True)
    return patient_read(await _summary(session, patient_id))
