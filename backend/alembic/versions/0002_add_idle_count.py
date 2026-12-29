"""탐지 결과에 묶인 리소스 수를 더한다 (DB 설계서 B-6)

Revision ID: 0002
Revises: 0001
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("detection_results", sa.Column("idle_count", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("detection_results", "idle_count")
