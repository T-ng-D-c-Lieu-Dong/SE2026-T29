from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, Field, field_validator

from app.schemas.clinic import DoctorRead, TimeOffRead


class DoctorScheduleOverview(BaseModel):
    doctor: DoctorRead
    time_off: list[TimeOffRead]


class FollowUpCreate(BaseModel):
    starts_at: datetime
    reason: str | None = Field(default="Tái khám", max_length=500)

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


class DoctorDailyStat(BaseModel):
    date: date
    total: int
    completed: int
    no_show: int
    cancelled: int


class DoctorStatsRead(BaseModel):
    days: int
    total_visits: int
    completed: int
    no_show: int
    cancelled: int
    booked: int
    checked_in: int
    in_progress: int
    completion_rate: float
    no_show_rate: float
    today_total: int
    today_completed: int
    today_waiting: int
    daily: list[DoctorDailyStat]
