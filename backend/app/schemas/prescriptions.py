from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, model_validator

from app.schemas.clinic import _strip_optional, _strip_required
from app.schemas.visits import VisitDoctor

PrescriptionStatusName = Literal["pending", "dispensed"]


class PrescriptionLineInput(BaseModel):
    medicine_id: UUID
    quantity: Annotated[int, Field(ge=1, le=10_000)]
    # How to take it, such as "Uống 1 viên sau ăn, ngày 2 lần".
    usage: Annotated[str | None, Field(max_length=200), AfterValidator(_strip_optional)] = None
    days: Annotated[int | None, Field(ge=1, le=365)] = None


class PrescriptionInput(BaseModel):
    diagnosis: Annotated[str, Field(min_length=1, max_length=500), AfterValidator(_strip_required)]
    advice: Annotated[str | None, Field(max_length=1000), AfterValidator(_strip_optional)] = None
    items: Annotated[list[PrescriptionLineInput], Field(min_length=1, max_length=30)]

    @model_validator(mode="after")
    def _one_line_per_medicine(self) -> Self:
        ids = [line.medicine_id for line in self.items]
        if len(set(ids)) != len(ids):
            raise ValueError("each medicine goes on one line")
        return self


class PrescriptionItemRead(BaseModel):
    medicine_id: UUID
    # The medicine as it was when prescribed.
    name: str
    strength: str | None = None
    unit: str
    unit_price: int
    quantity: int
    usage: str | None = None
    days: int | None = None
    amount: int


class PrescriptionRead(BaseModel):
    id: UUID
    visit_id: UUID
    status: PrescriptionStatusName
    diagnosis: str
    advice: str | None = None
    doctor: VisitDoctor
    items: list[PrescriptionItemRead]
    # What the medicines cost, in đồng.
    total: int
    created_at: datetime
    updated_at: datetime
    dispensed_at: datetime | None = None


class AdminPrescriptionItemRead(PrescriptionItemRead):
    # Units the pharmacy has now.
    in_stock: int


class PrescriptionVisit(BaseModel):
    id: UUID
    booking_code: str | None = None
    starts_at: datetime


class AdminPrescriptionRead(PrescriptionRead):
    visit: PrescriptionVisit
    patient_name: str
    items: list[AdminPrescriptionItemRead]  # type: ignore[assignment]


class AdminPrescriptionSummary(BaseModel):
    id: UUID
    status: PrescriptionStatusName
    visit: PrescriptionVisit
    patient_name: str
    doctor: VisitDoctor
    # How many medicines it has.
    items: int
    total: int
    created_at: datetime
    dispensed_at: datetime | None = None


class AdminPrescriptionList(BaseModel):
    items: list[AdminPrescriptionSummary]
    total: int
    limit: int
    offset: int


class StaffMedicineRead(BaseModel):
    """A medicine a doctor can prescribe, with how many units the pharmacy has."""

    id: UUID
    name: str
    strength: str | None = None
    unit: str
    price: int
    stock: int
