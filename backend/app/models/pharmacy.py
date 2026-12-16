"""The clinic's pharmacy: the medicines it keeps and every change to their stock."""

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
    Integer,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class StockMovementKind(StrEnum):
    # Stock received from a supplier.
    IMPORT = "import"
    # Handed to a patient on a prescription.
    DISPENSE = "dispense"
    # A count that found more or less than the books said.
    ADJUST = "adjust"


class Medicine(Base):
    """A medicine the clinic keeps: one strength of one drug, sold by a unit. Its stock only
    changes through a stock movement, so every change says who made it and why."""

    __tablename__ = "medicines"
    __table_args__ = (
        # Two medicines may share a name at different strengths, not the same strength twice;
        # a medicine without a strength counts once too.
        UniqueConstraint(
            "name",
            "strength",
            name="uq_medicines_name_strength",
            postgresql_nulls_not_distinct=True,
        ),
        CheckConstraint("price >= 0", name="ck_medicines_price"),
        CheckConstraint("stock >= 0", name="ck_medicines_stock"),
        CheckConstraint("low_stock_at >= 0", name="ck_medicines_low_stock_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    # The amount of the drug in one unit, such as "500 mg".
    strength: Mapped[str | None] = mapped_column(String(60))
    # What is counted and sold: viên, chai, ống, gói.
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    # The price of one unit, in đồng.
    price: Mapped[int] = mapped_column(Integer, nullable=False)
    stock: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    # At or below this many units the medicine is running low.
    low_stock_at: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    # False once the clinic stops keeping it: doctors no longer prescribe it.
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class StockMovement(Base):
    """One change to a medicine's stock: how many units came in (positive) or went out
    (negative), the stock it left, who made it and when."""

    __tablename__ = "stock_movements"
    __table_args__ = (
        CheckConstraint("kind IN ('import', 'dispense', 'adjust')", name="ck_stock_movements_kind"),
        CheckConstraint("quantity <> 0", name="ck_stock_movements_quantity"),
        CheckConstraint("stock_after >= 0", name="ck_stock_movements_stock_after"),
        Index("ix_stock_movements_medicine_id_created_at", "medicine_id", "created_at"),
        Index("ix_stock_movements_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    medicine_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("medicines.id", name="fk_stock_movements_medicine_id"),
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    stock_after: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str | None] = mapped_column(String(200))
    # The prescription a dispense handed out.
    prescription_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("prescriptions.id", name="fk_stock_movements_prescription_id"),
        index=True,
    )
    # Who made it; kept as null when that account is later deleted.
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", name="fk_stock_movements_actor_id", ondelete="SET NULL"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
