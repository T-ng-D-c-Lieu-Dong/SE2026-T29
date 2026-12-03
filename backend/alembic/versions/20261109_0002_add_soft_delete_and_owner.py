"""Add owner_id, is_deleted, deleted_at and update unique partial index.

Revision ID: 20261109_0002
Revises: 20261007_0001
Create Date: 2026-11-09
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261109_0002"
down_revision: str | None = "20261007_0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Add owner_id as nullable first.
    # To prevent accidental ownership takeover, legacy records receive a unique unguessable ID.
    op.add_column(
        "appointments",
        sa.Column(
            "owner_id",
            sa.String(length=100),
            nullable=True,
        ),
    )
    op.execute(
        "UPDATE appointments SET owner_id = 'legacy_' || replace(id::text, '-', '') "
        "WHERE owner_id IS NULL"
    )
    op.alter_column(
        "appointments",
        "owner_id",
        nullable=False,
        server_default=sa.text("'unassigned'"),
    )

    # 2. Add soft delete flags
    op.add_column(
        "appointments",
        sa.Column(
            "is_deleted",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )
    op.add_column(
        "appointments",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )

    # 3. Recreate partial unique index to exclude soft-deleted records
    op.drop_index("uq_appointments_active_starts_at", table_name="appointments")
    op.create_index(
        "uq_appointments_active_starts_at",
        "appointments",
        ["starts_at"],
        unique=True,
        postgresql_where=sa.text("status = 'booked' AND is_deleted = false"),
    )


def downgrade() -> None:
    # 0001 has no soft delete. Without is_deleted a soft-deleted booking would be active again,
    # and one whose slot was booked again would break the narrower unique index below.
    # Cancelled is the 0001 state that keeps the row but frees its slot.
    op.execute(
        "UPDATE appointments SET status = 'cancelled', cancelled_at = COALESCE(deleted_at, now()) "
        "WHERE is_deleted AND status = 'booked'"
    )
    op.drop_index("uq_appointments_active_starts_at", table_name="appointments")
    op.create_index(
        "uq_appointments_active_starts_at",
        "appointments",
        ["starts_at"],
        unique=True,
        postgresql_where=sa.text("status = 'booked'"),
    )
    op.drop_column("appointments", "deleted_at")
    op.drop_column("appointments", "is_deleted")
    op.drop_column("appointments", "owner_id")
