"""건 API 가 주고받는 값 (API 설계서 3.3, 4.9)."""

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
