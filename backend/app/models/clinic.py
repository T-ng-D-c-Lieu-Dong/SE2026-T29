from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

# Bookings made before the clinic had doctors, and bookings from internal tools that assert an
# identity with X-User-Id, belong to this doctor. It is inactive, so patients never see it.
DEFAULT_SPECIALTY_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")
DEFAULT_DOCTOR_ID = uuid.UUID("00000000-0000-4000-8000-000000000002")


class Specialty(Base):
    __tablename__ = "specialties"
    __table_args__ = (UniqueConstraint("code", name="uq_specialties_code"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Room(Base):
    """A room in the clinic where a doctor sees patients. A closed room takes no new doctors;
    one that has doctors is closed rather than deleted."""

    __tablename__ = "rooms"
    __table_args__ = (
        UniqueConstraint("code", name="uq_rooms_code"),
        CheckConstraint("floor BETWEEN -5 AND 200", name="ck_rooms_floor"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str | None] = mapped_column(String(100))
    floor: Mapped[int | None] = mapped_column(SmallInteger)
    specialty_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("specialties.id", name="fk_rooms_specialty_id")
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Doctor(Base):
    __tablename__ = "doctors"
    __table_args__ = (
        CheckConstraint("slot_minutes BETWEEN 5 AND 240", name="ck_doctors_slot_minutes"),
        CheckConstraint("consultation_fee >= 0", name="ck_doctors_consultation_fee"),
        CheckConstraint(
            "experience_years IS NULL OR experience_years BETWEEN 0 AND 80",
            name="ck_doctors_experience_years",
        ),
        UniqueConstraint("user_id", name="uq_doctors_user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    specialty_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("specialties.id"), nullable=False
    )
    # The staff account a doctor signs in with; a doctor may exist before the account does.
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    full_name: Mapped[str] = mapped_column(String(100), nullable=False)
    title: Mapped[str | None] = mapped_column(String(60))
    # The room's code, kept in step with room_id: what patients and staff see, and what the
    # release before rooms reads.
    room: Mapped[str | None] = mapped_column(String(60))
    room_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("rooms.id", name="fk_doctors_room_id"), index=True
    )
    slot_minutes: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=30, server_default=text("30")
    )
    consultation_fee: Mapped[int] = mapped_column(
        Integer, nullable=False, default=250000, server_default=text("250000")
    )
    experience_years: Mapped[int | None] = mapped_column(SmallInteger)
    bio: Mapped[str | None] = mapped_column(Text)
    languages: Mapped[str | None] = mapped_column(String(120))
    accepts_insurance: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    # Set when the administrator removed a doctor who had visits: kept for those visits, out
    # of every list. A doctor who never had one is deleted instead.
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class DoctorSchedule(Base):
    """One block of weekly working hours, in minutes from local midnight (Asia/Ho_Chi_Minh)."""

    __tablename__ = "doctor_schedules"
    __table_args__ = (
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_doctor_schedules_weekday"),
        CheckConstraint(
            "start_minute >= 0 AND start_minute < end_minute AND end_minute <= 1440",
            name="ck_doctor_schedules_minutes",
        ),
        UniqueConstraint("doctor_id", "weekday", "start_minute", name="uq_doctor_schedules_start"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doctor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("doctors.id", ondelete="CASCADE"), nullable=False
    )
    # Monday is 0, as in date.weekday().
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    start_minute: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    end_minute: Mapped[int] = mapped_column(SmallInteger, nullable=False)


class DoctorTimeOff(Base):
    __tablename__ = "doctor_time_off"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="ck_doctor_time_off_range"),
        Index("ix_doctor_time_off_doctor_starts_at", "doctor_id", "starts_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doctor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("doctors.id", ondelete="CASCADE"), nullable=False
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
