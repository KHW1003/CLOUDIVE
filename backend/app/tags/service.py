"""태그 현황 (담당 목산). F-10-01"""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.clock.service import get_base_date
from app.tags import repository
from app.tags.schemas import ComplianceOut, UntaggedProject

DAYS = 28


def read_compliance(db: Session) -> ComplianceOut:
    """팀과 환경 태그가 모두 있는 몫. 비용으로 센 것과 줄 수로 센 것을 함께 준다 (RQ-TAG-01)."""
    base_date = get_base_date(db)
    rows = repository.find_tagged_costs(db, base_date - timedelta(days=DAYS - 1), base_date)
    total_cost, total_lines = Decimal(0), Decimal(0)
    tagged_cost, tagged_lines = Decimal(0), Decimal(0)
    costs: dict[str, Decimal] = defaultdict(Decimal)
    missing: dict[str, set[str]] = defaultdict(set)
    for project_id, no_team, no_env, cost, lines in rows:
        total_cost += cost
        total_lines += lines
        if not (no_team or no_env):
            tagged_cost += cost
            tagged_lines += lines
            continue
        costs[project_id] += cost
        missing[project_id] |= {
            name for name, is_missing in (("team", no_team), ("env", no_env)) if is_missing
        }
    return ComplianceOut(
        # 환불이 한쪽에 몰리면 0~100%를 벗어난다
        by_cost=min(max(tagged_cost / total_cost, Decimal(0)), Decimal(1))
        if total_cost > 0
        else None,
        by_line=tagged_lines / total_lines if total_lines > 0 else None,
        projects=[
            UntaggedProject(
                project_id=project_id,
                missing=[name for name in ("team", "env") if name in missing[project_id]],
                recent_cost=cost,
            )
            for project_id, cost in sorted(costs.items(), key=lambda item: (-item[1], item[0]))
        ],
    )
