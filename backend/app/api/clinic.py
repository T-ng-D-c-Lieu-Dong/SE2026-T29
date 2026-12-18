"""The public catalog: specialties, doctors and their free slots. No sign-in needed."""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.api.deps import SessionDependency, clinic_service
from app.schemas.clinic import (
    AvailableDayRead,
    DoctorRead,
    SpecialtyBrief,
    SpecialtyRead,
    VisitSlotRead,
    WorkingHoursBlock,
)
from app.services import DoctorProfile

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


@router.get("/doctors/{doctor_id}", response_model=DoctorRead)
async def get_doctor(doctor_id: UUID, session: SessionDependency) -> DoctorRead:
    return doctor_read(await clinic_service(session).doctor(doctor_id))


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
