from collections.abc import Sequence
from datetime import date
from decimal import Decimal

from sqlalchemy import Row, func, select
from sqlalchemy.orm import Session

from app.costs.models import CostDaily


def find_day_costs(db: Session, start: date, end: date) -> Sequence[Row[tuple[date, Decimal]]]:
    return db.execute(
        select(CostDaily.usage_date, func.sum(CostDaily.total_cost))
        .where(CostDaily.usage_date.between(start, end))
        .group_by(CostDaily.usage_date)
        .order_by(CostDaily.usage_date)
    ).all()


def find_months(db: Session, end: date) -> list[str]:
    """기록이 있는 달. 새로운 것부터."""
    month = func.to_char(CostDaily.usage_date, "YYYY-MM")
    return list(
        db.scalars(
            select(month).where(CostDaily.usage_date <= end).distinct().order_by(month.desc())
        )
    )
