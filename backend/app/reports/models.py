"""월간 요약 표 (담당 목산)."""

from datetime import date
from typing import Any

from sqlalchemy import UniqueConstraint
from sqlalchemy.orm import Mapped

from app.common.db import Base, CreatedAt, link


class MonthlySummary(Base):
    __tablename__ = "monthly_summaries"
    __table_args__ = (UniqueConstraint("month", "version_no"),)

    # 그 달의 1일
    month: Mapped[date]
    version_no: Mapped[int]
    content: Mapped[str]
    numbers: Mapped[dict[str, Any]]
    llm_call_id: Mapped[int] = link("llm_calls.id")
    created_by: Mapped[int | None] = link("users.id")
    created_at: Mapped[CreatedAt]
