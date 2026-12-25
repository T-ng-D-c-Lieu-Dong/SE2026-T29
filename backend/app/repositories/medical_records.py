from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Appointment,
    AppointmentStatus,
    Doctor,
    MedicalRecord,
    Patient,
    Prescription,
    PrescriptionItem,
    Specialty,
)
from app.repositories.search import LIKE_ESCAPE, contains_pattern


@dataclass(frozen=True)
class DoctorPatientSummary:
    patient: Patient
    visits_count: int
    last_visit_at: datetime | None


@dataclass(frozen=True)
class HistoryVisitRow:
    appointment: Appointment
    doctor: Doctor
    specialty: Specialty
    medical_record: MedicalRecord | None
    prescription: Prescription | None
    prescription_items: list[PrescriptionItem]


class MedicalRecordRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_appointment(
        self, appointment_id: UUID, for_update: bool = False
    ) -> Appointment | None:
        query = select(Appointment).where(
            Appointment.id == appointment_id, Appointment.is_deleted.is_(False)
        )
        if for_update:
            query = query.with_for_update()
        return await self.session.scalar(query)

    async def get_by_appointment(self, appointment_id: UUID) -> MedicalRecord | None:
        return await self.session.scalar(
            select(MedicalRecord).where(MedicalRecord.appointment_id == appointment_id)
        )

    async def add(self, record: MedicalRecord) -> MedicalRecord:
        self.session.add(record)
        await self.session.flush()
        return record

    async def get_patient(self, patient_id: UUID) -> Patient | None:
        return await self.session.get(Patient, patient_id)

    async def has_patient_visited_doctor(self, patient_id: UUID, doctor_id: UUID) -> bool:
        count = await self.session.scalar(
            select(func.count())
            .select_from(Appointment)
            .where(
                Appointment.patient_id == patient_id,
                Appointment.doctor_id == doctor_id,
                Appointment.is_deleted.is_(False),
            )
        )
        return bool(count and count > 0)

    async def doctor_patients(
        self,
        *,
        doctor_id: UUID | None,
        search: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[DoctorPatientSummary], int]:
        base_filter = [Appointment.is_deleted.is_(False), Appointment.patient_id.is_not(None)]
        if doctor_id is not None:
            base_filter.append(Appointment.doctor_id == doctor_id)

        subq = (
            select(
                Appointment.patient_id.label("patient_id"),
                func.count(Appointment.id).label("visits_count"),
                func.max(Appointment.starts_at).label("last_visit_at"),
            )
            .where(*base_filter)
            .group_by(Appointment.patient_id)
            .subquery()
        )

        query = select(Patient, subq.c.visits_count, subq.c.last_visit_at).join(
            subq, subq.c.patient_id == Patient.id
        )
        count_query = (
            select(func.count()).select_from(Patient).join(subq, subq.c.patient_id == Patient.id)
        )
        if search and search.strip():
            pattern = contains_pattern(search.strip())
            query = query.where(Patient.full_name.ilike(pattern, escape=LIKE_ESCAPE))
            count_query = count_query.where(Patient.full_name.ilike(pattern, escape=LIKE_ESCAPE))

        rows = await self.session.execute(
            query.order_by(subq.c.last_visit_at.desc(), Patient.full_name)
            .limit(limit)
            .offset(offset)
        )
        total = await self.session.scalar(count_query)
        return [
            DoctorPatientSummary(patient=row[0], visits_count=int(row[1]), last_visit_at=row[2])
            for row in rows
        ], int(total or 0)

    async def patient_history(self, patient_id: UUID) -> list[HistoryVisitRow]:
        rows = await self.session.execute(
            select(Appointment, Doctor, Specialty, MedicalRecord, Prescription)
            .join(Doctor, Doctor.id == Appointment.doctor_id)
            .join(Specialty, Specialty.id == Doctor.specialty_id)
            .outerjoin(MedicalRecord, MedicalRecord.appointment_id == Appointment.id)
            .outerjoin(Prescription, Prescription.appointment_id == Appointment.id)
            .where(
                Appointment.patient_id == patient_id,
                Appointment.is_deleted.is_(False),
                Appointment.status == AppointmentStatus.COMPLETED.value,
            )
            .order_by(Appointment.starts_at.desc())
        )
        loaded = list(rows.all())
        prescription_ids = [row[4].id for row in loaded if row[4] is not None]
        items_by_rx: dict[UUID, list[PrescriptionItem]] = {}
        if prescription_ids:
            items = await self.session.scalars(
                select(PrescriptionItem)
                .where(PrescriptionItem.prescription_id.in_(prescription_ids))
                .order_by(PrescriptionItem.position)
            )
            for item in items:
                items_by_rx.setdefault(item.prescription_id, []).append(item)

        return [
            HistoryVisitRow(
                appointment=row[0],
                doctor=row[1],
                specialty=row[2],
                medical_record=row[3],
                prescription=row[4],
                prescription_items=items_by_rx.get(row[4].id, []) if row[4] is not None else [],
            )
            for row in loaded
        ]

    async def commit(self) -> None:
        await self.session.commit()

    async def refresh(self, instance: Any) -> None:
        await self.session.refresh(instance)
