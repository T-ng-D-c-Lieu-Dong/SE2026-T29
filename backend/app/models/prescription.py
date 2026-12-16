"""Prescriptions: what a doctor prescribes after a visit, and what the pharmacy hands out."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class PrescriptionStatus(StrEnum):
    # Written; the doctor may still change it.
    PENDING = "pending"
    # Handed out: the stock went down, and the prescription no longer changes.
    DISPENSED = "dispensed"


class Prescription(Base):
    """The prescription of one finished visit. Its lines keep the medicine's name, strength,
    unit and price as they were, so it reads the same after the catalog changes."""

    __tablename__ = "prescriptions"
    __table_args__ = (
        UniqueConstraint("appointment_id", name="uq_prescriptions_appointment_id"),
        CheckConstraint("status IN ('pending', 'dispensed')", name="ck_prescriptions_status"),
        Index("ix_prescriptions_status_created_at", "status", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    appointment_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("appointments.id", name="fk_prescriptions_appointment_id"),
        nullable=False,
    )
    doctor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("doctors.id", name="fk_prescriptions_doctor_id"),
        nullable=False,
    )
    diagnosis: Mapped[str] = mapped_column(String(500), nullable=False)
    # What the patient should do besides the medicines.
    advice: Mapped[str | None] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=PrescriptionStatus.PENDING.value,
        server_default=text("'pending'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    dispensed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Who handed it out; kept as null when that account is later deleted.
    dispensed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", name="fk_prescriptions_dispensed_by", ondelete="SET NULL"),
    )


class PrescriptionItem(Base):
    """One medicine on a prescription: how many units, how to take them and for how long."""

    __tablename__ = "prescription_items"
    __table_args__ = (
        UniqueConstraint("prescription_id", "medicine_id", name="uq_prescription_items_medicine"),
        CheckConstraint("quantity > 0", name="ck_prescription_items_quantity"),
        CheckConstraint("unit_price >= 0", name="ck_prescription_items_unit_price"),
        CheckConstraint("days BETWEEN 1 AND 365", name="ck_prescription_items_days"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    prescription_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "prescriptions.id", name="fk_prescription_items_prescription_id", ondelete="CASCADE"
        ),
        nullable=False,
    )
    # Its place on the prescription, from 0.
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    medicine_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("medicines.id", name="fk_prescription_items_medicine_id"),
        nullable=False,
    )
    # The medicine as it was when prescribed.
    medicine_name: Mapped[str] = mapped_column(String(120), nullable=False)
    strength: Mapped[str | None] = mapped_column(String(60))
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    unit_price: Mapped[int] = mapped_column(Integer, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    # How to take it, such as "Uống 1 viên sau ăn, ngày 2 lần".
    usage: Mapped[str | None] = mapped_column(String(200))
    days: Mapped[int | None] = mapped_column(SmallInteger)
