from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
Role = Literal["patient", "receptionist", "doctor", "admin"]


class RegisterRequest(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=100)
    phone: str = Field(min_length=8, max_length=20, pattern=r"^\+?[0-9][0-9 .-]{6,18}[0-9]$")
    date_of_birth: date
    gender: Literal["male", "female", "other"]

    @field_validator("full_name")
    @classmethod
    def _full_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("must not be blank")
        return normalized

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        # Keep the leading + and the digits only.
        return ("+" if value.startswith("+") else "") + "".join(ch for ch in value if ch.isdigit())

    @field_validator("date_of_birth")
    @classmethod
    def _date_of_birth(cls, value: date) -> date:
        if not date(1900, 1, 1) <= value <= date.today():
            raise ValueError("must be between 1900-01-01 and today")
        return value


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
