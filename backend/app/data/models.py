"""적재와 품질 점검 표 (담당 목산)."""

from datetime import datetime

from sqlalchemy import UniqueConstraint
from sqlalchemy.orm import Mapped

from app.common.codes import DataKind, RunStatus
from app.common.db import Base, CreatedAt, link, one_of


class LoadRun(Base):
    __tablename__ = "load_runs"
    __table_args__ = (one_of("data_kind", DataKind), one_of("status", RunStatus))

    data_kind: Mapped[str]
    status: Mapped[str]
    raw_hash: Mapped[str]
    mart_hash: Mapped[str]
    raw_rows: Mapped[int | None]
    mart_rows: Mapped[int | None]
    # 원본 값은 적지 않는다
    error_message: Mapped[str | None]
    started_at: Mapped[CreatedAt]
    finished_at: Mapped[datetime | None]


class QualityCheck(Base):
    __tablename__ = "quality_checks"
    __table_args__ = (
        UniqueConstraint("load_run_id", "source", "check_code"),
        one_of("source", ("raw", "mart", "both")),
        one_of("action", ("excluded", "kept")),
    )

    load_run_id: Mapped[int] = link("load_runs.id")
    source: Mapped[str]
    check_code: Mapped[str]
    item_count: Mapped[int]
    action: Mapped[str]
