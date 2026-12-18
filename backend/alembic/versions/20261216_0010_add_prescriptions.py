"""Prescriptions: one per finished visit, its lines, and the stock movements that hand it out.

New tables, and a new nullable column on stock_movements that the release before it never
writes, so that release is unaffected (migration policy, E14).

Revision ID: 20261216_0010
Revises: 20261216_0009
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "20261216_0010"
down_revision: str | None = "20261216_0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "prescriptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "appointment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("appointments.id", name="fk_prescriptions_appointment_id"),
            nullable=False,
        ),
        sa.Column(
            "doctor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("doctors.id", name="fk_prescriptions_doctor_id"),
            nullable=False,
        ),
        sa.Column("diagnosis", sa.String(500), nullable=False),
        sa.Column("advice", sa.String(1000), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default=sa.text("'pending'")),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("dispensed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "dispensed_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", name="fk_prescriptions_dispensed_by", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.UniqueConstraint("appointment_id", name="uq_prescriptions_appointment_id"),
        sa.CheckConstraint("status IN ('pending', 'dispensed')", name="ck_prescriptions_status"),
    )
    op.create_index("ix_prescriptions_status_created_at", "prescriptions", ["status", "created_at"])
    op.create_table(
        "prescription_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "prescription_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "prescriptions.id",
                name="fk_prescription_items_prescription_id",
                ondelete="CASCADE",
            ),
            nullable=False,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column(
            "medicine_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("medicines.id", name="fk_prescription_items_medicine_id"),
            nullable=False,
        ),
        sa.Column("medicine_name", sa.String(120), nullable=False),
        sa.Column("strength", sa.String(60), nullable=True),
        sa.Column("unit", sa.String(20), nullable=False),
        sa.Column("unit_price", sa.Integer(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("usage", sa.String(200), nullable=True),
        sa.Column("days", sa.SmallInteger(), nullable=True),
        sa.UniqueConstraint(
            "prescription_id", "medicine_id", name="uq_prescription_items_medicine"
        ),
        sa.CheckConstraint("quantity > 0", name="ck_prescription_items_quantity"),
        sa.CheckConstraint("unit_price >= 0", name="ck_prescription_items_unit_price"),
        sa.CheckConstraint("days BETWEEN 1 AND 365", name="ck_prescription_items_days"),
    )
    op.add_column(
        "stock_movements",
        sa.Column(
            "prescription_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("prescriptions.id", name="fk_stock_movements_prescription_id"),
            nullable=True,
        ),
    )
    op.create_index("ix_stock_movements_prescription_id", "stock_movements", ["prescription_id"])


def downgrade() -> None:
    op.drop_index("ix_stock_movements_prescription_id", table_name="stock_movements")
    op.drop_column("stock_movements", "prescription_id")
    op.drop_table("prescription_items")
    op.drop_index("ix_prescriptions_status_created_at", table_name="prescriptions")
    op.drop_table("prescriptions")
