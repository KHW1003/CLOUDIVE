"""비용 조회가 주는 값 (API 설계서 4.6). 그 기간에 기록이 없으면 0 이 아니라 null 이다."""

from datetime import date

from app.common.schemas import ApiModel, CostNumber, NamedRef


class DayCosts(ApiModel):
    cost: CostNumber | None
    previous: CostNumber | None
    week_ago: CostNumber | None


class PeriodCosts(ApiModel):
    cost: CostNumber | None
    previous: CostNumber | None
    change: CostNumber | None


class DayPlace(DayCosts):
    project_id: str
    service: str


class PeriodPlace(PeriodCosts):
    project_id: str
    service: str


class DayTeam(DayCosts):
    # 태그가 없는 비용이면 null
    team: NamedRef | None
    # 기준일의 최근 7일 앞 28일의 하루 평균. 탐지의 "평소"와 같은 기간이다
    usual: CostNumber | None
    # 받는 팀에게 다른 팀의 것은 null
    children: list[DayPlace] | None


class PeriodTeam(PeriodCosts):
    team: NamedRef | None
    children: list[PeriodPlace] | None


class TrendTeam(ApiModel):
    team_id: int | None
    cost: CostNumber | None


class TrendDay(ApiModel):
    date: date
    total: CostNumber | None
    teams: list[TrendTeam]


class DailyOut(ApiModel):
    date: date
    previous_date: date
    week_ago_date: date
    first_date: date | None
    total: DayCosts
    teams: list[DayTeam]
    trend: list[TrendDay]


class CompareOut(ApiModel):
    a_from: date
    a_to: date
    b_from: date
    b_to: date
    different_length: bool
    total: PeriodCosts
    teams: list[PeriodTeam]
