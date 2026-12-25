from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from app.services.scheduling import WorkingHours, format_clock, parse_clock

CLOCK_PATTERN = r"^\d{2}:\d{2}$"


def _strip_required(value: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise ValueError("must not be blank")
    return normalized


def _strip_optional(value: str | None) -> str | None:
    if value is None:
        return None
    return value.strip() or None


def _require_offset(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("must include a UTC offset")
    return value


def _reject_nulls(model: BaseModel, fields: tuple[str, ...]) -> None:
    for field in fields:
        if field in model.model_fields_set and getattr(model, field) is None:
            raise ValueError(f"{field} cannot be null")


Name = Annotated[str, Field(min_length=1, max_length=100), AfterValidator(_strip_required)]
ShortText = Annotated[str | None, Field(max_length=60), AfterValidator(_strip_optional)]
AwareDatetime = Annotated[datetime, AfterValidator(_require_offset)]


class WorkingHoursBlock(BaseModel):
    """Weekly working hours in local time; weekday 0 is Monday, end may be "24:00"."""

    weekday: int = Field(ge=0, le=6)
    start: str = Field(pattern=CLOCK_PATTERN, examples=["07:30"])
    end: str = Field(pattern=CLOCK_PATTERN, examples=["11:30"])

    def to_hours(self) -> WorkingHours:
        return WorkingHours(
            self.weekday, parse_clock(self.start), parse_clock(self.end, end_of_day=True)
        )

    @classmethod
    def from_hours(cls, hours: WorkingHours) -> WorkingHoursBlock:
        return cls(
            weekday=hours.weekday,
            start=format_clock(hours.start_minute),
            end=format_clock(hours.end_minute),
        )


class SpecialtyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str | None = None
    is_active: bool


class SpecialtyCreate(BaseModel):
    code: str = Field(pattern=r"^[a-z0-9-]{2,40}$", examples=["tim-mach"])
    name: Name
    description: Annotated[str | None, Field(max_length=500), AfterValidator(_strip_optional)] = (
        None
    )


class SpecialtyUpdate(BaseModel):
    name: Name | None = None
    description: Annotated[str | None, Field(max_length=500), AfterValidator(_strip_optional)] = (
        None
    )
    is_active: bool | None = None

    @model_validator(mode="after")
    def _not_null(self) -> Self:
        _reject_nulls(self, ("name", "is_active"))
        return self


class SpecialtyBrief(BaseModel):
    id: UUID
    name: str


RoomCode = Annotated[str, Field(min_length=1, max_length=40), AfterValidator(_strip_required)]
RoomName = Annotated[str | None, Field(max_length=100), AfterValidator(_strip_optional)]
Floor = Annotated[int | None, Field(ge=-5, le=200)]


class RoomRead(BaseModel):
    id: UUID
    code: str
    name: str | None = None
    floor: int | None = None
    specialty: SpecialtyBrief | None = None
    # False once closed: it takes no new doctors.
    is_active: bool
    # Doctors at the clinic who see patients in it.
    doctors: int


class RoomCreate(BaseModel):
    code: RoomCode = Field(examples=["P.101"])
    name: RoomName = None
    floor: Floor = None
    specialty_id: UUID | None = None


class RoomUpdate(BaseModel):
    code: RoomCode | None = None
    name: RoomName = None
    floor: Floor = None
    specialty_id: UUID | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _not_null(self) -> Self:
        _reject_nulls(self, ("code", "is_active"))
        return self


class DoctorRead(BaseModel):
    id: UUID
    full_name: str
    title: str | None = None
    # The room's code, as patients see it; room_id is the room it comes from.
    room: str | None = None
    room_id: UUID | None = None
    slot_minutes: int
    consultation_fee: int = 250000
    experience_years: int | None = None
    bio: str | None = None
    languages: str | None = None
    accepts_insurance: bool = True
    avatar_url: str | None = None
    is_active: bool
    has_account: bool
    specialty: SpecialtyBrief
    working_hours: list[WorkingHoursBlock]


EmailAddress = Annotated[str, Field(max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
NewPassword = Annotated[str, Field(min_length=8, max_length=128)]


class DoctorAccountCreate(BaseModel):
    """The account a new doctor signs in with to receive their visits."""

    email: EmailAddress
    password: NewPassword


class DoctorCreate(BaseModel):
    specialty_id: UUID
    full_name: Name
    title: ShortText = None
    # One of the clinic's open rooms (GET /api/admin/rooms), or none yet.
    room_id: UUID | None = None
    slot_minutes: int = Field(default=30, ge=5, le=240)
    consultation_fee: int = Field(default=250000, ge=0, le=50_000_000)
    experience_years: int | None = Field(default=None, ge=0, le=80)
    bio: Annotated[str | None, Field(max_length=2000), AfterValidator(_strip_optional)] = None
    languages: Annotated[str | None, Field(max_length=120), AfterValidator(_strip_optional)] = None
    accepts_insurance: bool = True
    avatar_url: Annotated[str | None, Field(max_length=500), AfterValidator(_strip_optional)] = None
    # Left out, the doctor gets the clinic's hours (DEFAULT_WORKING_HOURS).
    working_hours: list[WorkingHoursBlock] | None = Field(default=None, max_length=50)
    account: DoctorAccountCreate


class DoctorCreated(DoctorRead):
    account_email: str


class DoctorRemoved(BaseModel):
    """A doctor removed with their account; ``cancelled_visits`` booked visits from now on
    were cancelled for the clinic."""

    id: UUID
    full_name: str
    cancelled_visits: int


class DoctorUpdate(BaseModel):
    specialty_id: UUID | None = None
    full_name: Name | None = None
    title: ShortText = None
    # Another open room, or null for none; a doctor keeps a room that has since closed.
    room_id: UUID | None = None
    slot_minutes: int | None = Field(default=None, ge=5, le=240)
    consultation_fee: int | None = Field(default=None, ge=0, le=50_000_000)
    experience_years: int | None = Field(default=None, ge=0, le=80)
    bio: Annotated[str | None, Field(max_length=2000), AfterValidator(_strip_optional)] = None
    languages: Annotated[str | None, Field(max_length=120), AfterValidator(_strip_optional)] = None
    accepts_insurance: bool | None = None
    avatar_url: Annotated[str | None, Field(max_length=500), AfterValidator(_strip_optional)] = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _not_null(self) -> Self:
        _reject_nulls(
            self,
            (
                "specialty_id",
                "full_name",
                "slot_minutes",
                "consultation_fee",
                "accepts_insurance",
                "is_active",
            ),
        )
        return self


class WorkingHoursUpdate(BaseModel):
    working_hours: list[WorkingHoursBlock] = Field(max_length=50)


class VisitSlotRead(BaseModel):
    starts_at: datetime
    ends_at: datetime


class AvailableDayRead(BaseModel):
    date: date
    available_slots: int


class TimeOffCreate(BaseModel):
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    reason: Annotated[str | None, Field(max_length=200), AfterValidator(_strip_optional)] = None


class TimeOffRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    doctor_id: UUID
    starts_at: datetime
    ends_at: datetime
    reason: str | None = None


class TimeOffCreated(TimeOffRead):
    cancelled_visits: int


StaffRole = Literal["receptionist", "doctor", "admin"]


class StaffRead(BaseModel):
    id: UUID
    email: str
    full_name: str
    role: StaffRole
    is_active: bool
    doctor_id: UUID | None = None
