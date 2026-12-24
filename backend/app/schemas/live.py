from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

SlotState = Literal["available", "booked", "held", "time_off", "past"]


class SlotMapEntry(BaseModel):
    starts_at: datetime
    ends_at: datetime
    state: SlotState
    held_by_me: bool = False
    hold_expires_at: datetime | None = None


class SlotHoldCreate(BaseModel):
    starts_at: datetime
    holder_token: str = Field(min_length=8, max_length=64)

    @field_validator("starts_at")
    @classmethod
    def _offset(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("starts_at must include a UTC offset")
        return value


class SlotHoldRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    doctor_id: UUID
    starts_at: datetime
    ends_at: datetime
    expires_at: datetime


class DoctorLiveStatusRead(BaseModel):
    doctor_id: UUID
    full_name: str
    title: str | None = None
    specialty_id: UUID
    specialty_name: str
    room: str | None = None
    slot_minutes: int
    is_working_today: bool
    current_queue_number: int | None = None
    waiting_count: int
    estimated_wait_minutes: int
    available_slots_today: int
    total_slots_today: int


class NotificationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    kind: str
    title: str
    body: str
    visit_id: UUID | None = None
    is_read: bool
    created_at: datetime


class NotificationList(BaseModel):
    items: list[NotificationRead]
    unread_count: int
