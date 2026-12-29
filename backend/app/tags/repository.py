from collections.abc import Sequence
from datetime import date

from sqlalchemy import Row, func, select
from sqlalchemy.orm import Session

from app.costs.models import CostDaily


def find_tagged_costs(db: Session, start: date, end: date) -> Sequence[Row]:
    """프로젝트와 태그 유무마다의 비용과 줄 수: (프로젝트, 팀 없음, 환경 없음, 비용, 줄 수)"""
    keys = (
        CostDaily.project_id,
        func.nullif(CostDaily.tag_team, "").is_(None),
        func.nullif(CostDaily.tag_env, "").is_(None),
    )
    return db.execute(
        select(
            *keys,
            func.sum(CostDaily.total_cost),
            # 줄 수를 모르는 묶음은 한 줄로 센다
            func.sum(func.coalesce(CostDaily.line_item_count, 1)),
        )
        .where(CostDaily.usage_date.between(start, end))
        .group_by(*keys)
    ).all()
