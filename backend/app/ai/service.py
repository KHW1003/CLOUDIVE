"""AI 호출과 조사 (담당 세환)."""

import logging
import time
from collections.abc import Collection
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.ai import client, repository
from app.ai.models import LlmCall
from app.ai.rules import find_unknown_numbers
from app.clock.repository import find_app_state
from app.common.codes import DataKind, LlmPurpose
from app.common.config import get_config
from app.common.db import get_engine
from app.common.errors import ApiError
from app.common.stub import not_ready

logger = logging.getLogger(__name__)

TIME_LIMIT = 60
MAX_TRIES = 2
# 프롬프트를 고치면 여기 번호도 올린다. 호출 기록에 남는다 (RQ-AI-04)
PROMPT_VERSIONS = {
    LlmPurpose.INVESTIGATE: "1",
    LlmPurpose.REQUEST_DRAFT: "1",
    LlmPurpose.BRIEFING: "1",
    LlmPurpose.MONTHLY: "1",
}
ONLY_GIVEN_NUMBERS = "\n\n앞의 답에 주어지지 않은 숫자가 있었습니다. 위에 있는 숫자만 쓰십시오."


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
    """LLM 을 부르는 유일한 곳. 부를 때마다 기록을 따로 저장한다.

    prompt 에는 집계한 값만 넣는다. 원본 줄과 두 민감 ID 는 넣지 않는다.
    allowed_numbers 에는 prompt 에 적은 모양 그대로 넣는다. 60.1% 라고 적었으면 60.1 이다.
    output_model 에는 가짜 LLM 이 답으로 쓸 예시(examples)를 적어 둔다.
    """
    if not client.is_ready():
        raise LlmDisabled
    with Session(get_engine()) as db:
        state = find_app_state(db)
        # 제공 데이터는 합계라도 보내지 않는다. 강사님의 답(분석서 D-1)이 오면 고친다
        if state is None or state.data_kind != DataKind.SYNTHETIC:
            raise LlmDisabled
        has_id = repository.has_sensitive_id(db, prompt)

    call = {
        "purpose": purpose,
        "case_id": case_id,
        "called_by": user_id,
        "model_name": get_config().llm_model,
        "prompt_version": PROMPT_VERSIONS[purpose],
    }
    if has_id:
        # 민감 ID 가 든 글은 기록에도 남기지 않는다
        logger.error("LLM 에 보낼 글에 민감 ID 가 있어 보내지 않음: %s", purpose)
        _save(**call, input="(민감 ID가 있어 보내지 않았습니다)", status="failed", duration_ms=0)
        raise LlmFailed

    deadline = time.monotonic() + TIME_LIMIT
    for _ in range(MAX_TRIES):
        output, result = _try_once(prompt, allowed_numbers, output_model, deadline)
        call_id = _save(**call, input=prompt, **result)
        if output is not None:
            return LlmResult(call_id=call_id, output=output)
        if time.monotonic() >= deadline:
            break
        if result["status"] == "wrong_number":
            prompt += ONLY_GIVEN_NUMBERS
    raise LlmFailed


def _save(**values: object) -> int:
    """앞의 일이 취소돼도 남도록 따로 저장한다."""
    with Session(get_engine()) as db:
        call = LlmCall(**values)
        db.add(call)
        db.commit()
        return call.id


def _try_once[Output: BaseModel](
    prompt: str,
    allowed_numbers: Collection[Decimal],
    output_model: type[Output],
    deadline: float,
) -> tuple[Output | None, dict[str, object]]:
    """한 번 부르고 (쓸 수 있는 답, 기록할 값)을 돌려준다. 쓸 수 없으면 답이 None 이다."""
    started = time.monotonic()
    output, reply, error = None, None, None
    try:
        reply = client.send(prompt, output_model, deadline - started)
        output = output_model.model_validate_json(reply.text)
        status = "success"
    except TimeoutError:
        status = "timeout"
    except ValidationError:
        status, error = "failed", "답이 정해진 모양이 아닙니다"
    except Exception as problem:
        # 다른 오류의 문장에는 열쇠나 보낸 글이 들어 있을 수 있어 종류만 남긴다
        is_safe = isinstance(problem, client.LlmError)
        status, error = "failed", str(problem) if is_safe else type(problem).__name__
    finished = time.monotonic()
    if finished > deadline:
        output, status = None, "timeout"
    elif output is not None:
        unknown = find_unknown_numbers(output.model_dump(mode="json"), prompt, allowed_numbers)
        if unknown:
            output, status = None, "wrong_number"
            error = f"계산한 값에 없는 숫자: {', '.join(unknown)}"
    return output, {
        "status": status,
        "error_message": error,
        "output": reply and reply.text,
        "input_tokens": reply and reply.input_tokens,
        "output_tokens": reply and reply.output_tokens,
        "cost": reply and reply.cost,
        "duration_ms": round((finished - started) * 1000),
    }


def investigate_warnings(base_date: date) -> None:
    """새 경고를 자동으로 조사한다 (F-20-06). 한 건이 실패해도 나머지는 계속한다."""
    not_ready("세환", "investigate_warnings")


def make_briefing(base_date: date) -> None:
    """오늘의 브리핑 3건 (F-20-07, 2단계)."""
    not_ready("세환", "make_briefing")
