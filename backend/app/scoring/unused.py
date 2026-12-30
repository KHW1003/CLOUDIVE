"""비용은 나가는데 거의 쓰지 않는 곳이 얼마나 있는지 센다 (명세서 5.1 "안 쓰는 곳").

명세서의 기준값을 정할 때 쓴다. 점수와 순위에는 넣지 않는다.
"""

import numpy as np
import pandas as pd

from app.scoring.data import PAIR
from app.scoring.spikes import SKU, to_times

UNITS = {"프로젝트·서비스·sku": [*PAIR, "sku"], "리소스": ["resource_id", *SKU]}
# 명세서의 기준은 리소스 단위로 28일, 30% 이하, 비용 50% 이상, 같은 상품 5곳 이상이다
WINDOWS = (28, 7, 1)
USAGE_LIMITS = (0.05, 0.1, 0.2, 0.3)
MIN_COST = 0.5
MIN_PLACES = 5
# 분석서 D-4: 10일 이상 기록된 리소스가 비용의 절반 이상이면 리소스 단위로 본다
MIN_DAYS = 10

# 단가가 비싼 줄을 나누는 칸과, 한 리소스의 줄 가운데 그런 줄의 비율을 나누는 칸
PRICES = {"5~10배": (5, 10), "10배 이상": (10, np.inf)}
RATES = [0, 0.1, 0.5, 0.9, 1]
RATE_NAMES = ["10% 이하", "~50%", "~90%", "90% 넘음"]


def long_resource_share(lines: pd.DataFrame) -> float:
    """10일 이상 기록된 리소스가 전체 비용에서 차지하는 비율."""
    used = lines[lines["resource_id"] != ""].groupby("resource_id")
    is_long = used["usage_date"].nunique() >= MIN_DAYS
    return float(used["cost"].sum()[is_long].sum() / lines["cost"].sum())


def compare_places(
    lines: pd.DataFrame, unit: list[str], window: int
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """최근 며칠의 사용량과 비용이 같은 상품을 쓰는 곳들의 중앙값의 몇 배인지 낸다.

    한 줄이 한 곳, 한 칸이 기준일 하루다. 판단하지 않는 칸은 NaN 이다.
    """
    used = lines[(lines[unit] != "").all(axis=1) & lines["usage_amount"].notna()]
    daily = used.groupby([*unit, "usage_date"])[["usage_amount", "cost"]].sum()
    days = pd.date_range(used["usage_date"].min(), used["usage_date"].max())
    times = []
    for name in ("usage_amount", "cost"):
        by_day = daily[name].unstack("usage_date").reindex(columns=days)
        # 그동안 기록이 하나도 없는 곳은 NaN 으로 남아 중앙값에도 들어가지 않는다
        total = by_day.T.rolling(window, min_periods=1).sum().T.iloc[:, window - 1 :]
        same_sku = total.groupby(level=SKU)
        middle, count = same_sku.transform("median"), same_sku.transform("count")
        times.append(total / middle.where((middle > 0) & (count >= MIN_PLACES)))
    return times[0], times[1]


def count_unused(usage: pd.DataFrame, cost: pd.DataFrame) -> list[tuple[int, int]]:
    """사용량 기준마다 (한 번이라도 걸린 곳, 마지막 날에 걸린 곳)을 센다."""
    counts = []
    for limit in USAGE_LIMITS:
        is_found = (usage <= limit) & (cost >= MIN_COST)
        counts.append((int(is_found.any(axis=1).sum()), int(is_found.iloc[:, -1].sum())))
    return counts


def count_reasons(lines: pd.DataFrame) -> dict[str, list[int]]:
    """단가가 비싼 줄이 사용량이 적어서인지, 비용이 많아서인지 센다."""
    times = to_times(lines)
    is_few, is_many = times["사용량"] < 1 / 3, times["비용"] >= 3
    return {
        name: [
            int((is_high & mask).sum())
            for mask in (is_few & ~is_many, is_many & ~is_few, is_few & is_many, ~is_few & ~is_many)
        ]
        for name, is_high in _expensive(times).items()
    }


def count_rates(lines: pd.DataFrame) -> dict[str, np.ndarray]:
    """단가가 비싼 줄이 몇몇 리소스에 몰렸는지, 여러 리소스에 흩어졌는지 센다."""
    has_id = lines["resource_id"] != ""
    result = {}
    for name, is_high in _expensive(to_times(lines)).items():
        rate = is_high[has_id].groupby(lines.loc[has_id, "resource_id"]).mean()
        bins = pd.cut(rate[rate > 0], RATES, labels=RATE_NAMES)
        result[name] = bins.value_counts(sort=False).to_numpy()
    return result


def _expensive(times: pd.DataFrame) -> dict[str, pd.Series]:
    price = times["단가"]
    return {name: (price >= low) & (price < high) for name, (low, high) in PRICES.items()}
