"""AI 조사, 브리핑, 호출 기록 표 (담당 세환)."""

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, Numeric, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.common.codes import LlmPurpose
from app.common.db import Base, CreatedAt, link, one_of


class LlmCall(Base):
    __tablename__ = "llm_calls"
    __table_args__ = (
        one_of("purpose", LlmPurpose),
        one_of("status", ("success", "failed", "timeout", "wrong_number")),
    )

    purpose: Mapped[str]
    # 일부러 cases 와 연결하지 않는다. 처음 상태로 되돌려도 기록은 남아야 한다 (DB 설계서 6.2)
    case_id: Mapped[int | None] = mapped_column(BigInteger)
    called_by: Mapped[int | None] = link("users.id")
    model_name: Mapped[str]
    prompt_version: Mapped[str]
    input: Mapped[str]
    output: Mapped[str | None]
    status: Mapped[str]
    error_message: Mapped[str | None]
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 6))
    duration_ms: Mapped[int]
    created_at: Mapped[CreatedAt]


class Investigation(Base):
    __tablename__ = "investigations"
    __table_args__ = (
        one_of("status", ("running", "done", "held", "failed")),
        one_of("cause_code", ("usage_up", "new_resource", "pricier_sku", "idle", "moved")),
    )

    case_id: Mapped[int] = link("cases.id", index=True)
    status: Mapped[str]
    cause_code: Mapped[str | None]
    summary: Mapped[str | None]
    check_points: Mapped[list[Any] | None]
    # 다른 원인이 아닌 이유. [{"cause_code": ..., "reason": ...}]
    other_causes: Mapped[list[Any] | None]
    base_date: Mapped[date]
    requested_by: Mapped[int | None] = link("users.id")
    llm_call_id: Mapped[int | None] = link("llm_calls.id")
    started_at: Mapped[CreatedAt]
    finished_at: Mapped[datetime | None]


class InvestigationEvidence(Base):
    __tablename__ = "investigation_evidence"
    __table_args__ = (
        one_of(
            "query_name", ("trend", "sku_change", "resource_count", "project_move", "tag_status")
        ),
    )

    investigation_id: Mapped[int] = link("investigations.id", index=True)
    order_no: Mapped[int]
    # 크게 보여 줄 숫자. LLM 이 아니라 코드가 query_result 에서 만든다
    value: Mapped[str]
    sentence: Mapped[str]
    query_name: Mapped[str]
    query_params: Mapped[dict[str, Any]]
    # 두 민감 ID 는 넣지 않는다
    query_result: Mapped[dict[str, Any]]


class BriefingItem(Base):
    __tablename__ = "briefing_items"
    __table_args__ = (
        UniqueConstraint("base_date", "rank_no"),
        CheckConstraint("rank_no BETWEEN 1 AND 3", name="rank_no"),
    )

    base_date: Mapped[date]
    rank_no: Mapped[int]
    case_id: Mapped[int] = link("cases.id")
    reason: Mapped[str | None]
    llm_call_id: Mapped[int | None] = link("llm_calls.id")
