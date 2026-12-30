"""태그 현황과 확인 부서 지정 (담당 목산). F-10-01, F-10-04"""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.clock.service import get_base_date
from app.common.errors import ApiError, FieldProblem
from app.common.schemas import NamedRef
from app.requests.service import change_status
from app.tags import repository
from app.tags.schemas import ComplianceOut, TeamIn, TeamSetOut, UntaggedProject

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
        by_cost=_cost_rate(tagged_cost, total_cost),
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


def read_tagged_rate(db: Session, start: date, end: date) -> Decimal | None:
    """그 기간의 비용 가운데 팀과 환경 태그가 모두 있는 몫. 월간 보고서가 쓴다."""
    rows = repository.find_tagged_costs(db, start, end)
    tagged = sum((row[3] for row in rows if not (row[1] or row[2])), Decimal(0))
    return _cost_rate(tagged, sum((row[3] for row in rows), Decimal(0)))


def _cost_rate(tagged: Decimal, total: Decimal) -> Decimal | None:
    """환불이 한쪽에 몰려도 0~100%를 벗어나지 않게 한다."""
    return min(max(tagged / total, Decimal(0)), Decimal(1)) if total > 0 else None


def set_team(db: Session, case_id: int, user: User, body: TeamIn) -> TeamSetOut:
    """확인 부서를 지정하고 건을 작성자에게 돌려준다 (RQ-TAG-05). commit 은 하지 않는다."""
    team = db.get(Team, body.team_id) if body.team_id is not None else None
    if team is None:
        text = "팀을 골라 주십시오."
        raise ApiError("invalid_input", text, [FieldProblem(field="team_id", message=text)])
    case = change_status(db, case_id=case_id, action="set_team", actor=user, version=body.version)
    case.team_id, case.team_source = team.id, "admin"
    return TeamSetOut(team=NamedRef.model_validate(team), status=case.status)
