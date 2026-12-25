"""Prescriptions: a doctor writes one for a finished visit and may change it until the pharmacy
hands it out. Handing it out takes every medicine off the stock in one transaction, or nothing
at all when one of them is short.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from app.domain import (
    AppointmentNotFound,
    MedicineNotFound,
    MedicineUnavailable,
    PrescriptionDispensed,
    PrescriptionNotAllowed,
    PrescriptionNotFound,
    StockShort,
)
from app.models import (
    AppointmentStatus,
    Medicine,
    Prescription,
    PrescriptionItem,
    PrescriptionStatus,
    StockMovement,
    StockMovementKind,
)
from app.repositories.prescriptions import PrescriptionRepository, PrescriptionSummary


@dataclass(frozen=True)
class PrescriptionLine:
    """One medicine a doctor prescribes."""

    medicine_id: UUID
    quantity: int
    usage: str | None
    days: int | None


@dataclass(frozen=True)
class PrescriptionRecord:
    """A prescription with its visit, patient, doctor and lines, and how many units of each
    medicine the pharmacy has now."""

    summary: PrescriptionSummary
    items: list[PrescriptionItem]
    stock: dict[UUID, int]

    @property
    def prescription(self) -> Prescription:
        return self.summary.prescription


def _label(name: str, strength: str | None) -> str:
    return f"{name} {strength}" if strength else name


class PrescriptionService:
    def __init__(self, prescriptions: PrescriptionRepository) -> None:
        self.prescriptions = prescriptions

    async def medicines(self) -> list[Medicine]:
        """The medicines a doctor can prescribe: those the clinic still keeps."""
        return await self.prescriptions.active_medicines()

    async def statuses(self, appointment_ids: Sequence[UUID]) -> dict[UUID, str]:
        return await self.prescriptions.statuses(appointment_ids)

    async def for_visit(self, appointment_id: UUID, doctor_id: UUID | None) -> PrescriptionRecord:
        """The prescription of a visit; ``doctor_id`` limits it to that doctor's visits."""
        if await self.prescriptions.visit(appointment_id, doctor_id) is None:
            raise AppointmentNotFound("Visit was not found")
        prescription = await self.prescriptions.for_visit(appointment_id)
        if prescription is None:
            raise PrescriptionNotFound("This visit has no prescription")
        return await self.record(prescription.id)

    async def save(
        self,
        appointment_id: UUID,
        doctor_id: UUID | None,
        *,
        diagnosis: str,
        advice: str | None,
        lines: Sequence[PrescriptionLine],
    ) -> PrescriptionRecord:
        """Write the prescription of a finished visit, or change it until it is handed out.
        Each line keeps the medicine's name, strength, unit and price as they are now."""
        visit = await self.prescriptions.visit(appointment_id, doctor_id, for_update=True)
        if visit is None:
            raise AppointmentNotFound("Visit was not found")
        if visit.status not in (
            AppointmentStatus.IN_PROGRESS.value,
            AppointmentStatus.COMPLETED.value,
        ):
            raise PrescriptionNotAllowed(
                "Only an in-progress or finished visit gets a prescription"
            )
        prescription = await self.prescriptions.for_visit(appointment_id)
        kept: set[UUID] = set()
        if prescription is not None:
            if prescription.status == PrescriptionStatus.DISPENSED.value:
                raise PrescriptionDispensed("The prescription was handed out")
            kept = {item.medicine_id for item in await self.prescriptions.items(prescription.id)}
        medicines = await self.prescriptions.medicines(line.medicine_id for line in lines)
        for line in lines:
            medicine = medicines.get(line.medicine_id)
            if medicine is None:
                raise MedicineNotFound("Medicine was not found")
            # A medicine no longer kept stays on a prescription that already has it.
            if not medicine.is_active and medicine.id not in kept:
                raise MedicineUnavailable(
                    f"The clinic no longer keeps {_label(medicine.name, medicine.strength)}"
                )

        now = datetime.now(UTC)
        if prescription is None:
            prescription = await self.prescriptions.add(
                Prescription(
                    appointment_id=visit.id,
                    doctor_id=visit.doctor_id,
                    diagnosis=diagnosis,
                    advice=advice,
                    status=PrescriptionStatus.PENDING.value,
                    created_at=now,
                    updated_at=now,
                )
            )
        else:
            prescription.diagnosis = diagnosis
            prescription.advice = advice
            prescription.updated_at = now
        await self.prescriptions.replace_items(
            prescription.id,
            [
                PrescriptionItem(
                    prescription_id=prescription.id,
                    position=position,
                    medicine_id=line.medicine_id,
                    medicine_name=medicines[line.medicine_id].name,
                    strength=medicines[line.medicine_id].strength,
                    unit=medicines[line.medicine_id].unit,
                    unit_price=medicines[line.medicine_id].price,
                    quantity=line.quantity,
                    usage=line.usage,
                    days=line.days,
                )
                for position, line in enumerate(lines)
            ],
        )
        from app.services.live import notify_patient_of_appointment

        await notify_patient_of_appointment(
            self.prescriptions.session,
            visit,
            kind="prescription_ready",
            title="Đơn thuốc của bạn đã sẵn sàng",
            body=f"Bác sĩ đã kê đơn thuốc cho chẩn đoán: {diagnosis}.",
        )
        await self.prescriptions.commit()
        return await self.record(prescription.id)

    async def summaries(
        self,
        *,
        status: PrescriptionStatus | None,
        search: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[PrescriptionSummary], int]:
        return await self.prescriptions.summaries(
            status=status, search=search, limit=limit, offset=offset
        )

    async def record(self, prescription_id: UUID) -> PrescriptionRecord:
        summaries, _ = await self.prescriptions.summaries(prescription_id=prescription_id, limit=1)
        if not summaries:
            raise PrescriptionNotFound("Prescription was not found")
        items = await self.prescriptions.items(prescription_id)
        medicines = await self.prescriptions.medicines(item.medicine_id for item in items)
        stock = {medicine_id: medicine.stock for medicine_id, medicine in medicines.items()}
        return PrescriptionRecord(summary=summaries[0], items=items, stock=stock)

    async def dispense(self, prescription_id: UUID, actor_id: UUID) -> PrescriptionRecord:
        """Hand the prescription out: take every medicine off the stock and record a dispense
        movement for each. When one is short, nothing changes and StockShort says which."""
        prescription = await self.prescriptions.get(prescription_id, for_update=True)
        if prescription is None:
            raise PrescriptionNotFound("Prescription was not found")
        if prescription.status == PrescriptionStatus.DISPENSED.value:
            raise PrescriptionDispensed("The prescription was already handed out")
        items = await self.prescriptions.items(prescription.id)
        medicines = await self.prescriptions.medicines(
            (item.medicine_id for item in items), for_update=True
        )
        required_by_med: dict[UUID, int] = {}
        first_item_by_med: dict[UUID, PrescriptionItem] = {}
        for item in items:
            required_by_med[item.medicine_id] = (
                required_by_med.get(item.medicine_id, 0) + item.quantity
            )
            first_item_by_med.setdefault(item.medicine_id, item)

        for med_id in required_by_med:
            medicine = medicines.get(med_id)
            item = first_item_by_med[med_id]
            if medicine is None:
                await self.prescriptions.rollback()
                raise MedicineNotFound("Medicine was not found")
            if not medicine.is_active:
                await self.prescriptions.rollback()
                raise MedicineUnavailable(
                    f"The clinic no longer keeps {_label(medicine.name, medicine.strength)}"
                )

        short_ids = [
            med_id for med_id, needed in required_by_med.items() if medicines[med_id].stock < needed
        ]
        if short_ids:
            # Read before the rollback, which expires every loaded row.
            names = ", ".join(
                _label(first_item_by_med[med_id].medicine_name, first_item_by_med[med_id].strength)
                for med_id in short_ids
            )
            lacking: list[dict[str, object]] = [
                {
                    "medicine_id": str(med_id),
                    "name": first_item_by_med[med_id].medicine_name,
                    "strength": first_item_by_med[med_id].strength,
                    "unit": first_item_by_med[med_id].unit,
                    "needed": required_by_med[med_id],
                    "in_stock": medicines[med_id].stock,
                }
                for med_id in short_ids
            ]
            await self.prescriptions.rollback()
            raise StockShort(f"Not enough stock for: {names}", lacking)

        now = datetime.now(UTC)
        movements = []
        for item in items:
            medicine = medicines[item.medicine_id]
            medicine.stock -= item.quantity
            movements.append(
                StockMovement(
                    medicine_id=medicine.id,
                    kind=StockMovementKind.DISPENSE.value,
                    quantity=-item.quantity,
                    stock_after=medicine.stock,
                    prescription_id=prescription.id,
                    actor_id=actor_id,
                    created_at=now,
                )
            )
        await self.prescriptions.add_movements(movements)
        prescription.status = PrescriptionStatus.DISPENSED.value
        prescription.dispensed_at = now
        prescription.dispensed_by = actor_id
        from app.models import Appointment
        from app.services.live import notify_patient_of_appointment

        appt = await self.prescriptions.session.get(Appointment, prescription.appointment_id)
        if appt is not None:
            await notify_patient_of_appointment(
                self.prescriptions.session,
                appt,
                kind="prescription_dispensed",
                title="Nhà thuốc đã phát thuốc",
                body="Đơn thuốc của bạn đã được nhà thuốc xác nhận phát xong.",
            )
        await self.prescriptions.commit()
        return await self.record(prescription.id)
