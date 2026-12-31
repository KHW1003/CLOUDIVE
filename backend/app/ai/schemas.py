"""AI API 가 주고받는 값 (API 설계서 4.4)."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import PlainSerializer

from app.common.codes import LlmPurpose
from app.common.schemas import ApiModel

# none 과 disabled 는 DB 에 없고 서버가 만들어 준다
InvestigationStatus = Literal["none", "running", "done", "held", "failed", "disabled"]
CauseCode = Literal["usage_up", "new_resource", "pricier_sku", "idle", "moved"]
QueryName = Literal["trend", "sku_change", "resource_count", "project_move", "tag_status"]

# 한 번에 1보다 훨씬 적게 들 수 있어 저장한 여섯 자리를 그대로 준다
LlmCost = Annotated[Decimal, PlainSerializer(float, return_type=float)]


class EvidenceTable(ApiModel):
    columns: list[str]
    rows: list[list[str | int | float | None]]


class EvidenceOut(ApiModel):
    order_no: int
    # 숫자는 코드가, 문장은 AI 가 쓴다
    value: str
    sentence: str
    query_name: QueryName
    table: EvidenceTable


class OtherCause(ApiModel):
    cause_code: CauseCode
    reason: str


class InvestigationOut(ApiModel):
    status: InvestigationStatus
    cause_code: CauseCode | None = None
    summary: str | None = None
    evidence: list[EvidenceOut] = []
    other_causes: list[OtherCause] = []
    check_points: list[str] = []
    base_date: date | None = None
    finished_at: datetime | None = None


class LlmCallOut(ApiModel):
    id: int
    called_at: datetime
    purpose: LlmPurpose
    model: str
    prompt_version: str
    seconds: float
    ok: bool
    # LLM 회사가 알려 주지 않으면 null
    tokens: int | None
    cost: LlmCost | None


class LlmCallDetailOut(LlmCallOut):
    status: Literal["success", "failed", "timeout", "wrong_number"]
    input: str
    output: str | None
    error_message: str | None


class LlmUsageDay(ApiModel):
    date: date
    calls: int
    failed: int
    tokens: int
    cost: LlmCost


class LlmUsageOut(ApiModel):
    # 오늘까지 14일. 부르지 않은 날도 0으로 넣는다
    items: list[LlmUsageDay]
