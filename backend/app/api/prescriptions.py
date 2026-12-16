"""Prescriptions for doctors and patients: a doctor writes one for a finished visit and changes
it until the pharmacy hands it out; the patient reads theirs."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter

from app.api.deps import DoctorAccount, PatientAccount, SessionDependency, prescription_service
from app.api.staff import _own_doctor_id
from app.api.visits import visit_doctor, visit_service
from app.ownership import account_owner_id
from app.repositories.prescriptions import PrescriptionSummary
from app.schemas.prescriptions import (
    AdminPrescriptionItemRead,
    AdminPrescriptionRead,
    AdminPrescriptionSummary,
    PrescriptionInput,
    PrescriptionItemRead,
    PrescriptionRead,
    PrescriptionVisit,
    StaffMedicineRead,
)
from app.services.prescriptions import PrescriptionLine, PrescriptionRecord

router = APIRouter(tags=["prescriptions"])


def _item_fields(item) -> dict[str, object]:
    return {
        "medicine_id": item.medicine_id,
        "name": item.medicine_name,
        "strength": item.strength,
        "unit": item.unit,
        "unit_price": item.unit_price,
        "quantity": item.quantity,
        "usage": item.usage,
        "days": item.days,
        "amount": item.quantity * item.unit_price,
    }


def _prescription_fields(record: PrescriptionRecord) -> dict[str, object]:
    prescription, summary = record.prescription, record.summary
    return {
        "id": prescription.id,
        "visit_id": prescription.appointment_id,
        "status": prescription.status,
        "diagnosis": prescription.diagnosis,
        "advice": prescription.advice,
        "doctor": visit_doctor(summary.doctor, summary.specialty),
        "total": sum(item.quantity * item.unit_price for item in record.items),
        "created_at": prescription.created_at,
        "updated_at": prescription.updated_at,
        "dispensed_at": prescription.dispensed_at,
    }


def prescription_read(record: PrescriptionRecord) -> PrescriptionRead:
    return PrescriptionRead(
        **_prescription_fields(record),
        items=[PrescriptionItemRead(**_item_fields(item)) for item in record.items],
    )


def prescription_visit(summary: PrescriptionSummary) -> PrescriptionVisit:
    appointment = summary.appointment
    return PrescriptionVisit(
        id=appointment.id, booking_code=appointment.booking_code, starts_at=appointment.starts_at
    )


def admin_prescription_read(record: PrescriptionRecord) -> AdminPrescriptionRead:
    return AdminPrescriptionRead(
        **_prescription_fields(record),
        visit=prescription_visit(record.summary),
        patient_name=record.summary.patient_name,
        items=[
            AdminPrescriptionItemRead(
                **_item_fields(item), in_stock=record.stock.get(item.medicine_id, 0)
            )
            for item in record.items
        ],
    )


def admin_prescription_summary(summary: PrescriptionSummary) -> AdminPrescriptionSummary:
    prescription = summary.prescription
    return AdminPrescriptionSummary(
        id=prescription.id,
        status=prescription.status,
        visit=prescription_visit(summary),
        patient_name=summary.patient_name,
        doctor=visit_doctor(summary.doctor, summary.specialty),
        items=summary.items,
        total=summary.total,
        created_at=prescription.created_at,
        dispensed_at=prescription.dispensed_at,
    )


@router.get("/api/staff/medicines", response_model=list[StaffMedicineRead])
async def list_prescribable_medicines(
    _: DoctorAccount, session: SessionDependency
) -> list[StaffMedicineRead]:
    """The medicines the clinic keeps, by name, with how many units the pharmacy has."""
    return [
        StaffMedicineRead(
            id=medicine.id,
            name=medicine.name,
            strength=medicine.strength,
            unit=medicine.unit,
            price=medicine.price,
            stock=medicine.stock,
        )
        for medicine in await prescription_service(session).medicines()
    ]


@router.get(
    "/api/staff/appointments/{appointment_id}/prescription", response_model=PrescriptionRead
)
async def get_visit_prescription(
    appointment_id: UUID, user: DoctorAccount, session: SessionDependency
) -> PrescriptionRead:
    """The visit's prescription; 404 ``Prescription`` when it has none. A doctor reads only
    their own visits'."""
    own = await _own_doctor_id(session, user)
    return prescription_read(await prescription_service(session).for_visit(appointment_id, own))


@router.put(
    "/api/staff/appointments/{appointment_id}/prescription", response_model=PrescriptionRead
)
async def save_visit_prescription(
    appointment_id: UUID,
    payload: PrescriptionInput,
    user: DoctorAccount,
    session: SessionDependency,
) -> PrescriptionRead:
    """Write the prescription of a finished visit (409 ``visit_not_completed`` before), or
    replace it until it is handed out (409 ``prescription_dispensed`` after)."""
    own = await _own_doctor_id(session, user)
    record = await prescription_service(session).save(
        appointment_id,
        own,
        diagnosis=payload.diagnosis,
        advice=payload.advice,
        lines=[
            PrescriptionLine(
                medicine_id=line.medicine_id,
                quantity=line.quantity,
                usage=line.usage,
                days=line.days,
            )
            for line in payload.items
        ],
    )
    return prescription_read(record)


@router.get("/api/visits/{visit_id}/prescription", response_model=PrescriptionRead)
async def get_my_prescription(
    visit_id: UUID, user: PatientAccount, session: SessionDependency
) -> PrescriptionRead:
    """The prescription of one of the patient's visits; another patient's visit is 404."""
    await visit_service(session).get(visit_id, caller_id=account_owner_id(user.id))
    return prescription_read(await prescription_service(session).for_visit(visit_id, None))
