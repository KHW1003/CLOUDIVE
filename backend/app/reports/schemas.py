"""월간 보고서가 주는 값 (API 설계서 4.10). 받는 팀에게는 팀별 합계만 주고 나머지는 null 이다."""

from datetime import date, datetime

from app.common.schemas import ApiModel, CostNumber, NamedRef, RateNumber


class ReportTeam(ApiModel):
    # 태그가 없는 비용이면 null
    team: NamedRef | None
    cost: CostNumber
    # 견줄 지난달이 없으면 null
    previous: CostNumber | None


class ReportService(ApiModel):
    service: str
    cost: CostNumber
    previous: CostNumber | None


class ReportDay(ApiModel):
    date: date
    cost: CostNumber


class SummaryOut(ApiModel):
    text: str
    made_at: datetime


class ReportOut(ApiModel):
    # 고를 수 있는 달, 새로운 것부터. 예: "2026-11"
    months: list[str]
    made_on: date
    # 보고서의 기간과 견주는 기간. 지난달 기록이 모자라면 b_from, b_to 가 null 이다
    a_from: date
    a_to: date
    b_from: date | None
    b_to: date | None
    teams: list[ReportTeam]
    services: list[ReportService] | None
    daily: list[ReportDay] | None
    tag_by_cost: RateNumber | None
    # 2단계에서 채운다 (F-20-08)
    summary: SummaryOut | None
