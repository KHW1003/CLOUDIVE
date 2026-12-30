"""원인 조사에 다른 원인이 아닌 이유와 근거의 숫자를 더한다 (DB 설계서 4.4)

Revision ID: 0003
Revises: 0002
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("investigations", sa.Column("other_causes", postgresql.JSONB(), nullable=True))
    op.add_column("investigation_evidence", sa.Column("value", sa.Text(), nullable=False))


def downgrade() -> None:
    op.drop_column("investigation_evidence", "value")
    op.drop_column("investigations", "other_causes")
