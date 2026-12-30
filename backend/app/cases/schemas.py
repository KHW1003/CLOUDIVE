"""건 API 가 주고받는 값 (API 설계서 3.3, 4.3, 4.9)."""

from dataclasses import dataclass
from datetime import date
from typing import Annotated, Literal

from fastapi import Query

from app.common.codes import CaseKind, CaseStatus, Grade
from app.common.schemas import ApiModel, CostNumber, NamedRef, Page, RateNumber

# none 과 disabled 는 DB 에 없고 서버가 만들어 준다 (API 설계서 4.4)
InvestigationStatus = Literal["none", "running", "done", "held", "failed", "disabled"]


@dataclass
class CaseFilter:
    """건 목록을 거르는 조건. 비운 것은 거르지 않는다."""

    state: Literal["open", "closed", "all"] = "open"
    status: CaseStatus | None = None
    grade: Grade | None = None
    kind: CaseKind | None = None
    team_id: Annotated[int | None, Query(ge=1, lt=2**63)] = None
    found_date: date | None = None
    q: Annotated[str, Query(max_length=100)] = ""
    sort: Literal["grade", "oldest"] = "grade"


class CaseItem(ApiModel):
    id: int
    # 목록에서 바로 부서를 지정할 때 함께 보낸다
    version: int
    kind: CaseKind
    grade: Grade
    status: CaseStatus
    project_id: str
    service: str
    team: NamedRef | None
    recent_cost: CostNumber
    increase_amount: CostNumber
    # 새로 생긴 비용과 안 쓰는 곳은 null
    increase_rate: RateNumber | None
    is_declining: bool
    investigation_status: InvestigationStatus
    found_date: date


class OpenCount(ApiModel):
    status: CaseStatus
    kind: CaseKind
    grade: Grade
    count: int


class CasesOut(Page[CaseItem]):
    # 거르기와 상관없이 끝나지 않은 모든 건을 센다
    open_counts: list[OpenCount]


class CaseNumbers(ApiModel):
    """탐지가 계산한 숫자. 새로 생긴 비용과 안 쓰는 곳에는 없는 값이 있다."""

    result_code: Literal["normal", "new_cost", "short_history"]
    recent_cost: CostNumber
    baseline_cost: CostNumber | None
    increase_amount: CostNumber
    increase_rate: RateNumber | None
    share: RateNumber | None
    expected_cost: CostNumber | None
    expected_low: CostNumber | None
    expected_high: CostNumber | None
    # 안 쓰는 곳에만 있다. 같은 sku 의 중앙값과 견준 사용량과 비용
    usage_ratio: RateNumber | None
    cost_ratio: RateNumber | None


class CaseCriteria(ApiModel):
    """이 건의 등급에 적용한 기준. 탐지할 때의 설정이다."""

    rate: RateNumber
    share: RateNumber
    cost_limit: CostNumber | None


class CaseDay(ApiModel):
    date: date
    cost: CostNumber
    # 그날까지 7일의 비용. 예상 범위도 7일 합계다
    recent_cost: CostNumber
    expected_low: CostNumber | None
    expected_high: CostNumber | None


class ResourceCount(ApiModel):
    before: int
    after: int


class CaseShare(ApiModel):
    # 태그가 없는 몫이면 null
    team: NamedRef | None
    increase_amount: CostNumber


class InvestigationOut(ApiModel):
    """조사 결과(원인, 근거, 확인할 점)는 원인 조사를 만들 때 더한다 (API 설계서 4.4)."""

    status: InvestigationStatus


class CaseOut(ApiModel):
    id: int
    version: int
    kind: CaseKind
    grade: Grade
    status: CaseStatus
    project_id: str
    service: str
    sku: str | None
    team: NamedRef | None
    team_source: Literal["tag", "admin"] | None
    found_date: date
    is_declining: bool
    numbers: CaseNumbers
    # 안 쓰는 곳은 증가율과 비중으로 정하지 않아 null
    criteria: CaseCriteria | None
    trend: list[CaseDay]
    increased_since: date | None
    resource_count: ResourceCount | None
    shares: list[CaseShare]
    investigation: InvestigationOut
    current_request_id: int | None
    allowed_actions: list[str]


class HomeTodo(ApiModel):
    code: Literal[
        "unopened_warning",
        "rejected",
        "edited",
        "replied",
        "overdue",
        "approval_wait",
        "new_request",
        "in_progress",
        "team_wait",
        "detection_failed",
    ]
    count: int
    link: str


class BriefingItem(ApiModel):
    rank_no: int
    case_id: int
    # 안 쓰는 곳과 새로 생긴 비용은 둘 다 증가율이 없어 종류로 나눈다
    kind: CaseKind
    project_id: str
    service: str
    grade: Grade
    team: NamedRef | None
    status: CaseStatus
    recent_cost: CostNumber
    baseline_cost: CostNumber | None
    increase_amount: CostNumber
    increase_rate: RateNumber | None
    # 이 건의 숫자를 마지막으로 고친 날까지 14일의 하루 비용. 안 쓰는 곳은 비어 있다
    daily: list[CostNumber]
    cause_code: Literal["usage_up", "new_resource", "pricier_sku", "idle", "moved"] | None
    reason: str | None


class TeamDay(ApiModel):
    date: date
    cost: CostNumber


class TeamPlace(ApiModel):
    project_id: str
    service: str
    recent_cost: CostNumber
    increase_rate: RateNumber | None
    grade: Grade | None


class TeamCost(ApiModel):
    recent_cost: CostNumber
    # 견줄 지난 비용이 없으면 증가율이, 기록이 35일보다 짧으면 둘 다 null
    baseline_cost: CostNumber | None
    increase_rate: RateNumber | None
    daily: list[TeamDay]
    services: list[TeamPlace]


class HomeOut(ApiModel):
    todos: list[HomeTodo]
    # 받는 팀에게는 briefing 이, 다른 역할에게는 team_cost 가 null 이다
    briefing: list[BriefingItem] | None
    team_cost: TeamCost | None
