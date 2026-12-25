"""The public catalog: specialties, doctors and their free slots. No sign-in needed."""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.api.deps import PatientAccount, SessionDependency, clinic_service
from app.config import get_settings
from app.schemas.clinic import (
    AvailableDayRead,
    DoctorRead,
    SpecialtyBrief,
    SpecialtyRead,
    VisitSlotRead,
    WorkingHoursBlock,
)
from app.schemas.patient_experience import (
    DirectorySortLiteral,
    DoctorDetailRead,
    DoctorDirectoryItem,
    DoctorReviewCreate,
    DoctorReviewRead,
    DoctorReviewSummary,
)
from app.services import DoctorProfile
from app.services.patient_experience import DoctorDiscoveryService

router = APIRouter(prefix="/api", tags=["clinic"])


def doctor_read(profile: DoctorProfile) -> DoctorRead:
    doctor = profile.doctor
    return DoctorRead(
        id=doctor.id,
        full_name=doctor.full_name,
        title=doctor.title,
        room=doctor.room,
        room_id=doctor.room_id,
        slot_minutes=doctor.slot_minutes,
        consultation_fee=doctor.consultation_fee,
        experience_years=doctor.experience_years,
        bio=doctor.bio,
        languages=doctor.languages,
        accepts_insurance=doctor.accepts_insurance,
        avatar_url=doctor.avatar_url,
        is_active=doctor.is_active,
        has_account=doctor.user_id is not None,
        specialty=SpecialtyBrief(id=profile.specialty.id, name=profile.specialty.name),
        working_hours=[WorkingHoursBlock.from_hours(block) for block in profile.hours],
    )


@router.get("/specialties", response_model=list[SpecialtyRead])
async def list_specialties(session: SessionDependency) -> list[SpecialtyRead]:
    specialties = await clinic_service(session).specialties()
    return [SpecialtyRead.model_validate(specialty) for specialty in specialties]


@router.get("/doctors", response_model=list[DoctorRead])
async def list_doctors(
    session: SessionDependency,
    specialty_id: Annotated[UUID | None, Query()] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
) -> list[DoctorRead]:
    profiles = await clinic_service(session).doctors(specialty_id, search=q)
    return [doctor_read(profile) for profile in profiles]


@router.get("/doctors/directory", response_model=list[DoctorDirectoryItem])
async def list_doctors_directory(
    session: SessionDependency,
    specialty_id: Annotated[UUID | None, Query()] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
    accepts_insurance: Annotated[bool | None, Query()] = None,
    available_today: Annotated[bool, Query()] = False,
    sort: Annotated[DirectorySortLiteral, Query()] = "soonest",
    day: Annotated[date | None, Query(alias="date")] = None,
) -> list[DoctorDirectoryItem]:
    """Rich doctor listing with fees, ratings, and next clickable time slots in one call."""
    return await DoctorDiscoveryService(
        session, max_days_ahead=get_settings().max_days_ahead
    ).directory(
        specialty_id=specialty_id,
        q=q,
        accepts_insurance=accepts_insurance,
        available_today=available_today,
        sort=sort,
        day=day,
    )


@router.get("/doctors/{doctor_id}", response_model=DoctorRead)
async def get_doctor(doctor_id: UUID, session: SessionDependency) -> DoctorRead:
    return doctor_read(await clinic_service(session).doctor(doctor_id))


@router.get("/doctors/{doctor_id}/detail", response_model=DoctorDetailRead)
async def get_doctor_detail(
    doctor_id: UUID,
    session: SessionDependency,
    day: Annotated[date | None, Query(alias="date")] = None,
) -> DoctorDetailRead:
    return await DoctorDiscoveryService(
        session, max_days_ahead=get_settings().max_days_ahead
    ).doctor_detail(doctor_id, day=day)


@router.get("/doctors/{doctor_id}/reviews", response_model=DoctorReviewSummary)
async def get_doctor_reviews(
    doctor_id: UUID,
    session: SessionDependency,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> DoctorReviewSummary:
    await clinic_service(session).doctor(doctor_id)
    return await DoctorDiscoveryService(session).reviews_summary(doctor_id, limit=limit)


@router.post(
    "/visits/{visit_id}/review",
    response_model=DoctorReviewRead,
    status_code=201,
)
async def create_visit_review(
    visit_id: UUID,
    payload: DoctorReviewCreate,
    user: PatientAccount,
    session: SessionDependency,
) -> DoctorReviewRead:
    return await DoctorDiscoveryService(session).create_review(visit_id, user, payload)


@router.get("/doctors/{doctor_id}/available-days", response_model=list[AvailableDayRead])
async def list_doctor_available_days(
    doctor_id: UUID,
    session: SessionDependency,
    from_date: Annotated[date, Query(alias="from")],
    to_date: Annotated[date, Query(alias="to")],
) -> list[AvailableDayRead]:
    days = await clinic_service(session).available_days(doctor_id, from_date, to_date)
    return [AvailableDayRead(date=item.date, available_slots=item.available_slots) for item in days]


@router.get("/doctors/{doctor_id}/slots", response_model=list[VisitSlotRead])
async def list_doctor_slots(
    doctor_id: UUID,
    session: SessionDependency,
    day: Annotated[date, Query(alias="date")],
) -> list[VisitSlotRead]:
    slots = await clinic_service(session).available_slots(doctor_id, day)
    return [VisitSlotRead(starts_at=slot.starts_at, ends_at=slot.ends_at) for slot in slots]
