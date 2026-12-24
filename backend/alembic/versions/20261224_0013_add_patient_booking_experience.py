"""Add doctor profile details, family profiles, verified doctor reviews, and slot waitlists.

Revision ID: 20261224_0013
Revises: 20261224_0012
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "20261224_0013"
down_revision: str | None = "20261224_0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Doctor profile enrichment
    op.add_column(
        "doctors",
        sa.Column(
            "consultation_fee",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("250000"),
        ),
    )
    op.add_column("doctors", sa.Column("experience_years", sa.SmallInteger(), nullable=True))
    op.add_column("doctors", sa.Column("bio", sa.Text(), nullable=True))
    op.add_column("doctors", sa.Column("languages", sa.String(120), nullable=True))
    op.add_column(
        "doctors",
        sa.Column(
            "accepts_insurance",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.add_column("doctors", sa.Column("avatar_url", sa.String(500), nullable=True))
    op.create_check_constraint(
        "ck_doctors_consultation_fee", "doctors", "consultation_fee >= 0"
    )
    op.create_check_constraint(
        "ck_doctors_experience_years",
        "doctors",
        "experience_years IS NULL OR experience_years BETWEEN 0 AND 80",
    )

    # Managed family profiles on patients
    op.add_column(
        "patients",
        sa.Column(
            "managed_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", name="fk_patients_managed_by_user_id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    op.add_column("patients", sa.Column("relationship", sa.String(20), nullable=True))
    op.create_check_constraint(
        "ck_patients_relationship",
        "patients",
        "relationship IS NULL OR relationship IN "
        "('parent', 'child', 'spouse', 'sibling', 'other')",
    )
    op.create_index("ix_patients_managed_by_user_id", "patients", ["managed_by_user_id"])

    # Verified post-visit doctor reviews
    op.create_table(
        "doctor_reviews",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "appointment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "appointments.id", name="fk_doctor_reviews_appointment_id", ondelete="CASCADE"
            ),
            nullable=False,
        ),
        sa.Column(
            "doctor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("doctors.id", name="fk_doctor_reviews_doctor_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "patient_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "patients.id", name="fk_doctor_reviews_patient_id", ondelete="SET NULL"
            ),
            nullable=True,
        ),
        sa.Column("rating", sa.SmallInteger(), nullable=False),
        sa.Column(
            "tags",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("comment", sa.String(500), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint("rating BETWEEN 1 AND 5", name="ck_doctor_reviews_rating"),
        sa.UniqueConstraint("appointment_id", name="uq_doctor_reviews_appointment_id"),
    )
    op.create_index(
        "ix_doctor_reviews_doctor_created",
        "doctor_reviews",
        ["doctor_id", "created_at"],
    )

    # Cancellation waitlist alerts
    op.create_table(
        "slot_waitlists",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "doctor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("doctors.id", name="fk_slot_waitlists_doctor_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", name="fk_slot_waitlists_user_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("desired_date", sa.Date(), nullable=False),
        sa.Column(
            "period", sa.String(16), nullable=False, server_default=sa.text("'any'")
        ),
        sa.Column(
            "status", sa.String(16), nullable=False, server_default=sa.text("'active'")
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "period IN ('any', 'morning', 'afternoon')", name="ck_slot_waitlists_period"
        ),
        sa.CheckConstraint(
            "status IN ('active', 'notified', 'cancelled')", name="ck_slot_waitlists_status"
        ),
    )
    op.create_index(
        "ix_slot_waitlists_doctor_date_status",
        "slot_waitlists",
        ["doctor_id", "desired_date", "status"],
    )
    op.create_index("ix_slot_waitlists_user_status", "slot_waitlists", ["user_id", "status"])


def downgrade() -> None:
    op.drop_index("ix_slot_waitlists_user_status", table_name="slot_waitlists")
    op.drop_index("ix_slot_waitlists_doctor_date_status", table_name="slot_waitlists")
    op.drop_table("slot_waitlists")

    op.drop_index("ix_doctor_reviews_doctor_created", table_name="doctor_reviews")
    op.drop_table("doctor_reviews")

    op.drop_index("ix_patients_managed_by_user_id", table_name="patients")
    op.drop_constraint("ck_patients_relationship", "patients", type_="check")
    op.drop_column("patients", "relationship")
    op.drop_column("patients", "managed_by_user_id")

    op.drop_constraint("ck_doctors_experience_years", "doctors", type_="check")
    op.drop_constraint("ck_doctors_consultation_fee", "doctors", type_="check")
    op.drop_column("doctors", "avatar_url")
    op.drop_column("doctors", "accepts_insurance")
    op.drop_column("doctors", "languages")
    op.drop_column("doctors", "bio")
    op.drop_column("doctors", "experience_years")
    op.drop_column("doctors", "consultation_fee")
