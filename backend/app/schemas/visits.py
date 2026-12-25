from __future__ import annotations

from datetime import date, datetime
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.appointment import NotificationStatus
from app.schemas.auth import PHONE_PATTERN, _normalize_full_name, _normalize_phone, _validate_dob

VisitStatus = Literal["booked", "checked_in", "in_progress", "completed", "no_show", "cancelled"]
BookingSource = Literal["online", "walk_in"]


class VisitCreate(BaseModel):
    doctor_id: UUID
    starts_at: datetime
    reason: str | None = Field(default=None, max_length=500)
    holder_token: str | None = Field(default=None, max_length=64)
    patient_id: UUID | None = None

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
    consultation_fee: int = 250000
    patient_id: UUID | None = None
    patient_name: str | None = None
    patient_relationship: str | None = None
    created_at: datetime
    checked_in_at: datetime | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    queue_number: int | None = None
    queue_date: date | None = None
    booking_source: BookingSource = "online"
    cancelled_at: datetime | None = None
    cancelled_by: Literal["patient", "clinic"] | None = None
    # Why the clinic cancelled, when it said.
    cancel_reason: str | None = None
    # Until when the patient may still cancel; None once that is no longer possible.
    cancellable_until: datetime | None = None
    # The visit's prescription, waiting to be handed out or handed out; None without one.
    prescription_status: Literal["pending", "dispensed"] | None = None
    # Live queue progress for a checked-in visit today.
    current_queue_number: int | None = None
    ahead_in_queue: int | None = None
    estimated_wait_minutes: int | None = None
    review_rating: int | None = None


class VisitCreated(VisitRead):
    notification_status: NotificationStatus


class VisitList(BaseModel):
    items: list[VisitRead]
    total: int
    limit: int
    offset: int


class StaffPatient(BaseModel):
    id: UUID | None = None
    full_name: str
    date_of_birth: date
    gender: Literal["male", "female", "other"]
    # Reception calls patients; a doctor does not need the number.
    phone: str | None = None
    # Clinical fields are only returned to doctors/admins, never to receptionists.
    allergies: str | None = None
    chronic_conditions: str | None = None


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
    started_at: datetime | None = None
    completed_at: datetime | None = None
    queue_number: int | None = None
    queue_date: date | None = None
    booking_source: BookingSource = "online"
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
    def _reason(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class WalkInNewPatient(BaseModel):
    full_name: str = Field(min_length=1, max_length=100)
    phone: str = Field(min_length=8, max_length=20, pattern=PHONE_PATTERN)
    date_of_birth: date
    gender: Literal["male", "female", "other"]

    @field_validator("full_name")
    @classmethod
    def _full_name(cls, value: str) -> str:
        return _normalize_full_name(value)

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return _normalize_phone(value)

    @field_validator("date_of_birth")
    @classmethod
    def _date_of_birth(cls, value: date) -> date:
        return _validate_dob(value)


class WalkInBookingCreate(BaseModel):
    patient_id: UUID | None = None
    new_patient: WalkInNewPatient | None = None
    allow_duplicate_phone: bool = False
    doctor_id: UUID
    starts_at: datetime
    reason: str | None = Field(default=None, max_length=500)
    auto_check_in: bool = True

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

    @model_validator(mode="after")
    def _exactly_one_patient(self) -> Self:
        if (self.patient_id is None) == (self.new_patient is None):
            raise ValueError("Provide either patient_id or new_patient")
        return self


class StaffPatientSearchRead(BaseModel):
    id: UUID
    full_name: str
    phone: str
    date_of_birth: date
    gender: Literal["male", "female", "other"]
    has_account: bool
