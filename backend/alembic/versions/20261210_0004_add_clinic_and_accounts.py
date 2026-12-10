"""Add the clinic (specialties, doctors, working hours, time off), accounts and visit fields.

Expand only, so the release before it keeps working on this schema (migration policy, E14):
- every new appointments column is nullable or has a server default. Old code inserts no
  doctor, so doctor_id defaults to an inactive doctor that holds the bookings made before.
- the unique index keeps its name and now covers (doctor_id, starts_at). For rows the old code
  writes, all with the default doctor, that is the same rule as before, so a double booking
  still raises the violation the old code maps to 409.
- the status check only grows.

Revision ID: 20261210_0004
Revises: 20261109_0003
Create Date: 2026-12-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "20261210_0004"
down_revision: str | None = "20261109_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Same values as app.models.clinic; copied so this revision does not change with the app code.
DEFAULT_SPECIALTY_ID = "00000000-0000-4000-8000-000000000001"
DEFAULT_DOCTOR_ID = "00000000-0000-4000-8000-000000000002"


def _created_at() -> sa.Column:
    return sa.Column(
        "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def upgrade() -> None:
    op.create_table(
        "specialties",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        _created_at(),
        sa.PrimaryKeyConstraint("id", name="pk_specialties"),
        sa.UniqueConstraint("code", name="uq_specialties_code"),
    )
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=100), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        _created_at(),
        sa.CheckConstraint(
            "role IN ('patient', 'receptionist', 'doctor', 'admin')", name="ck_users_role"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )
    op.create_table(
        "doctors",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specialty_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("full_name", sa.String(length=100), nullable=False),
        sa.Column("title", sa.String(length=60), nullable=True),
        sa.Column("room", sa.String(length=60), nullable=True),
        sa.Column("slot_minutes", sa.SmallInteger(), server_default=sa.text("30"), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        _created_at(),
        sa.CheckConstraint("slot_minutes BETWEEN 5 AND 240", name="ck_doctors_slot_minutes"),
        sa.ForeignKeyConstraint(
            ["specialty_id"], ["specialties.id"], name="fk_doctors_specialty_id"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_doctors_user_id"),
        sa.PrimaryKeyConstraint("id", name="pk_doctors"),
        sa.UniqueConstraint("user_id", name="uq_doctors_user_id"),
    )
    op.create_table(
        "doctor_schedules",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("doctor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("weekday", sa.SmallInteger(), nullable=False),
        sa.Column("start_minute", sa.SmallInteger(), nullable=False),
        sa.Column("end_minute", sa.SmallInteger(), nullable=False),
        sa.CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_doctor_schedules_weekday"),
        sa.CheckConstraint(
            "start_minute >= 0 AND start_minute < end_minute AND end_minute <= 1440",
            name="ck_doctor_schedules_minutes",
        ),
        sa.ForeignKeyConstraint(
            ["doctor_id"],
            ["doctors.id"],
            name="fk_doctor_schedules_doctor_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_doctor_schedules"),
        sa.UniqueConstraint(
            "doctor_id", "weekday", "start_minute", name="uq_doctor_schedules_start"
        ),
    )
    op.create_table(
        "doctor_time_off",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("doctor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reason", sa.String(length=200), nullable=True),
        _created_at(),
        sa.CheckConstraint("ends_at > starts_at", name="ck_doctor_time_off_range"),
        sa.ForeignKeyConstraint(
            ["doctor_id"],
            ["doctors.id"],
            name="fk_doctor_time_off_doctor_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_doctor_time_off"),
    )
    op.create_index(
        "ix_doctor_time_off_doctor_starts_at", "doctor_time_off", ["doctor_id", "starts_at"]
    )
    op.create_table(
        "patients",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("full_name", sa.String(length=100), nullable=False),
        sa.Column("date_of_birth", sa.Date(), nullable=False),
        sa.Column("gender", sa.String(length=8), nullable=False),
        sa.Column("phone", sa.String(length=20), nullable=False),
        _created_at(),
        sa.CheckConstraint("gender IN ('male', 'female', 'other')", name="ck_patients_gender"),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_patients_user_id", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_patients"),
        sa.UniqueConstraint("user_id", name="uq_patients_user_id"),
    )
    op.create_table(
        "user_sessions",
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        _created_at(),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_user_sessions_user_id", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("token_hash", name="pk_user_sessions"),
    )
    op.create_index("ix_user_sessions_user_id", "user_sessions", ["user_id"])

    op.execute(
        sa.text(
            "INSERT INTO specialties (id, code, name, description, is_active) "
            "VALUES (CAST(:id AS uuid), 'general', 'Lịch hẹn chung', "
            "'Lịch hẹn không gắn bác sĩ, có từ trước khi phòng khám có danh sách bác sĩ', false)"
        ).bindparams(id=DEFAULT_SPECIALTY_ID)
    )
    op.execute(
        sa.text(
            "INSERT INTO doctors (id, specialty_id, full_name, slot_minutes, is_active) "
            "VALUES (CAST(:id AS uuid), CAST(:specialty_id AS uuid), 'Lịch hẹn chung', 30, false)"
        ).bindparams(id=DEFAULT_DOCTOR_ID, specialty_id=DEFAULT_SPECIALTY_ID)
    )

    # A constant default fills the existing rows without rewriting the table.
    op.add_column(
        "appointments",
        sa.Column(
            "doctor_id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text(f"'{DEFAULT_DOCTOR_ID}'"),
            nullable=False,
        ),
    )
    op.create_foreign_key(
        "fk_appointments_doctor_id", "appointments", "doctors", ["doctor_id"], ["id"]
    )
    op.add_column(
        "appointments", sa.Column("patient_id", postgresql.UUID(as_uuid=True), nullable=True)
    )
    op.create_foreign_key(
        "fk_appointments_patient_id", "appointments", "patients", ["patient_id"], ["id"]
    )
    op.add_column("appointments", sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("appointments", sa.Column("reason", sa.String(length=500), nullable=True))
    op.add_column("appointments", sa.Column("booking_code", sa.String(length=12), nullable=True))
    op.create_unique_constraint("uq_appointments_booking_code", "appointments", ["booking_code"])
    op.add_column(
        "appointments", sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "appointments", sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("appointments", sa.Column("cancelled_by", sa.String(length=16), nullable=True))
    op.create_check_constraint(
        "ck_appointments_cancelled_by",
        "appointments",
        "cancelled_by IS NULL OR cancelled_by IN ('patient', 'clinic')",
    )

    op.drop_constraint("ck_appointments_status", "appointments", type_="check")
    op.create_check_constraint(
        "ck_appointments_status",
        "appointments",
        "status IN ('booked', 'checked_in', 'completed', 'no_show', 'cancelled')",
    )

    op.drop_index("uq_appointments_active_starts_at", table_name="appointments")
    op.create_index(
        "uq_appointments_active_starts_at",
        "appointments",
        ["doctor_id", "starts_at"],
        unique=True,
        postgresql_where=sa.text("status <> 'cancelled' AND is_deleted = false"),
    )


def downgrade() -> None:
    # Revision 20261109_0003 can hold neither a doctor nor the visit statuses. Dropping them
    # would lose bookings or let two of them share a start time, so refuse instead.
    clinic_rows = (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT count(*) FROM appointments "
                "WHERE doctor_id <> CAST(:doctor_id AS uuid) "
                "OR status NOT IN ('booked', 'cancelled')"
            ),
            {"doctor_id": DEFAULT_DOCTOR_ID},
        )
        .scalar_one()
    )
    if clinic_rows:
        raise RuntimeError(
            f"{clinic_rows} appointments have a doctor or a visit status that revision "
            "20261109_0003 cannot store; export and remove them before downgrading"
        )

    op.drop_index("uq_appointments_active_starts_at", table_name="appointments")
    op.create_index(
        "uq_appointments_active_starts_at",
        "appointments",
        ["starts_at"],
        unique=True,
        postgresql_where=sa.text("status = 'booked' AND is_deleted = false"),
    )
    op.drop_constraint("ck_appointments_status", "appointments", type_="check")
    op.create_check_constraint(
        "ck_appointments_status", "appointments", "status IN ('booked', 'cancelled')"
    )
    op.drop_constraint("ck_appointments_cancelled_by", "appointments", type_="check")
    op.drop_column("appointments", "cancelled_by")
    op.drop_column("appointments", "completed_at")
    op.drop_column("appointments", "checked_in_at")
    op.drop_constraint("uq_appointments_booking_code", "appointments", type_="unique")
    op.drop_column("appointments", "booking_code")
    op.drop_column("appointments", "reason")
    op.drop_column("appointments", "ends_at")
    op.drop_constraint("fk_appointments_patient_id", "appointments", type_="foreignkey")
    op.drop_column("appointments", "patient_id")
    op.drop_constraint("fk_appointments_doctor_id", "appointments", type_="foreignkey")
    op.drop_column("appointments", "doctor_id")

    op.drop_index("ix_user_sessions_user_id", table_name="user_sessions")
    op.drop_table("user_sessions")
    op.drop_table("patients")
    op.drop_index("ix_doctor_time_off_doctor_starts_at", table_name="doctor_time_off")
    op.drop_table("doctor_time_off")
    op.drop_table("doctor_schedules")
    op.drop_table("doctors")
    op.drop_table("users")
    op.drop_table("specialties")
