"""Keep why the clinic cancelled a visit, for the administration page and the patient.

The administrator may give a reason when cancelling a visit for the clinic, and time off passes
on its own. Expand only: a nullable column the release before it never reads, so it keeps
working (migration policy, E14).

Revision ID: 20261216_0007
Revises: 20261215_0006
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261216_0007"
down_revision: str | None = "20261215_0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("appointments", sa.Column("cancel_reason", sa.String(200), nullable=True))


def downgrade() -> None:
    op.drop_column("appointments", "cancel_reason")
