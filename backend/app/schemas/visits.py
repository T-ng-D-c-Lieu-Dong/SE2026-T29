from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.schemas.appointment import NotificationStatus

VisitStatus = Literal["booked", "checked_in", "completed", "no_show", "cancelled"]


class VisitCreate(BaseModel):
    doctor_id: UUID
    starts_at: datetime
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("starts_at")
    @classmethod
    def _offset(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("starts_at must include a UTC offset")
        return value

    @field_validator("reason")
    @classmethod
    def _reason(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class VisitUpdate(BaseModel):
    doctor_id: UUID | None = None
    starts_at: datetime | None = None
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("starts_at")
    @classmethod
    def _offset(cls, value: datetime | None) -> datetime | None:
        if value is not None and (value.tzinfo is None or value.utcoffset() is None):
            raise ValueError("starts_at must include a UTC offset")
        return value

    @field_validator("reason")
    @classmethod
    def _reason(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class VisitDoctor(BaseModel):
    id: UUID
    full_name: str
    title: str | None = None
    room: str | None = None
    specialty_id: UUID
    specialty_name: str


class VisitRead(BaseModel):
    id: UUID
    booking_code: str | None = None
    starts_at: datetime
    ends_at: datetime | None = None
    status: VisitStatus
    reason: str | None = None
    doctor: VisitDoctor
    created_at: datetime
    checked_in_at: datetime | None = None
    completed_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancelled_by: Literal["patient", "clinic"] | None = None
    # Why the clinic cancelled, when it said.
    cancel_reason: str | None = None
    # Until when the patient may still cancel; None once that is no longer possible.
    cancellable_until: datetime | None = None
    # The visit's prescription, waiting to be handed out or handed out; None without one.
    prescription_status: Literal["pending", "dispensed"] | None = None


class VisitCreated(VisitRead):
    notification_status: NotificationStatus


class VisitList(BaseModel):
    items: list[VisitRead]
    total: int
    limit: int
    offset: int


class StaffPatient(BaseModel):
    full_name: str
    date_of_birth: date
    gender: Literal["male", "female", "other"]
    # Reception calls patients; a doctor does not need the number.
    phone: str | None = None


class VisitDayRead(BaseModel):
    """A clinic-calendar day with visits, and how many are not cancelled."""

    date: date
    visits: int


class StaffVisitRead(BaseModel):
    id: UUID
    booking_code: str | None = None
    starts_at: datetime
    ends_at: datetime | None = None
    status: VisitStatus
    # Only the doctor sees why the patient comes.
    reason: str | None = None
    doctor: VisitDoctor
    patient: StaffPatient | None = None
    checked_in_at: datetime | None = None
    completed_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancelled_by: Literal["patient", "clinic"] | None = None
    cancel_reason: str | None = None
    prescription_status: Literal["pending", "dispensed"] | None = None


class AdminVisitList(BaseModel):
    """One page of the administration page's visits, and how many match in all."""

    items: list[StaffVisitRead]
    total: int
    limit: int
    offset: int


class ClinicCancellation(BaseModel):
    """The administrator cancelling a visit for the clinic; the reason is shown to the patient."""

    reason: str | None = Field(default=None, max_length=200)

    @field_validator("reason")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None
