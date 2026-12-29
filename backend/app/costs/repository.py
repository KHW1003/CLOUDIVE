from collections.abc import Sequence
from datetime import date
from decimal import Decimal

from sqlalchemy import Row, func, or_, select
from sqlalchemy.orm import Session

from app.auth.models import Team
from app.costs.models import CostDaily

Span = tuple[date, date]


def find_costs(db: Session, spans: Sequence[Span]) -> Sequence[Row]:
    """팀, 프로젝트, 서비스마다 기간별 비용. 그 기간에 기록이 없으면 None 이다.

    태그가 없거나 모르는 팀이면 팀이 None 이다.
    """
    inside = [CostDaily.usage_date.between(*span) for span in spans]
    keys = (Team.id, Team.name, CostDaily.project_id, CostDaily.service)
    return db.execute(
        select(*keys, *(func.sum(CostDaily.total_cost).filter(days) for days in inside))
        .select_from(CostDaily)
        .outerjoin(Team, Team.code == CostDaily.tag_team)
        .where(or_(*inside))
        .group_by(*keys)
    ).all()


def find_team_days(
    db: Session, start: date, end: date
) -> list[tuple[date, int | None, str | None, Decimal]]:
    """날짜와 팀마다의 비용."""
    keys = (CostDaily.usage_date, Team.id, Team.name)
    rows = db.execute(
        select(*keys, func.sum(CostDaily.total_cost))
        .select_from(CostDaily)
        .outerjoin(Team, Team.code == CostDaily.tag_team)
        .where(CostDaily.usage_date.between(start, end))
        .group_by(*keys)
    )
    return [tuple(row) for row in rows]


def find_first_date(db: Session, end: date) -> date | None:
    return db.scalar(select(func.min(CostDaily.usage_date)).where(CostDaily.usage_date <= end))
