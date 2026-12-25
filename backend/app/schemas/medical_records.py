from __future__ import annotations

from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.schemas.prescriptions import PrescriptionItemRead


def _strip_optional(value: str | None) -> str | None:
    if value is None:
        return None
    return value.strip() or None


OptionalLongText = Annotated[str | None, Field(max_length=2000), AfterValidator(_strip_optional)]


class VitalsSchema(BaseModel):
    blood_pressure: str | None = Field(default=None, pattern=r"^\d{2,3}/\d{2,3}$")
    heart_rate: int | None = Field(default=None, ge=20, le=250)
    temperature: float | None = Field(default=None, ge=30.0, le=45.0)
    weight_kg: float | None = Field(default=None, gt=0, le=500)
    height_cm: float | None = Field(default=None, gt=0, le=300)
    spo2: int | None = Field(default=None, ge=50, le=100)


class MedicalRecordInput(BaseModel):
    chief_complaint: OptionalLongText = None
    vitals: VitalsSchema | None = None
    clinical_notes: OptionalLongText = None
    diagnosis: OptionalLongText = None
    treatment_plan: OptionalLongText = None
    follow_up_date: date | None = None


class MedicalRecordRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    appointment_id: UUID
    doctor_id: UUID
    patient_id: UUID
    chief_complaint: str | None = None
    vitals: VitalsSchema | None = None
    clinical_notes: str | None = None
    diagnosis: str | None = None
    treatment_plan: str | None = None
    follow_up_date: date | None = None
    created_at: datetime
    updated_at: datetime


class ClinicalProfileUpdate(BaseModel):
    allergies: OptionalLongText = None
    chronic_conditions: OptionalLongText = None


class ClinicalProfileRead(BaseModel):
    patient_id: UUID
    allergies: str | None = None
    chronic_conditions: str | None = None


class DoctorPatientRead(BaseModel):
    id: UUID
    full_name: str
    date_of_birth: date
    gender: str
    allergies: str | None = None
    chronic_conditions: str | None = None
    visits_count: int
    last_visit_at: datetime | None = None


class DoctorPatientList(BaseModel):
    items: list[DoctorPatientRead]
    total: int
    limit: int
    offset: int


class PatientHistoryPrescription(BaseModel):
    id: UUID
    status: str
    diagnosis: str
    advice: str | None = None
    items: list[PrescriptionItemRead]


class PatientHistoryVisitRead(BaseModel):
    appointment_id: UUID
    booking_code: str | None = None
    starts_at: datetime
    doctor_name: str
    specialty_name: str
    reason: str | None = None
    medical_record: MedicalRecordRead | None = None
    prescription: PatientHistoryPrescription | None = None


class PatientHistoryRead(BaseModel):
    patient: DoctorPatientRead
    visits: list[PatientHistoryVisitRead]
