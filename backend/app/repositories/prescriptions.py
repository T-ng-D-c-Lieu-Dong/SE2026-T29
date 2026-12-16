"""Prescriptions, their lines, and what the administration page lists of them."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Appointment,
    Doctor,
    Medicine,
    Patient,
    Prescription,
    PrescriptionItem,
    PrescriptionStatus,
    Specialty,
    StockMovement,
)
from app.repositories.search import LIKE_ESCAPE, contains_pattern


@dataclass(frozen=True)
class PrescriptionSummary:
    """A prescription with its visit, patient and doctor, how many medicines it has and what
    they cost."""

    prescription: Prescription
    appointment: Appointment
    patient: Patient | None
    doctor: Doctor
    specialty: Specialty
    items: int
    total: int

    @property
    def patient_name(self) -> str:
        return self.patient.full_name if self.patient else self.appointment.customer_name


class PrescriptionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def visit(
        self, appointment_id: UUID, doctor_id: UUID | None, for_update: bool = False
    ) -> Appointment | None:
        """A visit that is not deleted, of that doctor when ``doctor_id`` is given."""
        query = select(Appointment).where(
            Appointment.id == appointment_id, Appointment.is_deleted.is_(False)
        )
        if doctor_id is not None:
            query = query.where(Appointment.doctor_id == doctor_id)
        if for_update:
            query = query.with_for_update()
        return await self.session.scalar(query)

    async def get(self, prescription_id: UUID, for_update: bool = False) -> Prescription | None:
        query = select(Prescription).where(Prescription.id == prescription_id)
        if for_update:
            query = query.with_for_update()
        return await self.session.scalar(query)

    async def for_visit(self, appointment_id: UUID) -> Prescription | None:
        return await self.session.scalar(
            select(Prescription).where(Prescription.appointment_id == appointment_id)
        )

    async def items(self, prescription_id: UUID) -> list[PrescriptionItem]:
        return list(
            await self.session.scalars(
                select(PrescriptionItem)
                .where(PrescriptionItem.prescription_id == prescription_id)
                .order_by(PrescriptionItem.position)
            )
        )

    async def add(self, prescription: Prescription) -> Prescription:
        self.session.add(prescription)
        await self.session.flush()
        return prescription

    async def replace_items(self, prescription_id: UUID, items: list[PrescriptionItem]) -> None:
        await self.session.execute(
            delete(PrescriptionItem).where(PrescriptionItem.prescription_id == prescription_id)
        )
        self.session.add_all(items)
        await self.session.flush()

    async def medicines(
        self, medicine_ids: Iterable[UUID], for_update: bool = False
    ) -> dict[UUID, Medicine]:
        """The medicines by id. Locked in id order, so two dispenses never wait on each other
        in a circle."""
        query = select(Medicine).where(Medicine.id.in_(list(medicine_ids))).order_by(Medicine.id)
        if for_update:
            query = query.with_for_update()
        return {medicine.id: medicine for medicine in await self.session.scalars(query)}

    async def active_medicines(self) -> list[Medicine]:
        return list(
            await self.session.scalars(
                select(Medicine)
                .where(Medicine.is_active.is_(True))
                .order_by(func.lower(Medicine.name), Medicine.strength.asc().nulls_first())
            )
        )

    async def statuses(self, appointment_ids: Iterable[UUID]) -> dict[UUID, str]:
        """The status of each of these visits' prescriptions; a visit without one is left out."""
        ids = list(appointment_ids)
        if not ids:
            return {}
        rows = await self.session.execute(
            select(Prescription.appointment_id, Prescription.status).where(
                Prescription.appointment_id.in_(ids)
            )
        )
        return {appointment_id: status for appointment_id, status in rows}

    async def summaries(
        self,
        *,
        status: PrescriptionStatus | None = None,
        search: str | None = None,
        limit: int = 20,
        offset: int = 0,
        prescription_id: UUID | None = None,
    ) -> tuple[list[PrescriptionSummary], int]:
        """Prescriptions with their visit, patient and doctor. Those waiting come oldest first,
        as a queue; the others newest first."""
        conditions = []
        if status is not None:
            conditions.append(Prescription.status == status.value)
        if prescription_id is not None:
            conditions.append(Prescription.id == prescription_id)
        if search:
            pattern = contains_pattern(search)
            conditions.append(
                Patient.full_name.ilike(pattern, escape=LIKE_ESCAPE)
                | Appointment.customer_name.ilike(pattern, escape=LIKE_ESCAPE)
                | Appointment.booking_code.ilike(pattern, escape=LIKE_ESCAPE)
            )
        stats = (
            select(
                PrescriptionItem.prescription_id,
                func.count().label("item_count"),
                func.sum(PrescriptionItem.quantity * PrescriptionItem.unit_price).label("total"),
            )
            .group_by(PrescriptionItem.prescription_id)
            .subquery()
        )
        base = (
            select(Prescription)
            .join(Appointment, Appointment.id == Prescription.appointment_id)
            .outerjoin(Patient, Patient.id == Appointment.patient_id)
            .where(*conditions)
        )
        total = await self.session.scalar(select(func.count()).select_from(base.subquery()))
        if status == PrescriptionStatus.PENDING:
            order = (Prescription.created_at.asc(), Prescription.id)
        else:
            order = (
                func.coalesce(Prescription.dispensed_at, Prescription.created_at).desc(),
                Prescription.id,
            )
        rows = await self.session.execute(
            select(
                Prescription,
                Appointment,
                Patient,
                Doctor,
                Specialty,
                func.coalesce(stats.c.item_count, 0),
                func.coalesce(stats.c.total, 0),
            )
            .join(Appointment, Appointment.id == Prescription.appointment_id)
            .outerjoin(Patient, Patient.id == Appointment.patient_id)
            .join(Doctor, Doctor.id == Prescription.doctor_id)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .outerjoin(stats, stats.c.prescription_id == Prescription.id)
            .where(*conditions)
            .order_by(*order)
            .limit(limit)
            .offset(offset)
        )
        summaries = [
            PrescriptionSummary(
                prescription=prescription,
                appointment=appointment,
                patient=patient,
                doctor=doctor,
                specialty=specialty,
                items=int(items),
                total=int(amount),
            )
            for prescription, appointment, patient, doctor, specialty, items, amount in rows
        ]
        return summaries, total or 0

    async def add_movements(self, movements: list[StockMovement]) -> None:
        self.session.add_all(movements)
        await self.session.flush()

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()
