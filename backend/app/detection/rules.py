"""탐지와 등급의 계산 (명세서 5.1, 5.2). DB 를 쓰지 않는다."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from app.common.codes import Grade
from app.detection import stat
from app.settings.service import Settings

RECENT_DAYS = 7
PAST_DAYS = 28
NEEDED_DAYS = RECENT_DAYS + PAST_DAYS
# 닫은 건을 다시 알리는 기준 (명세서 5.2)
GROWTH_AFTER_CLOSE = Decimal("1.2")
FORGET_DAYS = 28

RATE_UNIT = Decimal("0.0001")
# DB 에 넣을 수 있는 가장 큰 비율. 비교값이 아주 작으면 넘을 수 있다
MAX_RATE = Decimal("99999.9999")


@dataclass
class Numbers:
    result_code: str
    recent_cost: Decimal
    baseline_cost: Decimal | None = None
    expected_cost: Decimal | None = None
    expected_low: Decimal | None = None
    expected_high: Decimal | None = None
    increase_amount: Decimal | None = None
    increase_rate: Decimal | None = None
    share: Decimal | None = None
    is_over: bool = False


def to_rate(value: Decimal) -> Decimal:
    """DB 에 저장하는 자릿수로 맞춘다. 등급도 이 값으로 정해 화면의 숫자와 어긋나지 않게 한다."""
    return min(value.quantize(RATE_UNIT, ROUND_HALF_UP), MAX_RATE)


def to_increase(recent: Decimal, past: Decimal) -> Decimal:
    """최근 7일에서 한 주 평균을 뺀 값."""
    return recent - past * RECENT_DAYS / PAST_DAYS


def measure(
    days: Sequence[Decimal],
    *,
    short_data: bool,
    short_pair: bool,
    expected: stat.Expected | None = None,
    is_over: bool | None = None,
) -> Numbers:
    """한 조합의 35일 비용(오래된 날부터)으로 숫자를 계산한다. 비중은 모든 조합을 본 뒤에 넣는다.

    short_data 는 데이터 전체가, short_pair 는 이 조합의 기록이 35일보다 짧다는 뜻이다.
    expected 와 is_over 는 다른 모델(engines.py)의 결과다. 없으면 통계 기준을 쓴다.
    """
    past, recent = days[:PAST_DAYS], sum(days[PAST_DAYS:], Decimal(0))
    past_total = sum(past, Decimal(0))
    is_new = past_total <= 0
    if short_data or (short_pair and not is_new):
        return Numbers("short_history", recent)

    increase = to_increase(recent, past_total)
    baseline = recent - increase
    expected = expected or stat.predict(past)
    return Numbers(
        result_code="new_cost" if is_new else "normal",
        recent_cost=recent,
        baseline_cost=baseline,
        expected_cost=expected.cost,
        expected_low=expected.low,
        expected_high=expected.high,
        increase_amount=increase,
        increase_rate=None if is_new else to_rate(increase / baseline),
        is_over=recent > expected.high if is_over is None else is_over,
    )


def fill_shares(rows: Sequence[Numbers]) -> None:
    """비중 = 증가액 ÷ 비용이 늘어난 모든 조합의 증가액 합계."""
    grown = [row for row in rows if row.increase_amount is not None and row.increase_amount > 0]
    total = sum((row.increase_amount for row in grown), Decimal(0))
    for row in grown:
        row.share = to_rate(row.increase_amount / total)


def grade_of(row: Numbers, settings: Settings) -> Grade | None:
    """건으로 만들 등급. 기준을 넘지 않았으면 None. row 는 detection_results 의 줄이어도 된다."""
    if not row.is_over or row.increase_amount is None or row.share is None:
        return None
    if settings.cost_limit is not None and row.increase_amount < settings.cost_limit:
        return None
    for grade, rate, share in (
        (Grade.WARNING, settings.warning_rate, settings.warning_share),
        (Grade.CAUTION, settings.caution_rate, settings.caution_share),
    ):
        # 새로 생긴 비용은 증가율이 없어 비중으로만 정한다
        is_fast = row.increase_rate is None or row.increase_rate >= rate
        if is_fast and row.share >= share:
            return grade
    return None


def is_lower(now: Grade | None, before: str) -> bool:
    return now is None or (before == Grade.WARNING and now == Grade.CAUTION)


def should_reopen(
    increase: Decimal, base_date: date, closed_date: date | None, closed_amount: Decimal | None
) -> bool:
    """닫은 건의 조합이 다시 걸렸을 때 새 건을 만들지 정한다."""
    if closed_date is None or closed_amount is None:
        return True
    if (base_date - closed_date).days >= FORGET_DAYS:
        return True
    return increase > closed_amount * GROWTH_AFTER_CLOSE


def split_by_team(
    costs: Mapping[int | None, tuple[Decimal, Decimal]],
) -> list[tuple[int | None, Decimal]]:
    """팀마다 늘어난 비용을 큰 것부터 돌려준다. None 은 태그 없는 몫, 값은 (최근 7일, 앞 28일)이다.

    맨 앞이 담당 팀이다. 같으면 팀이 있는 쪽을 앞에 둔다 (RQ-TAG-05, RQ-FLOW-12).
    """
    shares = [(team, to_increase(recent, past)) for team, (recent, past) in costs.items()]
    return sorted(
        ((team, amount) for team, amount in shares if amount > 0),
        key=lambda share: (-share[1], share[0] is None, share[0] or 0),
    )
