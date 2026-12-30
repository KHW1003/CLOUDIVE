"""월간 보고서 (담당 목산). F-13-01"""

from calendar import monthrange
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.auth.models import User
from app.clock.service import get_base_date
from app.common.codes import Role
from app.common.errors import ApiError
from app.common.schemas import NamedRef
from app.common.stub import not_ready
from app.costs.repository import find_costs, find_first_date
from app.reports import repository
from app.reports.schemas import ReportDay, ReportOut, ReportService, ReportTeam
from app.tags.service import read_tagged_rate


def read_report(db: Session, user: User, month: str) -> ReportOut:
    base_date = get_base_date(db)
    months = repository.find_months(db, base_date)
    first_date = find_first_date(db, base_date)
    if first_date is None or month not in months:
        raise ApiError("not_found", "이 달에는 비용 기록이 없습니다.")

    start = date.fromisoformat(f"{month}-01")
    last = _last_day(start)
    end = min(last, base_date)
    before = _same_period(start, end, first_date)
    rows = find_costs(db, [(start, end), *([before] if before else [])])

    teams: dict[int | None, list[Decimal]] = defaultdict(lambda: [Decimal(0), Decimal(0)])
    services: dict[str, list[Decimal]] = defaultdict(lambda: [Decimal(0), Decimal(0)])
    names: dict[int | None, NamedRef | None] = {None: None}
    for team_id, name, _, service, *costs in rows:
        if team_id not in names:
            names[team_id] = NamedRef(id=team_id, name=name)
        for n, cost in enumerate(costs):
            teams[team_id][n] += cost or 0
            services[service][n] += cost or 0
    # 받는 팀에게는 팀별 합계만 준다
    limited = user.role == Role.RECEIVER

    def to_costs(costs: list[Decimal]) -> dict[str, Decimal | None]:
        return {"cost": costs[0], "previous": costs[1] if before else None}

    return ReportOut(
        months=months,
        made_on=min(base_date, last + timedelta(days=1)),
        a_from=max(start, first_date),
        a_to=end,
        b_from=before[0] if before else None,
        b_to=before[1] if before else None,
        teams=[
            ReportTeam(team=names[team_id], **to_costs(costs))
            for team_id, costs in sorted(teams.items(), key=lambda item: -item[1][0])
        ],
        services=None
        if limited
        else [
            ReportService(service=service, **to_costs(costs))
            for service, costs in sorted(services.items(), key=lambda item: (-item[1][0], item[0]))
        ],
        daily=None
        if limited
        else [
            ReportDay(date=day, cost=cost)
            for day, cost in repository.find_day_costs(db, start, end)
        ],
        tag_by_cost=None if limited else read_tagged_rate(db, start, end),
        summary=None,
    )


def _last_day(day: date) -> date:
    return day.replace(day=monthrange(day.year, day.month)[1])


def _same_period(start: date, end: date, first_date: date) -> tuple[date, date] | None:
    """지난달. 이번 달이 아직 끝나지 않았으면 같은 날까지만 견준다. 기록이 모자라면 None."""
    last = start - timedelta(days=1)
    before = last.replace(day=1)
    if before < first_date:
        return None
    if end < _last_day(end):
        last = last.replace(day=min(end.day, last.day))
    return before, last


def make_monthly_summary(month: date) -> None:
    """그 달의 AI 요약을 새로 쓴다. 실패하면 이전 요약을 그대로 둔다 (F-20-08, 2단계)."""
    not_ready("목산", "make_monthly_summary")
