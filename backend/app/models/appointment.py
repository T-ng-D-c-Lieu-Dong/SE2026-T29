from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.clinic import DEFAULT_DOCTOR_ID


class AppointmentStatus(StrEnum):
    BOOKED = "booked"
    CHECKED_IN = "checked_in"
    COMPLETED = "completed"
    NO_SHOW = "no_show"
    CANCELLED = "cancelled"


class CancelledBy(StrEnum):
    PATIENT = "patient"
    CLINIC = "clinic"


class Appointment(Base):
    __tablename__ = "appointments"
    __table_args__ = (
        CheckConstraint(
            "status IN ('booked', 'checked_in', 'completed', 'no_show', 'cancelled')",
            name="ck_appointments_status",
        ),
        CheckConstraint(
            "cancelled_by IS NULL OR cancelled_by IN ('patient', 'clinic')",
            name="ck_appointments_cancelled_by",
        ),
        # One active booking per doctor and start time. The name predates doctors: the release
        # before them maps a violation of this index to 409, so it must keep finding it.
        Index(
            "uq_appointments_active_starts_at",
            "doctor_id",
            "starts_at",
            unique=True,
            postgresql_where=text("status <> 'cancelled' AND is_deleted = false"),
        ),
        Index("ix_appointments_starts_at", "starts_at"),
        UniqueConstraint("booking_code", name="uq_appointments_booking_code"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    # For a patient's booking, the patient's name when they booked.
    customer_name: Mapped[str] = mapped_column(String(100), nullable=False)
    owner_id: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )
    # True for new upstream-asserted bookings; NOT proof of authentication.
    # Migration leaves all pre-existing rows disabled pending verified reassignment.
    owner_access_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("false")
    )
    doctor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("doctors.id"),
        nullable=False,
        default=DEFAULT_DOCTOR_ID,
        server_default=text(f"'{DEFAULT_DOCTOR_ID}'"),
    )
    patient_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("patients.id")
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Set for bookings with a doctor; the end of the slot as it was when the patient booked.
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reason: Mapped[str | None] = mapped_column(String(500))
    booking_code: Mapped[str | None] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=AppointmentStatus.BOOKED.value,
        server_default=text("'booked'"),
    )
    is_deleted: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    checked_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_by: Mapped[str | None] = mapped_column(String(16))
    # Why the clinic cancelled, when it said: the administrator's words or the time off's.
    cancel_reason: Mapped[str | None] = mapped_column(String(200))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


def is_clinic_visit(appointment: Appointment) -> bool:
    """Whether the appointment is with a doctor. Bookings from before doctors have the default."""
    return appointment.doctor_id is not None and appointment.doctor_id != DEFAULT_DOCTOR_ID
