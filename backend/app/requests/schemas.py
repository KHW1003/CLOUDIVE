"""요청서 API 가 주고받는 모양 (API 설계서 4.5)."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.common.codes import CaseStatus, EventType, Grade
from app.common.schemas import ApiModel, CostNumber, NamedRef, RateNumber


class VersionIn(ApiModel):
    """화면이 보고 있던 version. 그사이 바뀌었으면 이미 처리된 것으로 본다."""

    version: int


class ActionIn(VersionIn):
    """이유나 한 일은 reason 에 담는다. 꼭 있어야 하는지는 rules.py 가 정한다."""

    reason: str | None = Field(default=None, max_length=2000)


class SaveIn(VersionIn):
    # 쓰는 중에는 비워 둘 수 있다. 빈칸은 승인을 요청할 때 확인한다
    cause_text: str = Field(max_length=4000)
    actual_reason: str | None = Field(default=None, max_length=4000)
    action_text: str = Field(max_length=4000)
    due_days: int = Field(ge=1, le=30)


class EditIn(VersionIn):
    """승인자는 요청할 일의 문장만 고친다. 숫자, 팀, 기한은 받지 않는다."""

    action_text: str = Field(max_length=4000)


class WriteOut(ApiModel):
    """확인 부서가 미정이면 요청서를 만들지 않고 request_id 가 null 이다."""

    request_id: int | None
    status: CaseStatus


class NumbersOut(ApiModel):
    recent_cost: CostNumber
    baseline_cost: CostNumber | None
    increase_amount: CostNumber
    increase_rate: RateNumber | None


class ShareOut(ApiModel):
    """다른 팀의 몫. 태그가 없는 몫은 team 이 null 이다."""

    team: str | None
    increase_amount: CostNumber


class RequestVersionOut(ApiModel):
    version_no: int
    written_by: Literal["ai", "writer", "approver"]
    user_name: str | None
    cause_text: str
    actual_reason: str | None
    action_text: str
    created_at: datetime


class RequestOut(ApiModel):
    id: int
    case_id: int
    request_no: int
    version: int
    status: CaseStatus
    grade: Grade
    title: str
    project_id: str
    service: str
    author: NamedRef
    approver: NamedRef | None
    team: NamedRef
    base_date: date
    period_from: date
    period_to: date
    numbers: NumbersOut
    other_shares: list[ShareOut] | None
    due_days: int
    delivered_date: date | None
    due_date: date | None
    is_overdue: bool
    waiting_since: date | None
    reject_reason: str | None
    cancel_reason: str | None
    reply_note: str | None
    versions: list[RequestVersionOut]
    number_warnings: list[str]
    allowed_actions: list[str]


class RequestRowOut(ApiModel):
    id: int
    case_id: int
    status: CaseStatus
    title: str
    project_id: str
    service: str
    team: NamedRef
    author: NamedRef
    increase_amount: CostNumber
    delivered_date: date | None
    due_date: date | None
    is_overdue: bool
    # 지금 상태가 된 기준일. 승인함에서 며칠째 기다리는지 센다
    waiting_since: date | None
    updated_date: date


class EventOut(ApiModel):
    id: int
    event_type: EventType
    from_status: CaseStatus | None
    to_status: CaseStatus | None
    actor: NamedRef | None
    base_date: date
    created_at: datetime
    reason: str | None


class EventsOut(ApiModel):
    items: list[EventOut]
    total: int
