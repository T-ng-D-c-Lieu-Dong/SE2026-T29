from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from app.domain import (
    AccessDeniedError,
    AppointmentNotFound,
    InvalidTransition,
    PatientNotFound,
)
from app.models import AppointmentStatus, MedicalRecord, Patient
from app.repositories.medical_records import (
    DoctorPatientSummary,
    HistoryVisitRow,
    MedicalRecordRepository,
)


class MedicalRecordService:
    def __init__(self, repo: MedicalRecordRepository) -> None:
        self.repo = repo

    async def get_for_staff(
        self, appointment_id: UUID, doctor_id: UUID | None
    ) -> MedicalRecord:
        appointment = await self.repo.get_appointment(appointment_id)
        if appointment is None:
            raise AppointmentNotFound("Appointment was not found")
        if doctor_id is not None and appointment.doctor_id != doctor_id:
            raise AccessDeniedError("This visit belongs to another doctor")
        record = await self.repo.get_by_appointment(appointment_id)
        if record is None:
            raise AppointmentNotFound("Medical record was not found")
        return record

    async def save_for_staff(
        self,
        appointment_id: UUID,
        doctor_id: UUID | None,
        *,
        chief_complaint: str | None,
        vitals: dict[str, Any] | None,
        clinical_notes: str | None,
        diagnosis: str | None,
        treatment_plan: str | None,
        follow_up_date: Any,
    ) -> MedicalRecord:
        appointment = await self.repo.get_appointment(appointment_id, for_update=True)
        if appointment is None:
            raise AppointmentNotFound("Appointment was not found")
        if doctor_id is not None and appointment.doctor_id != doctor_id:
            raise AccessDeniedError("This visit belongs to another doctor")
        if appointment.status not in (
            AppointmentStatus.IN_PROGRESS.value,
            AppointmentStatus.COMPLETED.value,
        ):
            raise InvalidTransition(
                "Medical record can only be saved for an in-progress or completed visit"
            )
        if appointment.patient_id is None:
            raise PatientNotFound("This visit has no patient record")

        now = datetime.now(UTC)
        record = await self.repo.get_by_appointment(appointment_id)
        if record is None:
            record = await self.repo.add(
                MedicalRecord(
                    appointment_id=appointment.id,
                    doctor_id=appointment.doctor_id,
                    patient_id=appointment.patient_id,
                    chief_complaint=chief_complaint,
                    vitals=vitals,
                    clinical_notes=clinical_notes,
                    diagnosis=diagnosis,
                    treatment_plan=treatment_plan,
                    follow_up_date=follow_up_date,
                    created_at=now,
                    updated_at=now,
                )
            )
        else:
            record.chief_complaint = chief_complaint
            record.vitals = vitals
            record.clinical_notes = clinical_notes
            record.diagnosis = diagnosis
            record.treatment_plan = treatment_plan
            record.follow_up_date = follow_up_date
            record.updated_at = now
        await self.repo.commit()
        await self.repo.refresh(record)
        return record

    async def get_for_patient(self, appointment_id: UUID) -> MedicalRecord:
        appointment = await self.repo.get_appointment(appointment_id)
        if appointment is None or appointment.status != AppointmentStatus.COMPLETED.value:
            raise AppointmentNotFound("Medical record was not found")
        record = await self.repo.get_by_appointment(appointment_id)
        if record is None:
            raise AppointmentNotFound("Medical record was not found")
        return record

    async def update_clinical_profile(
        self,
        patient_id: UUID,
        *,
        allergies: str | None,
        chronic_conditions: str | None,
    ) -> Patient:
        patient = await self.repo.get_patient(patient_id)
        if patient is None:
            raise PatientNotFound("Patient was not found")
        patient.allergies = allergies
        patient.chronic_conditions = chronic_conditions
        await self.repo.commit()
        await self.repo.refresh(patient)
        return patient

    async def list_doctor_patients(
        self,
        *,
        doctor_id: UUID | None,
        search: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[DoctorPatientSummary], int]:
        return await self.repo.doctor_patients(
            doctor_id=doctor_id, search=search, limit=limit, offset=offset
        )

    async def patient_history(
        self, patient_id: UUID, doctor_id: UUID | None
    ) -> tuple[Patient, list[HistoryVisitRow]]:
        patient = await self.repo.get_patient(patient_id)
        if patient is None:
            raise PatientNotFound("Patient was not found")
        if doctor_id is not None and not await self.repo.has_patient_visited_doctor(
            patient_id, doctor_id
        ):
            raise AccessDeniedError("You do not have access to this patient's history")
        rows = await self.repo.patient_history(patient_id)
        return patient, rows
