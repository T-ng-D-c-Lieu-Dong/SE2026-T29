from __future__ import annotations

from datetime import date
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
PHONE_PATTERN = r"^\+?[0-9][0-9 .-]{6,18}[0-9]$"
Role = Literal["patient", "receptionist", "doctor", "admin"]


def _normalize_full_name(value: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise ValueError("must not be blank")
    return normalized


def _normalize_phone(value: str) -> str:
    # Keep the leading + and the digits only.
    return ("+" if value.startswith("+") else "") + "".join(ch for ch in value if ch.isdigit())


def _validate_dob(value: date) -> date:
    if not date(1900, 1, 1) <= value <= date.today():
        raise ValueError("must be between 1900-01-01 and today")
    return value


class RegisterRequest(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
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


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=100)
    phone: str | None = Field(default=None, min_length=8, max_length=20, pattern=PHONE_PATTERN)
    date_of_birth: date | None = None
    gender: Literal["male", "female", "other"] | None = None

    @field_validator("full_name")
    @classmethod
    def _full_name(cls, value: str | None) -> str | None:
        return _normalize_full_name(value) if value is not None else None

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return _normalize_phone(value) if value is not None else None

    @field_validator("date_of_birth")
    @classmethod
    def _date_of_birth(cls, value: date | None) -> date | None:
        return _validate_dob(value) if value is not None else None

    @model_validator(mode="after")
    def _reject_nulls(self) -> Self:
        for field in ("full_name", "phone", "date_of_birth", "gender"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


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
    title: str | None = None
    room: str | None = None


class MeRead(BaseModel):
    id: UUID
    email: str
    full_name: str
    role: Role
    patient: PatientRead | None = None
    doctor: AccountDoctor | None = None
