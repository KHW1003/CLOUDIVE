"""아직 만들지 않은 함수를 표시한다. 다 만들면 not_ready 줄을 지운다."""

import logging

from app.common.config import get_config

logger = logging.getLogger(__name__)


def not_ready(owner: str, name: str) -> None:
    """개발할 때는 알려 주기만 하고, 배포한 서버에서는 멈춘다."""
    if get_config().is_prod:
        raise NotImplementedError(f"{name} ({owner})")
    logger.warning("아직 만들지 않은 함수: %s (담당 %s)", name, owner)
