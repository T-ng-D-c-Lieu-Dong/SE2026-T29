from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import CatalogConflict
from app.models import (
    DEFAULT_DOCTOR_ID,
    DEFAULT_SPECIALTY_ID,
    Doctor,
    DoctorSchedule,
    DoctorTimeOff,
    Specialty,
)

SPECIALTY_CODE_CONSTRAINT = "uq_specialties_code"
DOCTOR_USER_CONSTRAINT = "uq_doctors_user_id"


class ClinicRepository:
    """Specialties, doctors, their working hours and time off.

    The default specialty and doctor that hold bookings from before doctors existed are never
    listed here.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_specialties(self, include_inactive: bool = False) -> list[Specialty]:
        query = select(Specialty).where(Specialty.id != DEFAULT_SPECIALTY_ID)
        if not include_inactive:
            query = query.where(Specialty.is_active.is_(True))
        return list(await self.session.scalars(query.order_by(Specialty.name)))

    async def get_specialty(self, specialty_id: UUID) -> Specialty | None:
        if specialty_id == DEFAULT_SPECIALTY_ID:
            return None
        return await self.session.get(Specialty, specialty_id)

    async def add_specialty(self, specialty: Specialty) -> Specialty:
        self.session.add(specialty)
        await self._flush()
        return specialty

    async def list_doctors(
        self, specialty_id: UUID | None = None, include_inactive: bool = False
    ) -> list[tuple[Doctor, Specialty]]:
        query = (
            select(Doctor, Specialty)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .where(Doctor.id != DEFAULT_DOCTOR_ID, Doctor.removed_at.is_(None))
        )
        if specialty_id is not None:
            query = query.where(Doctor.specialty_id == specialty_id)
        if not include_inactive:
            query = query.where(Doctor.is_active.is_(True), Specialty.is_active.is_(True))
        rows = await self.session.execute(query.order_by(Specialty.name, Doctor.full_name))
        return [(row[0], row[1]) for row in rows]

    async def get_doctor(
        self, doctor_id: UUID, for_update: bool = False
    ) -> tuple[Doctor, Specialty] | None:
        if doctor_id == DEFAULT_DOCTOR_ID:
            return None
        query = (
            select(Doctor, Specialty)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .where(Doctor.id == doctor_id, Doctor.removed_at.is_(None))
        )
        if for_update:
            query = query.with_for_update(of=Doctor)
        row = (await self.session.execute(query)).first()
        return (row[0], row[1]) if row is not None else None

    async def doctors_by_id(self, doctor_ids: set[UUID]) -> dict[UUID, tuple[Doctor, Specialty]]:
        """Doctors with their specialty, active, inactive or removed, e.g. for a patient's
        past visits."""
        if not doctor_ids:
            return {}
        rows = await self.session.execute(
            select(Doctor, Specialty)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .where(Doctor.id.in_(doctor_ids))
        )
        return {row[0].id: (row[0], row[1]) for row in rows}

    async def get_doctor_for_user(self, user_id: UUID) -> Doctor | None:
        return await self.session.scalar(select(Doctor).where(Doctor.user_id == user_id))

    async def add_doctor(self, doctor: Doctor) -> Doctor:
        self.session.add(doctor)
        await self._flush()
        return doctor

    async def delete_doctor(self, doctor: Doctor) -> None:
        """Delete a doctor who never had a visit; hours and time off go with it (CASCADE)."""
        await self.session.delete(doctor)
        await self._flush()

    async def working_hours(self, doctor_ids: list[UUID]) -> dict[UUID, list[DoctorSchedule]]:
        hours: dict[UUID, list[DoctorSchedule]] = {doctor_id: [] for doctor_id in doctor_ids}
        if not doctor_ids:
            return hours
        rows = await self.session.scalars(
            select(DoctorSchedule)
            .where(DoctorSchedule.doctor_id.in_(doctor_ids))
            .order_by(DoctorSchedule.weekday, DoctorSchedule.start_minute)
        )
        for row in rows:
            hours[row.doctor_id].append(row)
        return hours

    async def replace_working_hours(self, doctor_id: UUID, hours: list[DoctorSchedule]) -> None:
        await self.session.execute(
            delete(DoctorSchedule).where(DoctorSchedule.doctor_id == doctor_id)
        )
        self.session.add_all(hours)
        await self._flush()

    async def time_off_between(
        self, doctor_id: UUID, start: datetime, end: datetime
    ) -> list[DoctorTimeOff]:
        """The doctor's time off that overlaps [start, end)."""
        rows = await self.session.scalars(
            select(DoctorTimeOff)
            .where(
                DoctorTimeOff.doctor_id == doctor_id,
                DoctorTimeOff.starts_at < end,
                DoctorTimeOff.ends_at > start,
            )
            .order_by(DoctorTimeOff.starts_at)
        )
        return list(rows)

    async def time_off_after(self, doctor_id: UUID, after: datetime) -> list[DoctorTimeOff]:
        rows = await self.session.scalars(
            select(DoctorTimeOff)
            .where(DoctorTimeOff.doctor_id == doctor_id, DoctorTimeOff.ends_at > after)
            .order_by(DoctorTimeOff.starts_at)
        )
        return list(rows)

    async def add_time_off(self, time_off: DoctorTimeOff) -> DoctorTimeOff:
        self.session.add(time_off)
        await self._flush()
        return time_off

    async def get_time_off(self, time_off_id: UUID) -> DoctorTimeOff | None:
        return await self.session.get(DoctorTimeOff, time_off_id)

    async def delete_time_off(self, time_off: DoctorTimeOff) -> None:
        await self.session.delete(time_off)
        await self._flush()

    async def flush(self) -> None:
        await self._flush()

    async def commit(self) -> None:
        await self.session.commit()

    async def refresh(self, instance: object) -> None:
        await self.session.refresh(instance)

    async def _flush(self) -> None:
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            if SPECIALTY_CODE_CONSTRAINT in str(exc.orig):
                raise CatalogConflict("Another specialty already uses this code") from exc
            if DOCTOR_USER_CONSTRAINT in str(exc.orig):
                raise CatalogConflict("This account is already linked to a doctor") from exc
            raise
