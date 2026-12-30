"""제공 데이터와 시험용 데이터로 내는 점수 (docs/08 3장). 정한 값은 모두 [제안]이다."""

from collections import defaultdict
from collections.abc import Iterator
from decimal import Decimal
from typing import NamedTuple

import numpy as np

from app.detection import rules
from app.detection.engines import Engine, Verdict
from app.detection.rules import NEEDED_DAYS, RECENT_DAYS
from app.detection.windows import Costs, Windows, week_level
from app.settings.service import Settings

# 같은 조합에서 이만큼 안에 있는 것은 한 건으로 본다
SAME_CASE_DAYS = 28
ROUNDS = 5
PLANTS = 20
# 늘어난 크기가 작아 물어볼 까닭이 없는 것은 판정 목록에 넣지 않는다
MIN_SHARE = 0.01

# 명세서 5.1의 처음 기준. 시험용 데이터는 서비스와 같은 기준으로 알린다
SETTINGS = Settings(
    id=0,
    caution_rate=Decimal("0.30"),
    warning_rate=Decimal("0.50"),
    caution_share=Decimal("0.05"),
    warning_share=Decimal("0.10"),
    cost_limit=None,
    group_cautions=True,
    notify_hour=9,
    due_days=7,
    remind_days=2,
)


class Plant(NamedTuple):
    """심은 이상. start 와 end 는 칸 번호이고 end 도 들어간다."""

    row: int
    start: int
    end: int


def top_cases(score: np.ndarray, windows: Windows, count: int) -> np.ndarray:
    """점수가 높은 곳부터 서로 다른 건을 고른다. 예상보다 많지 않은 곳(0 이하)은 고르지 않는다."""
    chosen: list[int] = []
    taken: dict[int, list[int]] = defaultdict(list)
    for i in np.argsort(-score, kind="stable"):
        if len(chosen) == count or score[i] <= 0:
            break
        row, day = windows.rows[i], windows.days[i]
        if all(abs(day - other) > SAME_CASE_DAYS for other in taken[row]):
            taken[row].append(day)
            chosen.append(i)
    return np.array(chosen, dtype=int)


