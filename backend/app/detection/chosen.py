"""설정에서 고른 모델로 하루를 판단한다 (RQ-DETECT-04). 고르는 값은 DETECTION_MODEL 이다.

모델 라이브러리가 없는 서버도 있어, 통계 기준만 쓸 때는 engines.py 를 불러오지 않는다.
"""

import logging
from collections.abc import Mapping
from datetime import date, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import NamedTuple

from sqlalchemy.orm import Session

from app.clock.repository import find_app_state
from app.common.codes import DataKind
from app.common.config import ROOT_DIR, get_config
from app.detection import repository, stat
from app.detection.repository import Pair

logger = logging.getLogger(__name__)

# 가장 길게 보는 Chronos-3 에 맞춘다. 앞의 182일과 최근 7일
HISTORY_DAYS = 189


class Judgement(NamedTuple):
    is_over: bool
    # 예측하지 않는 모델은 비운다. 그때 예상 비용은 통계 기준의 것을 보여 준다
    expected: stat.Expected | None


def model_name() -> str:
    return get_config().detection_model


def judge_day(
    db: Session, base_date: date, first_days: Mapping[Pair, date]
) -> tuple[dict[Pair, Judgement], str | None]:
    """조합마다 고른 모델의 판단과, 모델이 실행되지 않았으면 그 이유.

    결과에 없는 조합은 통계 기준으로 판단한다. 새 비용처럼 모델이 볼 기록이 없는 곳이다.
    """
    if model_name() == stat.NAME:
        return {}, None
    config, state = get_config(), find_app_state(db)
    # 가상 데이터와 제공 데이터에서 배운 모델을 섞어 쓰지 않는다
    folder = ROOT_DIR / config.model_dir / (state.data_kind if state else DataKind.SYNTHETIC)
    start = base_date - timedelta(days=HISTORY_DAYS - 1)
    daily = repository.find_daily_costs(db, start, base_date)
    try:
        engine = _load_engine(config.detection_model, folder)
        return judge(engine, daily, first_days, start, base_date), None
    except Exception as error:
        # 모델이 왜 안 되든 그날의 탐지는 멈추지 않는다 (명세서 5.1).
        # 오류 문장에는 값이 섞일 수 있어 종류만 남긴다
        reason = f"{model_name()}: {type(error).__name__}"
        logger.warning("모델이 실행되지 않아 통계 기준으로 판단함: %s", reason)
        return {}, reason


@lru_cache(maxsize=1)
def _load_engine(name: str, folder: Path):
    from app.detection.engines import load

    return load(name, folder)


def judge(
    engine,
    daily: Mapping[Pair, Mapping[date, Decimal]],
    first_days: Mapping[Pair, date],
    start: date,
    base_date: date,
) -> dict[Pair, Judgement]:
    from app.detection.windows import Costs, find_windows

    if not daily:
        return {}
    costs = Costs.build(daily, start, base_date, first_days)
    windows = find_windows(costs, costs.day_count - 1, costs.day_count - 1)
    verdict = engine.judge(costs, windows)
    return {
        costs.pairs[row]: Judgement(
            bool(verdict.is_over[n]), verdict.expected[n] if verdict.expected else None
        )
        for n, row in enumerate(windows.rows)
    }
