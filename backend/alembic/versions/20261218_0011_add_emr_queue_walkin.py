"""Add in_progress status, queue fields, walk-in support, clinical profile, and medical_records.

Revision ID: 20261218_0011
Revises: 20261216_0010
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "20261218_0011"
down_revision: str | None = "20261216_0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("ck_appointments_status", "appointments", type_="check")
    op.create_check_constraint(
        "ck_appointments_status",
        "appointments",
        "status IN ('booked', 'checked_in', 'in_progress', 'completed', 'no_show', 'cancelled')",
    )

    op.alter_column("appointments", "owner_id", existing_type=sa.String(100), nullable=True)
    op.add_column(
        "appointments", sa.Column("started_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("appointments", sa.Column("queue_number", sa.Integer(), nullable=True))
    op.add_column("appointments", sa.Column("queue_date", sa.Date(), nullable=True))
    op.add_column(
        "appointments",
        sa.Column(
            "booking_source",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'online'"),
        ),
    )
    op.create_check_constraint(
        "ck_appointments_booking_source",
        "appointments",
        "booking_source IN ('online', 'walk_in')",
    )
    op.create_unique_constraint(
        "uq_appointment_doctor_queue_day",
        "appointments",
        ["doctor_id", "queue_date", "queue_number"],
    )
    op.create_index(
        "ix_appointments_doctor_status_starts_at",
        "appointments",
        ["doctor_id", "status", "starts_at"],
    )
    op.create_index("ix_appointments_status_ends_at", "appointments", ["status", "ends_at"])

    op.alter_column(
        "patients", "user_id", existing_type=postgresql.UUID(as_uuid=True), nullable=True
    )
    op.add_column("patients", sa.Column("allergies", sa.Text(), nullable=True))
    op.add_column("patients", sa.Column("chronic_conditions", sa.Text(), nullable=True))
    op.create_index("ix_patients_phone", "patients", ["phone"])

    op.create_table(
        "medical_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "appointment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "appointments.id",
                name="fk_medical_records_appointment_id",
                ondelete="CASCADE",
            ),
            nullable=False,
        ),
        sa.Column(
            "doctor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("doctors.id", name="fk_medical_records_doctor_id"),
            nullable=False,
        ),
        sa.Column(
            "patient_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("patients.id", name="fk_medical_records_patient_id"),
            nullable=False,
        ),
        sa.Column("chief_complaint", sa.Text(), nullable=True),
        sa.Column("vitals", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("clinical_notes", sa.Text(), nullable=True),
        sa.Column("diagnosis", sa.Text(), nullable=True),
        sa.Column("treatment_plan", sa.Text(), nullable=True),
        sa.Column("follow_up_date", sa.Date(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("appointment_id", name="uq_medical_records_appointment_id"),
    )


def downgrade() -> None:
    op.drop_table("medical_records")

    op.drop_index("ix_patients_phone", table_name="patients")
    op.drop_column("patients", "chronic_conditions")
    op.drop_column("patients", "allergies")
    op.alter_column(
        "patients", "user_id", existing_type=postgresql.UUID(as_uuid=True), nullable=False
    )

    op.drop_index("ix_appointments_status_ends_at", table_name="appointments")
    op.drop_index("ix_appointments_doctor_status_starts_at", table_name="appointments")
    op.drop_constraint("uq_appointment_doctor_queue_day", "appointments", type_="unique")
    op.drop_constraint("ck_appointments_booking_source", "appointments", type_="check")
    op.drop_column("appointments", "booking_source")
    op.drop_column("appointments", "queue_date")
    op.drop_column("appointments", "queue_number")
    op.drop_column("appointments", "started_at")
    op.alter_column("appointments", "owner_id", existing_type=sa.String(100), nullable=False)

    op.drop_constraint("ck_appointments_status", "appointments", type_="check")
    op.create_check_constraint(
        "ck_appointments_status",
        "appointments",
        "status IN ('booked', 'checked_in', 'completed', 'no_show', 'cancelled')",
    )
