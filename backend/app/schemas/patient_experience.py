from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.auth import PHONE_PATTERN, _normalize_full_name, _normalize_phone, _validate_dob
from app.schemas.clinic import DoctorRead, VisitSlotRead
from app.schemas.visits import BookingSource, VisitDoctor, VisitStatus

FamilyRelationshipLiteral = Literal["parent", "child", "spouse", "sibling", "other"]
WaitlistPeriodLiteral = Literal["any", "morning", "afternoon"]
WaitlistStatusLiteral = Literal["active", "notified", "cancelled"]
DirectorySortLiteral = Literal["soonest", "rating", "fee_asc", "fee_desc", "experience"]


class ReviewTagCount(BaseModel):
    tag: str
    count: int


class DoctorDirectoryItem(DoctorRead):
    avg_rating: float | None = None
    review_count: int = 0
    top_tags: list[str] = Field(default_factory=list)
    next_available_slot: datetime | None = None
    next_available_date: date | None = None
    upcoming_slots: list[VisitSlotRead] = Field(default_factory=list)
    available_slots_today: int = 0


class DoctorReviewCreate(BaseModel):
    rating: int = Field(ge=1, le=5)
    tags: list[str] = Field(default_factory=list, max_length=6)
    comment: str | None = Field(default=None, max_length=500)

    @field_validator("tags")
    @classmethod
    def _clean_tags(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw in value:
            tag = raw.strip()[:40]
            if tag and tag not in seen:
                cleaned.append(tag)
                seen.add(tag)
        return cleaned

    @field_validator("comment")
    @classmethod
    def _clean_comment(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class DoctorReviewRead(BaseModel):
    id: UUID
    appointment_id: UUID
    doctor_id: UUID
    reviewer_name: str
    rating: int
    tags: list[str] = Field(default_factory=list)
    comment: str | None = None
    created_at: datetime


class DoctorReviewSummary(BaseModel):
    avg_rating: float | None = None
    review_count: int = 0
    rating_breakdown: dict[int, int] = Field(default_factory=dict)
    tag_counts: list[ReviewTagCount] = Field(default_factory=list)
    items: list[DoctorReviewRead] = Field(default_factory=list)


class DoctorDetailRead(BaseModel):
    doctor: DoctorDirectoryItem
    reviews: DoctorReviewSummary


class FamilyMemberCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=100)
    date_of_birth: date
    gender: Literal["male", "female", "other"]
    phone: str = Field(min_length=8, max_length=20, pattern=PHONE_PATTERN)
    relationship: FamilyRelationshipLiteral = "other"
    allergies: str | None = Field(default=None, max_length=500)
    chronic_conditions: str | None = Field(default=None, max_length=500)

    @field_validator("full_name")
    @classmethod
    def _name(cls, value: str) -> str:
        return _normalize_full_name(value)

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return _normalize_phone(value)

    @field_validator("date_of_birth")
    @classmethod
    def _dob(cls, value: date) -> date:
        return _validate_dob(value)

    @field_validator("allergies", "chronic_conditions")
    @classmethod
    def _opt_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class FamilyMemberUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=100)
    date_of_birth: date | None = None
    gender: Literal["male", "female", "other"] | None = None
    phone: str | None = Field(default=None, min_length=8, max_length=20, pattern=PHONE_PATTERN)
    relationship: FamilyRelationshipLiteral | None = None
    allergies: str | None = Field(default=None, max_length=500)
    chronic_conditions: str | None = Field(default=None, max_length=500)

    @field_validator("full_name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return _normalize_full_name(value) if value is not None else None

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return _normalize_phone(value) if value is not None else None

    @field_validator("date_of_birth")
    @classmethod
    def _dob(cls, value: date | None) -> date | None:
        return _validate_dob(value) if value is not None else None

    @field_validator("allergies", "chronic_conditions")
    @classmethod
    def _opt_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class FamilyMemberRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    full_name: str
    date_of_birth: date
    gender: Literal["male", "female", "other"]
    phone: str
    relationship: FamilyRelationshipLiteral
    allergies: str | None = None
    chronic_conditions: str | None = None
    created_at: datetime


class PublicVisitLookupRequest(BaseModel):
    booking_code: str = Field(min_length=4, max_length=16)
    phone: str = Field(min_length=8, max_length=24)

    @field_validator("booking_code")
    @classmethod
    def _code(cls, value: str) -> str:
        code = value.strip().upper()
        if not code:
            raise ValueError("booking_code must not be blank")
        return code

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        digits = "".join(ch for ch in value if ch.isdigit())
        if len(digits) < 8:
            raise ValueError("phone must have at least 8 digits")
        return digits


class PublicVisitLookupRead(BaseModel):
    booking_code: str
    starts_at: datetime
    ends_at: datetime | None = None
    status: VisitStatus
    doctor: VisitDoctor
    consultation_fee: int = 250000
    patient_name_masked: str
    booking_source: BookingSource = "online"
    queue_number: int | None = None
    queue_date: date | None = None
    current_queue_number: int | None = None
    ahead_in_queue: int | None = None
    estimated_wait_minutes: int | None = None


class WaitlistCreate(BaseModel):
    doctor_id: UUID
    desired_date: date
    period: WaitlistPeriodLiteral = "any"


class WaitlistRead(BaseModel):
    id: UUID
    doctor_id: UUID
    doctor_name: str
    doctor_title: str | None = None
    specialty_name: str
    desired_date: date
    period: WaitlistPeriodLiteral
    status: WaitlistStatusLiteral
    created_at: datetime
    notified_at: datetime | None = None
