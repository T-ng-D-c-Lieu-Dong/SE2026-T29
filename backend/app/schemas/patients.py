"""The administration page's patients: the list with each one's visits, and one patient's
profile with their visit history."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.schemas.visits import StaffVisitRead


class AdminPatientRead(BaseModel):
    id: UUID
    full_name: str
    date_of_birth: date
    gender: Literal["male", "female", "other"]
    phone: str
    email: str
    # False while the account is locked: the patient cannot sign in.
    is_active: bool
    created_at: datetime
    # Visits with a doctor, booked or had, cancelled ones included.
    visits: int
    # When the last visit the patient was seen at started; None before the first.
    last_visit_at: datetime | None = None


class AdminPatientList(BaseModel):
    items: list[AdminPatientRead]
    total: int
    limit: int
    offset: int


class AdminPatientDetail(AdminPatientRead):
    # Newest first, at most 200.
    history: list[StaffVisitRead]
