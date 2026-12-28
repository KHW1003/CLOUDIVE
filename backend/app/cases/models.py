"""건 표 (표는 해원, API 는 세환). status 는 직접 바꾸지 않고 change_status 를 부른다."""

from datetime import date, datetime

from sqlalchemy import CheckConstraint, Index, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.auth.models import Team
from app.common.codes import CaseKind, CaseStatus, Grade
from app.common.db import Base, CreatedAt, Money, link, one_of


class Case(Base):
    __tablename__ = "cases"
    __table_args__ = (
        one_of("kind", CaseKind),
        one_of("grade", Grade),
        one_of("status", CaseStatus),
        one_of("team_source", ("tag", "admin")),
        one_of("dismiss_reason", ("planned", "temporary", "false_alarm", "other")),
        CheckConstraint(
            "status <> 'dismissed' OR dismiss_reason IS NOT NULL", name="dismiss_needs_reason"
        ),
        # 끝나지 않은 건은 조합마다 하나 (RQ-ALERT-04). sku 가 비어 있어도 겹친 것으로 본다
        Index(
            "uq_cases_open",
            "kind",
            "project_id",
            "service",
            "sku",
            unique=True,
            postgresql_nulls_not_distinct=True,
            postgresql_where=text("status NOT IN ('closed', 'dismissed')"),
        ),
        Index(None, "status", "grade", "increase_amount"),
    )

    kind: Mapped[str]
    project_id: Mapped[str]
    service: Mapped[str]
    sku: Mapped[str | None]
    grade: Mapped[str]
    status: Mapped[str] = mapped_column(server_default=CaseStatus.NEW)
    # 바꿀 때마다 1씩 늘린다. 두 사람이 동시에 처리하는 것을 막는다
    version: Mapped[int] = mapped_column(server_default="1")
    run_id: Mapped[int] = link("detection_runs.id")
    result_id: Mapped[int] = link("detection_results.id")
    found_date: Mapped[date]
    increase_amount: Mapped[Money]
    is_declining: Mapped[bool] = mapped_column(server_default=text("false"))
    team_id: Mapped[int | None] = link("teams.id")
    team_source: Mapped[str | None]
    warned_date: Mapped[date | None]
    warning_opened_at: Mapped[datetime | None]
    closed_date: Mapped[date | None]
    closed_amount: Mapped[Money | None]
    dismiss_reason: Mapped[str | None]
    dismiss_note: Mapped[str | None]
    created_at: Mapped[CreatedAt]

    team: Mapped[Team | None] = relationship()


class CaseTeamShare(Base):
    __tablename__ = "case_team_shares"

    case_id: Mapped[int] = link("cases.id", index=True)
    # 비어 있으면 태그 없는 몫
    team_id: Mapped[int | None] = link("teams.id")
    increase_amount: Mapped[Money]
