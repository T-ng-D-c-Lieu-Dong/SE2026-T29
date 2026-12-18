"""The clinic's rooms, and the room each doctor sees patients in.

A room has a code (P.101), an optional name, floor and specialty, and can be closed. Doctors
point at one with ``room_id``; ``doctors.room`` stays and keeps the room's code, so the
release before it, which reads and writes that text, keeps working (migration policy, E14).
The rooms doctors already have as text become rooms here, once each.

Revision ID: 20261216_0008
Revises: 20261216_0007
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "20261216_0008"
down_revision: str | None = "20261216_0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rooms",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("name", sa.String(100), nullable=True),
        sa.Column("floor", sa.SmallInteger(), nullable=True),
        sa.Column(
            "specialty_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("specialties.id", name="fk_rooms_specialty_id"),
            nullable=True,
        ),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("code", name="uq_rooms_code"),
        sa.CheckConstraint("floor BETWEEN -5 AND 200", name="ck_rooms_floor"),
    )
    op.add_column(
        "doctors",
        sa.Column(
            "room_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("rooms.id", name="fk_doctors_room_id"),
            nullable=True,
        ),
    )
    op.create_index("ix_doctors_room_id", "doctors", ["room_id"])
    # One room for each room doctors have as text, then each doctor points at theirs.
    op.execute(
        """
        INSERT INTO rooms (id, code)
        SELECT gen_random_uuid(), code
        FROM (
            SELECT DISTINCT left(btrim(room), 40) AS code
            FROM doctors
            WHERE room IS NOT NULL AND btrim(room) <> ''
        ) AS named
        """
    )
    op.execute(
        """
        UPDATE doctors SET room_id = rooms.id
        FROM rooms
        WHERE doctors.room IS NOT NULL AND left(btrim(doctors.room), 40) = rooms.code
        """
    )


def downgrade() -> None:
    op.drop_index("ix_doctors_room_id", table_name="doctors")
    op.drop_column("doctors", "room_id")
    op.drop_table("rooms")
