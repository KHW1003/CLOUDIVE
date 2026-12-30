"""하루만 크게 튄 비용이 얼마나 있는지 센다. 정의서의 "전일 대비, 3시그마"를 따른다.

7일 합계로 보는 지금 기준에 "하루 급증" 규칙을 더할지 정할 때 쓴다. 점수와 순위에는 넣지 않는다.
"""

from collections.abc import Mapping

import numpy as np
import pandas as pd

from app.detection.engines import Stat
from app.detection.rules import RECENT_DAYS
from app.detection.stat import MIN_SWING
from app.detection.windows import find_windows, week_level
from app.scoring.data import PAIR, to_costs
from app.scoring.scores import SETTINGS

UNITS: Mapping[str, list[str]] = {
    "계정": ["account_id"],
    "리소스": ["resource_id"],
    "프로젝트와 서비스": PAIR,
}
SKU = ["service", "sku"]
# 바로 앞의 기록 28개와 견준다. 7개보다 적으면 평소를 알 수 없어 판단하지 않는다
PAST_RECORDS, MIN_RECORDS = 28, 7
SIGMA = 3
# 중앙값의 몇 배인지 나누는 칸
SIZES = [0, 0.1, 0.2, 1 / 3, 3, 5, 10, np.inf]
SIZE_NAMES = ["0.1배 미만", "~0.2배", "~0.33배", "~3배", "~5배", "~10배", "10배 이상"]


def find_spikes(lines: pd.DataFrame, unit: list[str]) -> pd.DataFrame:
    """날마다 모은 비용이 바로 앞 기록보다 늘었고, 앞 기록의 평균 + 3시그마도 넘은 날을 찾는다.

    기록이 없는 날은 0으로 보지 않고 건너뛴다. 쉬었다가 다시 쓴 날을 급증으로 세지 않기 위해서다.
    """
    used = lines[(lines[unit] != "").all(axis=1)]
    days = used.groupby([*unit, "usage_date"], as_index=False)["cost"].sum()
    keys = [days[column] for column in unit]
    before = days["cost"].groupby(keys).shift(1)
    past = before.groupby(keys).rolling(PAST_RECORDS, min_periods=MIN_RECORDS)
    names = list(range(len(unit)))
    mean, swing = past.mean().droplevel(names), past.std().droplevel(names)
    # 늘 같은 비용이 나오던 곳은 조금만 늘어도 걸리므로, 흔들림을 평균의 5%보다 작게 보지 않는다
    limit = mean + SIGMA * np.maximum(swing, mean.abs() * float(MIN_SWING))
    days["is_judged"] = limit.notna()
    days["is_spike"] = (days["cost"] > limit) & (days["cost"] > before)
    return days


def count_caught(days: pd.DataFrame) -> tuple[int, int]:
    """프로젝트와 서비스의 하루 급증 가운데, 그날부터 7일 안에 지금 기준에도 걸린 것을 센다.

    (지금 기준도 판단할 수 있는 급증의 수, 그중 걸린 수)를 돌려준다. 비중은 보지 않는다.
    """
    costs = to_costs(days, "cost")
    windows = find_windows(costs, 0, costs.day_count - 1)
    rate = 1 + float(SETTINGS.caution_rate)
    is_over = Stat().judge(costs, windows).is_over
    is_over &= costs.recent(windows) >= week_level(costs, windows) * rate

    rows, day_count = costs.values.shape
    is_judged = np.zeros((rows, day_count), dtype=bool)
    is_judged[windows.rows, windows.days] = True
    over = np.zeros((rows, day_count + RECENT_DAYS - 1), dtype=bool)
    over[windows.rows, windows.days] = is_over
    is_caught = np.lib.stride_tricks.sliding_window_view(over, RECENT_DAYS, axis=1).any(axis=2)

    spikes = days[days["is_spike"]]
    row_of = {pair: row for row, pair in enumerate(costs.pairs)}
    row = np.array([row_of[pair] for pair in zip(*(spikes[c] for c in PAIR), strict=True)], int)
    day = (spikes["usage_date"] - pd.Timestamp(costs.start)).dt.days.to_numpy()
    known = is_judged[row, day]
    return int(known.sum()), int(is_caught[row, day][known].sum())


def to_times(lines: pd.DataFrame) -> pd.DataFrame:
    """한 줄의 비용, 사용량, 단가가 같은 상품(sku) 중앙값의 몇 배인지 낸다."""
    usage = lines["usage_amount"]
    values = pd.DataFrame(
        {"비용": lines["cost"], "사용량": usage, "단가": lines["cost"] / usage.where(usage > 0)}
    )
    middle = values.groupby([lines[column] for column in SKU]).transform("median")
    return values / middle.where(middle > 0)


def count_sizes(lines: pd.DataFrame) -> dict[str, np.ndarray]:
    """줄의 값을 몇 배인지로 나눠 센다."""
    times = to_times(lines)
    return {name: np.histogram(times[name].dropna(), SIZES)[0] for name in times}
