"""태그 현황이 주는 값 (API 설계서 4.10)."""

from typing import Literal

from app.common.schemas import ApiModel, CostNumber, RateNumber


class UntaggedProject(ApiModel):
    project_id: str
    # 한 번이라도 빠진 태그
    missing: list[Literal["team", "env"]]
    recent_cost: CostNumber


class ComplianceOut(ApiModel):
    """기준일까지 최근 28일. 기록이 없으면 비율은 null 이다."""

    by_cost: RateNumber | None
    by_line: RateNumber | None
    projects: list[UntaggedProject]
