from collections import defaultdict
from datetime import date
from decimal import Decimal

from sqlalchemy import case, delete, func, select
from sqlalchemy.orm import Session

from app.auth.models import Team
from app.cases.models import Case, CaseTeamShare
from app.common.codes import CaseKind, CaseStatus, RunStatus
from app.costs.models import CostDaily
from app.detection.models import DetectionResult, DetectionRun

# 프로젝트와 서비스
Pair = tuple[str, str]
FINISHED = (CaseStatus.CLOSED, CaseStatus.DISMISSED)


def find_done_run(db: Session, base_date: date) -> DetectionRun | None:
    return db.scalar(
        select(DetectionRun).where(
            DetectionRun.base_date == base_date, DetectionRun.status == RunStatus.DONE
        )
    )


def find_daily_costs(db: Session, start: date, end: date) -> dict[Pair, dict[date, Decimal]]:
    """조합마다 날짜별 비용. end 보다 뒤는 읽지 않는다 (F-00-07)."""
    rows = db.execute(
        select(
            CostDaily.project_id,
            CostDaily.service,
            CostDaily.usage_date,
            func.sum(CostDaily.total_cost),
        )
        .where(CostDaily.usage_date.between(start, end))
        .group_by(CostDaily.project_id, CostDaily.service, CostDaily.usage_date)
    )
    costs: dict[Pair, dict[date, Decimal]] = defaultdict(dict)
    for project_id, service, day, cost in rows:
        costs[project_id, service][day] = cost
    return dict(sorted(costs.items()))


def find_first_days(db: Session, end: date) -> dict[Pair, date]:
    """조합마다 비용이 처음 나온 날."""
    rows = db.execute(
        select(CostDaily.project_id, CostDaily.service, func.min(CostDaily.usage_date))
        .where(CostDaily.usage_date <= end)
        .group_by(CostDaily.project_id, CostDaily.service)
    )
    return {(project_id, service): day for project_id, service, day in rows}


def find_team_costs(
    db: Session, pair: Pair, start: date, recent_start: date, end: date
) -> dict[int | None, tuple[Decimal, Decimal]]:
    """팀마다 (최근 7일, 앞 28일)의 비용. 태그가 없거나 모르는 팀이면 None 에 모은다."""
    is_recent = CostDaily.usage_date >= recent_start
    rows = db.execute(
        select(
            Team.id,
            func.sum(case((is_recent, CostDaily.total_cost), else_=0)),
            func.sum(case((~is_recent, CostDaily.total_cost), else_=0)),
        )
        .select_from(CostDaily)
        .outerjoin(Team, Team.code == CostDaily.tag_team)
        .where(
            CostDaily.project_id == pair[0],
            CostDaily.service == pair[1],
            CostDaily.usage_date.between(start, end),
        )
        .group_by(Team.id)
    )
    return {team_id: (recent, past) for team_id, recent, past in rows}


def find_results(db: Session, run_id: int) -> list[DetectionResult]:
    """늘어난 비용의 결과를 증가액이 큰 것부터."""
    return list(
        db.scalars(
            select(DetectionResult)
            .where(DetectionResult.run_id == run_id, DetectionResult.kind == CaseKind.INCREASE)
            .order_by(DetectionResult.increase_amount.desc().nulls_last(), DetectionResult.id)
        )
    )


def find_open_cases(db: Session) -> dict[Pair, Case]:
    rows = db.scalars(
        select(Case).where(Case.kind == CaseKind.INCREASE, Case.status.not_in(FINISHED))
    )
    return {(row.project_id, row.service): row for row in rows}


def find_last_closed(db: Session) -> dict[Pair, Case]:
    """조합마다 가장 나중에 닫은 건."""
    rows = db.scalars(
        select(Case)
        .where(Case.kind == CaseKind.INCREASE, Case.status.in_(FINISHED))
        .order_by(Case.closed_date.nulls_first(), Case.id)
    )
    return {(row.project_id, row.service): row for row in rows}


def replace_shares(db: Session, case_id: int, shares: list[tuple[int | None, Decimal]]) -> None:
    db.execute(delete(CaseTeamShare).where(CaseTeamShare.case_id == case_id))
    db.add_all(
        CaseTeamShare(case_id=case_id, team_id=team_id, increase_amount=amount)
        for team_id, amount in shares
    )
