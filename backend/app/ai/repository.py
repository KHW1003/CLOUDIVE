from collections.abc import Collection, Sequence
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Row, func, literal, select, union
from sqlalchemy.orm import Session

from app.ai.models import InvestigationEvidence, LlmCall
from app.cases.models import Case
from app.costs.models import BillingRaw, CostDaily


def has_sensitive_id(db: Session, text: str) -> bool:
    """글 안에 DB 에 있는 account_id 나 resource_id 가 하나라도 들어 있는지."""
    ids = union(
        select(BillingRaw.account_id.label("value")),
        select(BillingRaw.resource_id),
        select(CostDaily.account_id),
    ).subquery()
    found = select(ids.c.value).where(
        ids.c.value != "", func.strpos(literal(text), ids.c.value) > 0
    )
    return db.scalar(select(found.exists()))


def find_sku_costs(
    db: Session, case: Case, start: date, recent_start: date, end: date
) -> Sequence[Row]:
    """이 건의 sku 마다 앞 28일과 최근 7일의 사용량과 비용. 사용량 기록이 없으면 None 이다."""
    is_recent = BillingRaw.usage_date >= recent_start
    zero = Decimal(0)
    return db.execute(
        select(
            BillingRaw.sku,
            func.sum(BillingRaw.usage_amount).filter(~is_recent).label("past_usage"),
            func.sum(BillingRaw.usage_amount).filter(is_recent).label("recent_usage"),
            func.coalesce(func.sum(BillingRaw.cost).filter(~is_recent), zero).label("past_cost"),
            func.coalesce(func.sum(BillingRaw.cost).filter(is_recent), zero).label("recent_cost"),
        )
        .where(*_same_place(case), BillingRaw.usage_date.between(start, end))
        .group_by(BillingRaw.sku)
    ).all()


def find_sku_prices_elsewhere(
    db: Session, case: Case, skus: Collection[str], start: date, end: date
) -> dict[str, tuple[Decimal, Decimal | None]]:
    """같은 sku 를 쓰는 다른 프로젝트들의 (비용, 사용량)."""
    rows = db.execute(
        select(BillingRaw.sku, func.sum(BillingRaw.cost), func.sum(BillingRaw.usage_amount))
        .where(
            BillingRaw.sku.in_(skus),
            BillingRaw.project_id != case.project_id,
            BillingRaw.usage_date.between(start, end),
        )
        .group_by(BillingRaw.sku)
    )
    return {sku: (cost, usage) for sku, cost, usage in rows}


def count_new_resources(
    db: Session, case: Case, start: date, recent_start: date, end: date
) -> dict[date, int]:
    """최근 7일의 날마다, 앞 28일에는 이 건에 없던 리소스의 수. ID 는 돌려주지 않는다."""
    seen = select(BillingRaw.resource_id).where(
        *_same_place(case),
        BillingRaw.usage_date >= start,
        BillingRaw.usage_date < recent_start,
        BillingRaw.resource_id.is_not(None),
    )
    rows = db.execute(
        select(BillingRaw.usage_date, func.count(BillingRaw.resource_id.distinct()))
        .where(
            *_same_place(case),
            BillingRaw.usage_date.between(recent_start, end),
            BillingRaw.resource_id.not_in(seen),
        )
        .group_by(BillingRaw.usage_date)
    )
    return {day: count for day, count in rows}


def _same_place(case: Case) -> tuple:
    return BillingRaw.project_id == case.project_id, BillingRaw.service == case.service


def find_evidence(db: Session, investigation_id: int) -> Sequence[InvestigationEvidence]:
    return db.scalars(
        select(InvestigationEvidence)
        .where(InvestigationEvidence.investigation_id == investigation_id)
        .order_by(InvestigationEvidence.order_no)
    ).all()


def find_calls(
    db: Session,
    *,
    since: datetime | None,
    until: datetime | None,
    purpose: str | None,
    ok: bool | None,
    offset: int,
    limit: int,
) -> tuple[Sequence[LlmCall], int]:
    """조건에 맞는 호출 기록과 전체 수. 최근 것부터."""
    conditions = []
    if since is not None:
        conditions.append(LlmCall.created_at >= since)
    if until is not None:
        conditions.append(LlmCall.created_at < until)
    if purpose is not None:
        conditions.append(LlmCall.purpose == purpose)
    if ok is not None:
        is_ok = LlmCall.status == "success"
        conditions.append(is_ok if ok else ~is_ok)
    rows = db.scalars(
        select(LlmCall).where(*conditions).order_by(LlmCall.id.desc()).offset(offset).limit(limit)
    ).all()
    return rows, db.scalar(select(func.count()).select_from(LlmCall).where(*conditions))


def sum_calls(db: Session, since: datetime, zone: str) -> dict[date, Row]:
    """그 시간대의 날짜마다 (호출 수, 실패 수, 토큰, 비용). 부르지 않은 날은 없다."""
    day = func.date(func.timezone(zone, LlmCall.created_at))
    tokens = func.coalesce(LlmCall.input_tokens, 0) + func.coalesce(LlmCall.output_tokens, 0)
    rows = db.execute(
        select(
            day.label("day"),
            func.count().label("calls"),
            func.count().filter(LlmCall.status != "success").label("failed"),
            func.sum(tokens).label("tokens"),
            func.coalesce(func.sum(LlmCall.cost), 0).label("cost"),
        )
        .where(LlmCall.created_at >= since)
        .group_by(day)
    )
    return {row.day: row for row in rows}
