"""비용 조회 (담당 목산). F-09-01 ~ 03"""

from calendar import monthrange
from collections import defaultdict
from collections.abc import Sequence
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.auth.models import User
from app.clock.service import get_base_date
from app.common.codes import Role
from app.common.errors import ApiError, FieldProblem
from app.common.schemas import NamedRef
from app.costs import repository
from app.costs.repository import Span
from app.costs.schemas import (
    CompareOut,
    DailyOut,
    DayCosts,
    DayPlace,
    DayTeam,
    PeriodCosts,
    PeriodPlace,
    PeriodTeam,
    TrendDay,
    TrendTeam,
)
from app.detection.rules import NEEDED_DAYS, RECENT_DAYS

TREND_DAYS = 28

Costs = list[Decimal | None]
# 팀, 팀의 비용, 프로젝트와 서비스마다의 비용. 볼 수 없는 팀이면 마지막이 None
TeamRow = tuple[NamedRef | None, Costs, list[tuple[str, str, Costs]] | None]


def read_daily(db: Session, user: User, day: date | None) -> DailyOut:
    base_date = get_base_date(db)
    day = day or base_date
    _check_dates(base_date, date=day)
    before, week_ago = day - timedelta(days=1), day - timedelta(days=7)

    trend, usual, names = _read_trend(db, base_date)
    total, teams = _read_teams(db, user, [(at, at) for at in (day, before, week_ago)], names)
    return DailyOut(
        date=day,
        previous_date=before,
        week_ago_date=week_ago,
        first_date=repository.find_first_date(db, base_date),
        total=DayCosts(**_day(total)),
        teams=[
            DayTeam(
                team=team,
                usual=usual.get(team.id if team else None),
                children=places
                and [DayPlace(project_id=p, service=s, **_day(costs)) for p, s, costs in places],
                **_day(costs),
            )
            for team, costs, places in teams
        ],
        trend=trend,
    )


def read_compare(
    db: Session,
    user: User,
    a_from: date | None,
    a_to: date | None,
    b_from: date | None,
    b_to: date | None,
) -> CompareOut:
    """비운 칸은 이번 달과 지난달의 같은 날까지로 채운다."""
    base_date = get_base_date(db)
    last_month = base_date.replace(day=1) - timedelta(days=1)
    same_day = min(base_date.day, monthrange(last_month.year, last_month.month)[1])
    a_from, a_to = a_from or base_date.replace(day=1), a_to or base_date
    b_from, b_to = b_from or last_month.replace(day=1), b_to or last_month.replace(day=same_day)
    _check_dates(base_date, a_to=a_to, b_to=b_to)
    for field, start, end in (("a_from", a_from, a_to), ("b_from", b_from, b_to)):
        if start > end:
            raise _wrong_date(field, "끝나는 날보다 늦을 수 없습니다.")

    total, teams = _read_teams(db, user, [(a_from, a_to), (b_from, b_to)], {})
    return CompareOut(
        a_from=a_from,
        a_to=a_to,
        b_from=b_from,
        b_to=b_to,
        different_length=a_to - a_from != b_to - b_from,
        total=PeriodCosts(**_period(total)),
        teams=[
            PeriodTeam(
                team=team,
                children=places
                and [
                    PeriodPlace(project_id=p, service=s, **_period(costs)) for p, s, costs in places
                ],
                **_period(costs),
            )
            for team, costs, places in teams
        ],
    )


def _check_dates(base_date: date, **days: date) -> None:
    for field, day in days.items():
        if day > base_date:
            raise _wrong_date(field, "기준일까지 고를 수 있습니다.")


def _wrong_date(field: str, message: str) -> ApiError:
    return ApiError("invalid_input", fields=[FieldProblem(field=field, message=message)])


def _day(costs: Costs) -> dict[str, Decimal | None]:
    return dict(zip(("cost", "previous", "week_ago"), costs, strict=True))


def _period(costs: Costs) -> dict[str, Decimal | None]:
    now, before = costs
    change = None if now is None or before is None else now - before
    return {"cost": now, "previous": before, "change": change}


def _read_teams(
    db: Session, user: User, spans: Sequence[Span], names: dict[int | None, str | None]
) -> tuple[Costs, list[TeamRow]]:
    """전체 합계와 팀별 비용. 비용이 큰 팀부터. names 의 팀은 이 기간에 비용이 없어도 넣는다."""
    rows = repository.find_costs(db, spans)
    columns = range(len(spans))
    has_record = [any(row[4 + n] is not None for row in rows) for n in columns]

    def add_up(some: Sequence) -> Costs:
        return [
            sum((row[4 + n] or Decimal(0) for row in some), Decimal(0)) if has_record[n] else None
            for n in columns
        ]

    groups: dict[int | None, list] = {team_id: [] for team_id in names}
    names = dict(names)
    for row in rows:
        names[row[0]] = row[1]
        groups.setdefault(row[0], []).append(row)

    def biggest(costs: Costs) -> Decimal:
        return -(costs[0] or Decimal(0))

    teams: list[TeamRow] = []
    for team_id, own in groups.items():
        places = None
        # 받는 팀에게는 다른 팀의 합계만 준다 (F-09-03)
        if user.role != Role.RECEIVER or (team_id is not None and team_id == user.team_id):
            places = sorted(
                ((row[2], row[3], add_up([row])) for row in own),
                key=lambda place: (biggest(place[2]), place[0], place[1]),
            )
        team = None if team_id is None else NamedRef(id=team_id, name=names[team_id])
        teams.append((team, add_up(own), places))
    teams.sort(key=lambda item: (biggest(item[1]), item[0].name if item[0] else ""))
    return add_up(rows), teams


def _read_trend(
    db: Session, base_date: date
) -> tuple[list[TrendDay], dict[int | None, Decimal], dict[int | None, str | None]]:
    """기준일까지 28일의 팀별 비용, 팀마다 평소 하루 비용, 팀 이름."""
    start = base_date - timedelta(days=NEEDED_DAYS - 1)
    costs: dict[date, dict[int | None, Decimal]] = defaultdict(dict)
    names: dict[int | None, str | None] = {}
    for day, team_id, name, cost in repository.find_team_days(db, start, base_date):
        costs[day][team_id] = cost
        names[team_id] = name

    past = [teams for day, teams in costs.items() if day <= base_date - timedelta(days=RECENT_DAYS)]
    usual = {
        team_id: sum((teams.get(team_id, Decimal(0)) for teams in past), Decimal(0)) / len(past)
        for team_id in names
        if past
    }
    trend = []
    for back in reversed(range(TREND_DAYS)):
        day = base_date - timedelta(days=back)
        teams = costs.get(day)
        trend.append(
            TrendDay(
                date=day,
                total=sum(teams.values(), Decimal(0)) if teams else None,
                teams=[
                    TrendTeam(team_id=t, cost=teams.get(t, Decimal(0)) if teams else None)
                    for t in names
                ],
            )
        )
    return trend, usual, names
