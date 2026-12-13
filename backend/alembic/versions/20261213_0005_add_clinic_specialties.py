"""Add the clinic's specialties, so every environment has the ones production has.

The administration page no longer adds specialties, so a new database gets them here. Data
only: the schema does not change, so the release before it keeps working (migration policy,
E14). A specialty whose code is already there (production added these with seed-demo, and an
administrator may have changed one since) is left as it is.

Revision ID: 20261213_0005
Revises: 20261210_0004
Create Date: 2026-12-13
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261213_0005"
down_revision: str | None = "20261210_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (code, name, description), as on production on 2026-12-13.
SPECIALTIES: list[tuple[str, str, str]] = [
    ("noi-tong-quat", "Nội tổng quát", "Khám và theo dõi các bệnh nội khoa thường gặp"),
    ("tim-mach", "Tim mạch", "Tăng huyết áp, rối loạn nhịp tim, bệnh mạch vành"),
    ("nhi-khoa", "Nhi khoa", "Khám sức khoẻ và các bệnh thường gặp ở trẻ em"),
    ("da-lieu", "Da liễu", "Bệnh về da, tóc và móng"),
    ("tai-mui-hong", "Tai Mũi Họng", "Viêm xoang, viêm họng, nghe kém"),
]


def upgrade() -> None:
    insert = sa.text(
        "INSERT INTO specialties (id, code, name, description) "
        "VALUES (gen_random_uuid(), :code, :name, :description) "
        "ON CONFLICT (code) DO NOTHING"
    )
    for code, name, description in SPECIALTIES:
        op.execute(insert.bindparams(code=code, name=name, description=description))


def downgrade() -> None:
    """Keep the specialties: doctors may use them, and on production they predate this."""
