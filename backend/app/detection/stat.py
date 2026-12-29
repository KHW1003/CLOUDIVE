"""통계 기준: 중앙값과 평소 흔들림으로 예상 범위를 정한다 (분석서 8.1의 1번)."""

from collections.abc import Sequence
from decimal import Decimal
from statistics import median
from typing import NamedTuple

NAME = "stat"
WEEK = 7
# 평소 흔들림의 몇 배까지 정상으로 보는지 [제안]
WIDTH = Decimal(3)
# 비용이 늘 똑같으면 흔들림이 0이 된다. 중앙값의 5%는 흔들린다고 본다 [제안]
MIN_SWING = Decimal("0.05")
# 중앙값에서 떨어진 거리를 표준편차 크기로 맞추는 값
TO_STD = Decimal("1.4826")


class Expected(NamedTuple):
    cost: Decimal
    low: Decimal
    high: Decimal


def to_range(middle: Decimal, swing: Decimal) -> Expected:
    """예상 비용과 평소 흔들림으로 범위를 정한다. 비용을 예측하는 모델은 모두 이 규칙을 쓴다."""
    margin = max(swing, abs(middle) * MIN_SWING) * WIDTH
    return Expected(middle, max(middle - margin, Decimal(0)), middle + margin)


def predict(past: Sequence[Decimal]) -> Expected:
    """비교 기간의 하루 비용으로 7일 합계의 예상 범위를 정한다.

    7일씩 묶어 더하면 평일과 주말의 차이가 없어진다.
    """
    weeks = [sum(past[i : i + WEEK], Decimal(0)) for i in range(len(past) - WEEK + 1)]
    middle = median(weeks)
    return to_range(middle, median(abs(week - middle) for week in weeks) * TO_STD)
