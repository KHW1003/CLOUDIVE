"""요청서와 이력 표 (담당 채은). 글과 이력은 고치거나 지울 수 없다 (트리거)."""

from datetime import date
from typing import Any

from sqlalchemy import CheckConstraint, Index, UniqueConstraint
from sqlalchemy.orm import Mapped

from app.common.codes import CaseStatus, EventType
from app.common.db import Base, CreatedAt, Money, Rate, link, one_of


class Request(Base):
    __tablename__ = "requests"
    __table_args__ = (
        UniqueConstraint("case_id", "request_no"),
        CheckConstraint("due_days BETWEEN 1 AND 30", name="due_days"),
        # 비어 있으면 통과한다
        CheckConstraint("approver_id <> author_id", name="not_own_approval"),
        CheckConstraint(
            "delivered_date IS NULL OR approver_id IS NOT NULL", name="delivery_needs_approval"
        ),
        one_of("ended_status", CaseStatus),
        Index(None, "team_id", "delivered_date"),
    )

    case_id: Mapped[int] = link("cases.id")
    request_no: Mapped[int]
    title: Mapped[str]
    author_id: Mapped[int] = link("users.id")
    team_id: Mapped[int] = link("teams.id")
    # 아래 숫자는 요청서를 만든 기준일의 값으로 고정한다
    base_date: Mapped[date]
    recent_cost: Mapped[Money]
    baseline_cost: Mapped[Money | None]
    increase_amount: Mapped[Money]
    increase_rate: Mapped[Rate | None]
    other_shares: Mapped[list[Any] | None]
    due_days: Mapped[int]
    approver_id: Mapped[int | None] = link("users.id")
    delivered_date: Mapped[date | None]
    due_date: Mapped[date | None]
    reply_note: Mapped[str | None]
    replied_by: Mapped[int | None] = link("users.id")
    ended_status: Mapped[str | None]
    created_at: Mapped[CreatedAt]


class RequestVersion(Base):
    __tablename__ = "request_versions"
    __table_args__ = (
        UniqueConstraint("request_id", "version_no"),
        one_of("written_by", ("ai", "writer", "approver")),
    )

    request_id: Mapped[int] = link("requests.id")
    version_no: Mapped[int]
    written_by: Mapped[str]
    user_id: Mapped[int | None] = link("users.id")
    cause_text: Mapped[str]
    actual_reason: Mapped[str | None]
    action_text: Mapped[str]
    llm_call_id: Mapped[int | None] = link("llm_calls.id")
    created_at: Mapped[CreatedAt]


class CaseEvent(Base):
    __tablename__ = "case_events"
    __table_args__ = (
        one_of("event_type", EventType),
        one_of("from_status", CaseStatus),
        one_of("to_status", CaseStatus),
        Index(None, "case_id", "id"),
    )

    case_id: Mapped[int] = link("cases.id")
    request_id: Mapped[int | None] = link("requests.id")
    event_type: Mapped[str]
    from_status: Mapped[str | None]
    to_status: Mapped[str | None]
    actor_id: Mapped[int | None] = link("users.id")
    base_date: Mapped[date]
    reason: Mapped[str | None]
    created_at: Mapped[CreatedAt]
