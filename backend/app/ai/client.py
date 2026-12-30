"""LLM 회사와 주고받는 곳 (담당 세환). 회사가 정해지면(분석서 D-16) send 에 이어 붙인다."""

import json
from dataclasses import dataclass
from decimal import Decimal

from pydantic import BaseModel

from app.common.config import get_config

FAKE = "fake"


class LlmError(Exception):
    """기록에 그대로 남겨도 되는 말만 담는다."""


@dataclass(frozen=True)
class Reply:
    text: str
    input_tokens: int | None = None
    output_tokens: int | None = None
    cost: Decimal | None = None


def is_ready() -> bool:
    """부를 수 있는 LLM 이 있는지. 가짜는 배포한 서버에서 쓰지 않는다."""
    config = get_config()
    return config.llm_enabled and config.llm_model == FAKE and not config.is_prod


def send(prompt: str, output_model: type[BaseModel], timeout: float) -> Reply:
    """LLM 을 한 번 부른다. timeout 초를 넘기면 TimeoutError 를 낸다.

    지금은 가짜뿐이다. output_model 에 적어 둔 예시를 답으로 준다. 토큰을 쓰지 않는다.
    """
    examples = output_model.model_json_schema().get("examples")
    if not examples:
        raise LlmError(f"{output_model.__name__} 에 예시 답(examples)이 없습니다")
    return Reply(json.dumps(examples[0], ensure_ascii=False))