def plant_anomalies(costs: Costs, windows: Windows, seed: int) -> tuple[Costs, list[Plant]]:
    """7~14일 동안 비용을 늘린다. 절반은 1.3~1.5배, 절반은 1.5~3배다."""
    rng = np.random.default_rng(seed)
    last = int(windows.days.max())
    windows = windows.pick(windows.days <= last - RECENT_DAYS + 1)
    rows = np.unique(windows.rows)
    values, plants = costs.values.copy(), []
    for n, row in enumerate(rng.permutation(rows)[: min(PLANTS, max(len(rows) // 2, 1))]):
        start = int(rng.choice(windows.days[windows.rows == row]))
        end = min(start + int(rng.integers(RECENT_DAYS, 15)) - 1, last)
        times = rng.uniform(1.3, 1.5) if n % 2 == 0 else rng.uniform(1.5, 3.0)
        # 쓰지 않는 날이 많은 곳에도 심을 수 있게, 곱하지 않고 하루 평균의 몇 배를 더한다
        daily = costs.values[row, start - 28 : start].mean()
        values[row, start : end + 1] += max(daily, 0) * (times - 1)
        plants.append(Plant(int(row), start, end))
    return costs.with_values(values), plants


def within(windows: Windows, plant: Plant, extra: int = 0) -> np.ndarray:
    days = windows.days
    return (windows.rows == plant.row) & (days >= plant.start) & (days <= plant.end + extra)


def plant_and_judge(
    engine: Engine, costs: Costs, windows: Windows, rounds: int
) -> Iterator[tuple[Costs, list[Plant], np.ndarray, Verdict]]:
    """이상을 심고, 심은 비용이 들어가는 35일만 다시 판단하기를 되풀이한다."""
    for seed in range(rounds):
        planted, plants = plant_anomalies(costs, windows, seed)
        is_touched = np.any([within(windows, one, NEEDED_DAYS - 1) for one in plants], axis=0)
        yield planted, plants, is_touched, engine.judge(planted, windows.pick(is_touched))


def find_plants(windows: Windows, plants: list[Plant], score: np.ndarray) -> list[bool]:
    """심은 수만큼만 알릴 때 심은 이상을 찾았는지. 원래 있던 증가도 이 자리를 두고 겨룬다."""
    alerts = top_cases(score, windows, len(plants))
    limit = score[alerts].min() if len(alerts) else np.inf
    return [bool(score[within(windows, one)].max() >= limit) for one in plants]


def recall(engine: Engine, costs: Costs, windows: Windows, score: np.ndarray) -> float:
    """점수 1. 심은 이상 가운데 찾은 비율. score 는 심기 전의 점수다."""
    found: list[bool] = []
    for _, plants, is_touched, verdict in plant_and_judge(engine, costs, windows, ROUNDS):
        after = score.copy()
        after[is_touched] = verdict.score
        found += find_plants(windows, plants, after)
    return sum(found) / len(found)


def forecast_error(costs: Costs, windows: Windows, verdict: Verdict) -> tuple[float, float] | None:
    """점수 2. 7일 비용의 오차를 모두 더해 실제 비용으로 나눈 값과, 범위 안에 든 비율."""
    if verdict.expected is None:
        return None
    cost, low, high = np.array(verdict.expected, dtype=float).T
    recent = costs.recent(windows)
    is_inside = (low <= recent) & (recent <= high)
    return float(np.abs(recent - cost).sum() / np.abs(recent).sum()), float(is_inside.mean())


def growth_share(costs: Costs, windows: Windows) -> np.ndarray:
    """그날 늘어난 비용 전체에서 차지하는 몫 (명세서 5.1의 비중)."""
    growth = np.maximum(costs.recent(windows) - week_level(costs, windows), 0)
    total = np.bincount(windows.days, weights=growth)[windows.days]
    return np.divide(growth, total, out=np.zeros(len(growth)), where=total > 0)


def top_for_judging(costs: Costs, windows: Windows, score: np.ndarray, count: int = 20) -> Windows:
    """점수 3에 쓸 상위 20건."""
    is_big = growth_share(costs, windows) >= MIN_SHARE
    return windows.pick(top_cases(np.where(is_big, score, 0), windows, count))


def find_alerts(costs: Costs, windows: Windows, verdict: Verdict) -> dict[str, list[list[str]]]:
    """점수 4에 쓸 알림. service 는 서비스의 등급 규칙까지 넘은 것, model 은 모델만 본 것이다."""
    judged = {place: i for i, place in enumerate(zip(windows.rows, windows.days, strict=True))}
    alerts: dict[str, list[list[str]]] = {"service": [], "model": []}
    for day in np.unique(windows.days):
        start = day - NEEDED_DAYS + 1
        numbers = {}
        for row in np.flatnonzero(costs.first <= day):
            i = judged.get((row, day))
            # 모델이 판단하지 않은 조합(새로 생긴 비용)은 서비스의 규칙을 그대로 쓴다
            result = {} if i is None else {"is_over": bool(verdict.is_over[i])}
            if i is not None and verdict.expected is not None:
                result["expected"] = verdict.expected[i]
            numbers[row] = rules.measure(
                [Decimal(f"{cost:.6f}") for cost in costs.values[row, start : day + 1]],
                short_data=False,
                short_pair=bool(costs.first[row] > start),
                **result,
            )
        rules.fill_shares(list(numbers.values()))
        for row, number in numbers.items():
            alert = [*costs.pairs[row], costs.date_of(day).isoformat()]
            if number.is_over:
                alerts["model"].append(alert)
            if rules.grade_of(number, SETTINGS) is not None:
                alerts["service"].append(alert)
    return alerts
