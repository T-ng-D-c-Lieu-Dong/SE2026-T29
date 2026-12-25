from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.schemas.auth import EMAIL_PATTERN, _normalize_full_name
from app.schemas.live import DoctorLiveStatusRead


class StaffCreate(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=100)
    role: Literal["receptionist", "admin"]

    @field_validator("full_name")
    @classmethod
    def _full_name(cls, value: str) -> str:
        return _normalize_full_name(value)


class StaffActiveUpdate(BaseModel):
    is_active: bool


class DashboardLowStockMedicine(BaseModel):
    id: UUID
    name: str
    strength: str | None = None
    unit: str
    stock: int
    low_stock_at: int


class AdminDashboardRead(BaseModel):
    today_total: int
    today_booked: int
    today_checked_in: int
    today_in_progress: int
    today_completed: int
    today_no_show: int
    today_cancelled: int
    last_30_days_total: int
    last_30_days_completed: int
    last_30_days_no_show: int
    last_30_days_cancelled: int
    pending_prescriptions_count: int
    today_pharmacy_revenue: int
    last_30_days_pharmacy_revenue: int
    active_doctors_count: int
    active_rooms_count: int
    total_patients_count: int
    low_stock_medicines: list[DashboardLowStockMedicine]
    live_doctors: list[DoctorLiveStatusRead]
