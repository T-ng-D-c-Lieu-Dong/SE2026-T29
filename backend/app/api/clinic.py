"""The public catalog: specialties, doctors and their free slots. No sign-in needed."""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.api.deps import SessionDependency, clinic_service
from app.schemas.clinic import (
    AvailabilityDoctor,
    AvailabilityRoom,
    DoctorDayRead,
    DoctorRead,
    FreeDayRead,
    SpecialtyBrief,
    SpecialtyRead,
    VisitSlotRead,
    WorkingHoursBlock,
)
from app.services import DoctorDay, DoctorProfile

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
    session: SessionDependency, specialty_id: Annotated[UUID | None, Query()] = None
) -> list[DoctorRead]:
    profiles = await clinic_service(session).doctors(specialty_id)
    return [doctor_read(profile) for profile in profiles]


@router.get("/doctors/{doctor_id}", response_model=DoctorRead)
async def get_doctor(doctor_id: UUID, session: SessionDependency) -> DoctorRead:
    return doctor_read(await clinic_service(session).doctor(doctor_id))


@router.get("/doctors/{doctor_id}/slots", response_model=list[VisitSlotRead])
async def list_doctor_slots(
    doctor_id: UUID,
    session: SessionDependency,
    day: Annotated[date, Query(alias="date")],
) -> list[VisitSlotRead]:
    slots = await clinic_service(session).available_slots(doctor_id, day)
    return [VisitSlotRead(starts_at=slot.starts_at, ends_at=slot.ends_at) for slot in slots]


def doctor_day_read(entry: DoctorDay) -> DoctorDayRead:
    doctor, specialty, room = entry.profile.doctor, entry.profile.specialty, entry.room
    return DoctorDayRead(
        doctor=AvailabilityDoctor(
            id=doctor.id,
            full_name=doctor.full_name,
            title=doctor.title,
            specialty_id=specialty.id,
            specialty_name=specialty.name,
            slot_minutes=doctor.slot_minutes,
        ),
        # The code doctors carry is what patients see, even before a room row exists for it.
        room=(
            AvailabilityRoom(code=room.code, name=room.name, floor=room.floor)
            if room is not None
            else AvailabilityRoom(code=doctor.room)
            if doctor.room
            else None
        ),
        slots=[
            VisitSlotRead(starts_at=slot.starts_at, ends_at=slot.ends_at) for slot in entry.slots
        ],
    )


@router.get("/availability/days", response_model=list[FreeDayRead])
async def availability_days(
    session: SessionDependency,
    days: Annotated[int, Query(ge=1, le=31)] = 14,
    specialty_id: Annotated[UUID | None, Query()] = None,
) -> list[FreeDayRead]:
    """How many slots are free on each of the next days, from today in the clinic's time."""
    found = await clinic_service(session).availability_days(days, specialty_id)
    return [FreeDayRead(date=entry.day, free_slots=entry.free_slots) for entry in found]


@router.get("/availability", response_model=list[DoctorDayRead])
async def availability(
    session: SessionDependency,
    day: Annotated[date, Query(alias="date")],
    specialty_id: Annotated[UUID | None, Query()] = None,
) -> list[DoctorDayRead]:
    """The doctors who work on the day, by room, with their free slots."""
    found = await clinic_service(session).availability(day, specialty_id)
    return [doctor_day_read(entry) for entry in found]
