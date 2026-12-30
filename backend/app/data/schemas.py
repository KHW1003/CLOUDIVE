"""데이터 관리가 주는 값 (API 설계서 4.11). 줄 수와 합계만 있고 원본 값은 없다."""

from datetime import date, datetime
from typing import Literal

from app.common.codes import DataKind, RunStatus
from app.common.schemas import ApiModel, CostNumber


class LoadOut(ApiModel):
    # 빼지 않고 넣은 줄 수
    raw_rows: int
    mart_rows: int
    finished_at: datetime
    # 그 뒤에 실패한 적재가 있으면 그 시각. 데이터는 위의 적재 그대로다
    failed_at: datetime | None


class CheckOut(ApiModel):
    source: Literal["raw", "mart", "both"]
    check_code: str
    item_count: int
    action: Literal["excluded", "kept"]


class FileTotals(ApiModel):
    """기준일까지의 두 파일 합계."""

    raw: CostNumber
    mart: CostNumber
    difference: CostNumber


class DetectionOut(ApiModel):
    base_date: date
    status: RunStatus
    # 그날 새로 찾은 건. 미리 계산한 날이나 실패한 탐지면 null
    found: int | None
    no_team: int | None
    # 전에 찾은 주의 가운데 그날 경고로 올라간 건
    raised: int | None


class StatusOut(ApiModel):
    data_kind: DataKind
    first_date: date | None
    last_date: date
    base_date: date
    load: LoadOut
    checks: list[CheckOut]
    totals: FileTotals
    detection: DetectionOut | None
