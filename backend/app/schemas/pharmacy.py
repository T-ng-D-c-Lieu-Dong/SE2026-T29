from __future__ import annotations

from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, model_validator

from app.models import StockMovementKind
from app.schemas.clinic import _reject_nulls, _strip_optional, _strip_required

MedicineName = Annotated[str, Field(min_length=1, max_length=120), AfterValidator(_strip_required)]
Strength = Annotated[str | None, Field(max_length=60), AfterValidator(_strip_optional)]
Unit = Annotated[str, Field(min_length=1, max_length=20), AfterValidator(_strip_required)]
# In đồng, for one unit.
Price = Annotated[int, Field(ge=0, le=100_000_000)]
Units = Annotated[int, Field(ge=0, le=1_000_000)]
Note = Annotated[str | None, Field(max_length=200), AfterValidator(_strip_optional)]


class MedicineRead(BaseModel):
    id: UUID
    name: str
    strength: str | None = None
    unit: str
    price: int
    stock: int
    low_stock_at: int
    # At or below its threshold, out of stock included.
    is_low: bool
    is_active: bool


class MedicineCreate(BaseModel):
    name: MedicineName = Field(examples=["Paracetamol"])
    strength: Strength = Field(default=None, examples=["500 mg"])
    unit: Unit = Field(examples=["viên"])
    price: Price = Field(examples=[1500])
    low_stock_at: Units = 10


class MedicineUpdate(BaseModel):
    """Changes to a medicine; its stock changes only by receiving or counting it."""

    name: MedicineName | None = None
    strength: Strength = None
    unit: Unit | None = None
    price: Price | None = None
    low_stock_at: Units | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _not_null(self) -> Self:
        _reject_nulls(self, ("name", "unit", "price", "low_stock_at", "is_active"))
        return self


class StockImport(BaseModel):
    """Units received from a supplier."""

    quantity: Annotated[int, Field(ge=1, le=1_000_000)]
    note: Note = Field(default=None, examples=["Phiếu nhập 0123"])


class StockCount(BaseModel):
    """The stock a count found, and why it differs from the books."""

    stock: Units
    note: Annotated[str, Field(min_length=1, max_length=200), AfterValidator(_strip_required)]


class MedicineBrief(BaseModel):
    id: UUID
    name: str
    strength: str | None = None
    unit: str


class StockMovementRead(BaseModel):
    id: UUID
    medicine: MedicineBrief
    kind: StockMovementKind
    # Units in (positive) or out (negative).
    quantity: int
    stock_after: int
    note: str | None = None
    # Who made it; null once that account is deleted.
    actor_name: str | None = None
    created_at: datetime


class StockMovementList(BaseModel):
    items: list[StockMovementRead]
    total: int
