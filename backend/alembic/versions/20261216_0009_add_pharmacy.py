"""The clinic's pharmacy: medicines and the movements of their stock.

New tables only, so the release before it is unaffected (migration policy, E14). A medicine's
stock changes only with a movement, written in the same transaction.

Revision ID: 20261216_0009
Revises: 20261216_0008
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "20261216_0009"
down_revision: str | None = "20261216_0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "medicines",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("strength", sa.String(60), nullable=True),
        sa.Column("unit", sa.String(20), nullable=False),
        sa.Column("price", sa.Integer(), nullable=False),
        sa.Column("stock", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("low_stock_at", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint(
            "name",
            "strength",
            name="uq_medicines_name_strength",
            postgresql_nulls_not_distinct=True,
        ),
        sa.CheckConstraint("price >= 0", name="ck_medicines_price"),
        sa.CheckConstraint("stock >= 0", name="ck_medicines_stock"),
        sa.CheckConstraint("low_stock_at >= 0", name="ck_medicines_low_stock_at"),
    )
    op.create_table(
        "stock_movements",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "medicine_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("medicines.id", name="fk_stock_movements_medicine_id"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("stock_after", sa.Integer(), nullable=False),
        sa.Column("note", sa.String(200), nullable=True),
        sa.Column(
            "actor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", name="fk_stock_movements_actor_id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint(
            "kind IN ('import', 'dispense', 'adjust')", name="ck_stock_movements_kind"
        ),
        sa.CheckConstraint("quantity <> 0", name="ck_stock_movements_quantity"),
        sa.CheckConstraint("stock_after >= 0", name="ck_stock_movements_stock_after"),
    )
    op.create_index(
        "ix_stock_movements_medicine_id_created_at",
        "stock_movements",
        ["medicine_id", "created_at"],
    )
    op.create_index("ix_stock_movements_created_at", "stock_movements", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_stock_movements_created_at", table_name="stock_movements")
    op.drop_index("ix_stock_movements_medicine_id_created_at", table_name="stock_movements")
    op.drop_table("stock_movements")
    op.drop_table("medicines")
