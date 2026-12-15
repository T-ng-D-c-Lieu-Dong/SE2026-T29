"""Mark a doctor the administrator removed, so they leave every list but keep their visits.

A removed doctor who had visits stays in the table for those visits (patients still see who
saw them); ``removed_at`` takes them out of the administration page and the catalog. Expand
only: a nullable column the release before it never reads, so it keeps working (migration
policy, E14).

Revision ID: 20261215_0006
Revises: 20261213_0005
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261215_0006"
down_revision: str | None = "20261213_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("doctors", sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("doctors", "removed_at")
