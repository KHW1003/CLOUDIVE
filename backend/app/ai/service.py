"""AI 호출과 조사 (담당 세환)."""

from collections.abc import Collection
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from pydantic import BaseModel

from app.common.codes import LlmPurpose
from app.common.config import get_config
from app.common.errors import ApiError
from app.common.stub import not_ready


class LlmFailed(ApiError):
    """실패했거나 1분을 넘겼다. 문구는 쓰임마다 기능 명세서를 따른다."""

    def __init__(self, detail: str | None = None) -> None:
        super().__init__("llm_failed", detail)


class LlmDisabled(ApiError):
    def __init__(self) -> None:
        super().__init__("llm_disabled")


@dataclass(frozen=True)
class LlmResult[Output: BaseModel]:
    call_id: int
    output: Output


def call_llm[Output: BaseModel](
    *,
    purpose: LlmPurpose,
    prompt: str,
    allowed_numbers: Collection[Decimal],
    output_model: type[Output],
    case_id: int | None = None,
    user_id: int | None = None,
) -> LlmResult[Output]:
    """LLM 을 부르는 유일한 곳.

    prompt 에는 집계한 값만 넣는다. 원본 줄과 두 민감 ID 는 넣지 않는다.
    """
    if not get_config().llm_enabled:
        raise LlmDisabled
    not_ready("세환", "call_llm")
    raise LlmFailed


def investigate_warnings(base_date: date) -> None:
    """새 경고를 자동으로 조사한다 (F-20-06). 한 건이 실패해도 나머지는 계속한다."""
    not_ready("세환", "investigate_warnings")


def make_briefing(base_date: date) -> None:
    """오늘의 브리핑 3건 (F-20-07, 2단계)."""
    not_ready("세환", "make_briefing")
