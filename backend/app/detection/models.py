"""탐지 결과와 태그 추천 표 (담당 해원)."""

from datetime import date, datetime

from sqlalchemy import CheckConstraint, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.common.codes import CaseKind, RunStatus
from app.common.db import Base, CreatedAt, Money, Rate, link, one_of


class DetectionRun(Base):
    __tablename__ = "detection_runs"
    __table_args__ = (
        one_of("kind", ("daily", "backfill")),
        one_of("status", RunStatus),
        # 같은 기준일의 탐지는 한 번만 성공한다 (RQ-ALERT-02)
        Index(
            "uq_detection_runs_done",
            "base_date",
            unique=True,
            postgresql_where=text("status = 'done'"),
        ),
    )

    base_date: Mapped[date]
    kind: Mapped[str]
    status: Mapped[str]
    model_name: Mapped[str]
    used_fallback: Mapped[bool] = mapped_column(server_default=text("false"))
    settings_id: Mapped[int] = link("settings_versions.id")
    error_message: Mapped[str | None]
    started_at: Mapped[CreatedAt]
    finished_at: Mapped[datetime | None]


class DetectionResult(Base):
    __tablename__ = "detection_results"
    __table_args__ = (
        one_of("kind", CaseKind),
        one_of("result_code", ("normal", "new_cost", "short_history")),
        Index(None, "run_id"),
        Index(None, "project_id", "service", "run_id"),
    )

    run_id: Mapped[int] = link("detection_runs.id")
    kind: Mapped[str]
    project_id: Mapped[str]
    service: Mapped[str]
    sku: Mapped[str | None]
    result_code: Mapped[str]
    recent_cost: Mapped[Money]
    baseline_cost: Mapped[Money | None]
    expected_cost: Mapped[Money | None]
    expected_low: Mapped[Money | None]
    expected_high: Mapped[Money | None]
    increase_amount: Mapped[Money | None]
    increase_rate: Mapped[Rate | None]
    share: Mapped[Rate | None]
    is_over: Mapped[bool]
    usage_ratio: Mapped[Rate | None]
    cost_ratio: Mapped[Rate | None]
    # 안 쓰는 곳: 한 건으로 묶인 리소스 수
    idle_count: Mapped[int | None]


class TagSuggestion(Base):
    __tablename__ = "tag_suggestions"
    __table_args__ = (
        UniqueConstraint("case_id", "tag_name", "rank_no"),
        one_of("tag_name", ("team", "env")),
        CheckConstraint("rank_no BETWEEN 1 AND 3", name="rank_no"),
    )

    case_id: Mapped[int] = link("cases.id")
    tag_name: Mapped[str]
    rank_no: Mapped[int]
    value: Mapped[str]
    confidence: Mapped[Rate]
    model_name: Mapped[str]
