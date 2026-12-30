"""AI API 가 주고받는 값 (API 설계서 4.4)."""

from datetime import date, datetime
from typing import Literal

from app.common.schemas import ApiModel

# none 과 disabled 는 DB 에 없고 서버가 만들어 준다
InvestigationStatus = Literal["none", "running", "done", "held", "failed", "disabled"]
CauseCode = Literal["usage_up", "new_resource", "pricier_sku", "idle", "moved"]
QueryName = Literal["trend", "sku_change", "resource_count", "project_move", "tag_status"]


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
