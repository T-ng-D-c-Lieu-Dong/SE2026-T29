from __future__ import annotations

from datetime import date
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
Role = Literal["patient", "receptionist", "doctor", "admin"]
Gender = Literal["male", "female", "other"]


def _full_name(value: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise ValueError("must not be blank")
    return normalized


def _phone(value: str) -> str:
    # Keep the leading + and the digits only.
    return ("+" if value.startswith("+") else "") + "".join(ch for ch in value if ch.isdigit())


def _date_of_birth(value: date) -> date:
    if not date(1900, 1, 1) <= value <= date.today():
        raise ValueError("must be between 1900-01-01 and today")
    return value


# The patient record's fields, checked the same on sign-up and when the patient changes them.
FullName = Annotated[str, Field(min_length=1, max_length=100), AfterValidator(_full_name)]
Phone = Annotated[
    str,
    Field(min_length=8, max_length=20, pattern=r"^\+?[0-9][0-9 .-]{6,18}[0-9]$"),
    AfterValidator(_phone),
]
DateOfBirth = Annotated[date, AfterValidator(_date_of_birth)]
Password = Annotated[str, Field(min_length=8, max_length=128)]


class RegisterRequest(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    password: Password
    full_name: FullName
    phone: Phone
    date_of_birth: DateOfBirth
    gender: Gender


class ProfileUpdate(BaseModel):
    """A patient's own details. Only the fields sent change; the sign-in email never does."""

    model_config = ConfigDict(extra="forbid")

    full_name: FullName | None = None
    phone: Phone | None = None
    date_of_birth: DateOfBirth | None = None
    gender: Gender | None = None

    @model_validator(mode="after")
    def _some_change(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("send at least one field to change")
        for field in self.model_fields_set:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)


class PatientRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    full_name: str
    date_of_birth: date
    gender: Literal["male", "female", "other"]
    phone: str


class AccountDoctor(BaseModel):
    id: UUID
    full_name: str
    specialty_name: str


class MeRead(BaseModel):
    id: UUID
    email: str
    full_name: str
    role: Role
    patient: PatientRead | None = None
    doctor: AccountDoctor | None = None
