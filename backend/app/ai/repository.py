from collections.abc import Collection, Sequence
from datetime import date
from decimal import Decimal

from sqlalchemy import Row, func, literal, select, union
from sqlalchemy.orm import Session

from app.ai.models import InvestigationEvidence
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
