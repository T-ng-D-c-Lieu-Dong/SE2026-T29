from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.api.deps import DoctorAccount, PatientAccount, SessionDependency
from app.api.staff import _own_doctor_id
from app.api.visits import visit_service
from app.ownership import account_owner_id
from app.repositories.medical_records import MedicalRecordRepository
from app.schemas.medical_records import (
    ClinicalProfileRead,
    ClinicalProfileUpdate,
    DoctorPatientList,
    DoctorPatientRead,
    MedicalRecordInput,
    MedicalRecordRead,
    PatientHistoryPrescription,
    PatientHistoryRead,
    PatientHistoryVisitRead,
)
from app.schemas.prescriptions import PrescriptionItemRead
from app.services.medical_records import MedicalRecordService

router = APIRouter(tags=["medical-records"])


def _service(session: SessionDependency) -> MedicalRecordService:
    return MedicalRecordService(MedicalRecordRepository(session))


@router.get(
    "/api/staff/appointments/{appointment_id}/medical-record", response_model=MedicalRecordRead
)
async def get_visit_medical_record(
    appointment_id: UUID, user: DoctorAccount, session: SessionDependency
) -> MedicalRecordRead:
    own = await _own_doctor_id(session, user)
    record = await _service(session).get_for_staff(appointment_id, own)
    return MedicalRecordRead.model_validate(record)


@router.put(
    "/api/staff/appointments/{appointment_id}/medical-record", response_model=MedicalRecordRead
)
async def save_visit_medical_record(
    appointment_id: UUID,
    payload: MedicalRecordInput,
    user: DoctorAccount,
    session: SessionDependency,
) -> MedicalRecordRead:
    own = await _own_doctor_id(session, user)
    record = await _service(session).save_for_staff(
        appointment_id,
        own,
        chief_complaint=payload.chief_complaint,
        vitals=payload.vitals.model_dump() if payload.vitals is not None else None,
        clinical_notes=payload.clinical_notes,
        diagnosis=payload.diagnosis,
        treatment_plan=payload.treatment_plan,
        follow_up_date=payload.follow_up_date,
    )
    return MedicalRecordRead.model_validate(record)


@router.patch(
    "/api/staff/patients/{patient_id}/clinical-profile", response_model=ClinicalProfileRead
)
async def update_patient_clinical_profile(
    patient_id: UUID,
    payload: ClinicalProfileUpdate,
    _: DoctorAccount,
    session: SessionDependency,
) -> ClinicalProfileRead:
    patient = await _service(session).update_clinical_profile(
        patient_id,
        allergies=payload.allergies,
        chronic_conditions=payload.chronic_conditions,
    )
    return ClinicalProfileRead(
        patient_id=patient.id,
        allergies=patient.allergies,
        chronic_conditions=patient.chronic_conditions,
    )


@router.get("/api/doctor/patients", response_model=DoctorPatientList)
async def list_doctor_patients(
    user: DoctorAccount,
    session: SessionDependency,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DoctorPatientList:
    own = await _own_doctor_id(session, user)
    rows, total = await _service(session).list_doctor_patients(
        doctor_id=own, search=q, limit=limit, offset=offset
    )
    return DoctorPatientList(
        items=[
            DoctorPatientRead(
                id=row.patient.id,
                full_name=row.patient.full_name,
                date_of_birth=row.patient.date_of_birth,
                gender=row.patient.gender,
                allergies=row.patient.allergies,
                chronic_conditions=row.patient.chronic_conditions,
                visits_count=row.visits_count,
                last_visit_at=row.last_visit_at,
            )
            for row in rows
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/api/doctor/patients/{patient_id}/history", response_model=PatientHistoryRead)
async def get_doctor_patient_history(
    patient_id: UUID, user: DoctorAccount, session: SessionDependency
) -> PatientHistoryRead:
    own = await _own_doctor_id(session, user)
    patient, rows = await _service(session).patient_history(patient_id, own)
    return PatientHistoryRead(
        patient=DoctorPatientRead(
            id=patient.id,
            full_name=patient.full_name,
            date_of_birth=patient.date_of_birth,
            gender=patient.gender,
            allergies=patient.allergies,
            chronic_conditions=patient.chronic_conditions,
            visits_count=len(rows),
            last_visit_at=rows[0].appointment.starts_at if rows else None,
        ),
        visits=[
            PatientHistoryVisitRead(
                appointment_id=row.appointment.id,
                booking_code=row.appointment.booking_code,
                starts_at=row.appointment.starts_at,
                doctor_name=row.doctor.full_name,
                specialty_name=row.specialty.name,
                reason=row.appointment.reason,
                medical_record=(
                    MedicalRecordRead.model_validate(row.medical_record)
                    if row.medical_record is not None
                    else None
                ),
                prescription=(
                    PatientHistoryPrescription(
                        id=row.prescription.id,
                        status=row.prescription.status,
                        diagnosis=row.prescription.diagnosis,
                        advice=row.prescription.advice,
                        items=[
                            PrescriptionItemRead(
                                medicine_id=item.medicine_id,
                                name=item.medicine_name,
                                strength=item.strength,
                                unit=item.unit,
                                unit_price=item.unit_price,
                                quantity=item.quantity,
                                usage=item.usage,
                                days=item.days,
                                amount=item.quantity * item.unit_price,
                            )
                            for item in row.prescription_items
                        ],
                    )
                    if row.prescription is not None
                    else None
                ),
            )
            for row in rows
        ],
    )


@router.get("/api/visits/{visit_id}/medical-record", response_model=MedicalRecordRead)
async def get_my_visit_medical_record(
    visit_id: UUID, user: PatientAccount, session: SessionDependency
) -> MedicalRecordRead:
    await visit_service(session).get(visit_id, caller_id=account_owner_id(user.id))
    record = await _service(session).get_for_patient(visit_id)
    return MedicalRecordRead.model_validate(record)
