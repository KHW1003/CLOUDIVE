"""모델이 함께 쓰는 비용 표. 기준일마다 최근 7일과 그 앞의 비용을 잘라 숫자로 바꾼다."""

from calendar import monthrange
from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import date, timedelta
from typing import NamedTuple

import numpy as np

from app.detection.rules import NEEDED_DAYS, PAST_DAYS, RECENT_DAYS
from app.detection.stat import MIN_SWING, TO_STD

WEEKS = PAST_DAYS // RECENT_DAYS


class Windows(NamedTuple):
    """판단할 곳. 조합의 줄 번호와 기준일의 칸 번호가 짝이다."""

    rows: np.ndarray
    days: np.ndarray

    def pick(self, chosen: np.ndarray) -> "Windows":
        return Windows(self.rows[chosen], self.days[chosen])


@dataclass
class Costs:
    """조합(프로젝트와 서비스)마다 한 줄, 하루에 한 칸. 기록이 없는 날은 0이다."""

    pairs: list[tuple[str, str]]
    start: date
    values: np.ndarray
    # 조합마다 기록이 처음 나온 칸
    first: np.ndarray

    @classmethod
    def build(
        cls,
        daily: Mapping[tuple[str, str], Mapping[date, float]],
        start: date | None = None,
        end: date | None = None,
        first_days: Mapping[tuple[str, str], date] | None = None,
    ) -> "Costs":
        """기간의 일부만 읽어 왔으면 그 기간과, 조합마다 기록이 처음 나온 날을 함께 준다."""
        pairs = sorted(daily)
        start = start or min(min(days) for days in daily.values())
        end = end or max(max(days) for days in daily.values())
        first_days = first_days or {pair: min(daily[pair]) for pair in pairs}
        values = np.zeros((len(pairs), (end - start).days + 1))
        for row, pair in enumerate(pairs):
            for day, cost in daily[pair].items():
                values[row, (day - start).days] = float(cost)
        first = np.array([max((first_days[pair] - start).days, 0) for pair in pairs])
        return cls(pairs, start, values, first)

    @property
    def day_count(self) -> int:
        return self.values.shape[1]

    def date_of(self, day: int) -> date:
        return self.start + timedelta(days=int(day))

    def with_values(self, values: np.ndarray) -> "Costs":
        return replace(self, values=values)

    def slice(self, windows: Windows, oldest: int, newest: int) -> np.ndarray:
        """기준일의 oldest 일 전부터 newest 일 전까지 하루 비용."""
        steps = np.arange(-oldest, -newest + 1)
        return self.values[windows.rows[:, None], windows.days[:, None] + steps]

    def recent(self, windows: Windows) -> np.ndarray:
        return self.slice(windows, RECENT_DAYS - 1, 0).sum(axis=1)

    def past(self, windows: Windows) -> np.ndarray:
        return self.slice(windows, NEEDED_DAYS - 1, RECENT_DAYS)


def find_windows(costs: Costs, first_day: int, last_day: int) -> Windows:
    """기록이 35일 이상이고 비교할 비용이 있는 곳만 고른다. 나머지는 모델이 판단하지 않는다."""
    days = np.arange(max(first_day, NEEDED_DAYS - 1), last_day + 1)
    rows, days = (grid.ravel() for grid in np.meshgrid(np.arange(len(costs.pairs)), days))
    windows = Windows(rows, days).pick(costs.first[rows] <= days - (NEEDED_DAYS - 1))
    return windows.pick(costs.past(windows).sum(axis=1) > 0)


def week_level(costs: Costs, windows: Windows) -> np.ndarray:
    """앞 28일의 한 주 평균. 건의 비교값과 같다."""
    return costs.past(windows).sum(axis=1) / WEEKS


def usual_swing(costs: Costs, windows: Windows) -> tuple[np.ndarray, np.ndarray]:
    """앞 28일에서 7일 합계의 중앙값과 평소 흔들림."""
    past = costs.past(windows)
    weeks = np.lib.stride_tricks.sliding_window_view(past, RECENT_DAYS, axis=1).sum(axis=2)
    middle = np.median(weeks, axis=1)
    swing = np.median(np.abs(weeks - middle[:, None]), axis=1) * float(TO_STD)
    return middle, np.maximum(swing, past.sum(axis=1) / WEEKS * float(MIN_SWING))


def _month_back(day: date) -> int:
    """지난달 같은 때까지의 날 수. 월말은 월말끼리, 월초는 월초끼리 맞춘다."""
    month = day if day.day >= 15 else day.replace(day=1) - timedelta(days=1)
    return monthrange(month.year, month.month)[1]


def _last_month(costs: Costs, windows: Windows) -> np.ndarray:
    """지난달 같은 때에 평소의 몇 배였는지. 기록이 모자라면 비운다."""
    back = np.array([_month_back(costs.date_of(day)) for day in range(costs.day_count)])
    before = Windows(windows.rows, windows.days - back[windows.days])
    known = costs.first[before.rows] <= before.days - (NEEDED_DAYS - 1)
    then = before.pick(known)
    level = week_level(costs, then)
    result = np.full(len(windows.rows), np.nan)
    result[known] = np.divide(
        costs.recent(then), level, out=np.full(len(level), np.nan), where=level > 0
    )
    return result


def past_features(costs: Costs, windows: Windows) -> np.ndarray:
    """최근 7일을 보지 않고 만든 특징. 비용은 한 주 평균으로 나눠 조합마다 다른 크기를 없앤다."""
    past, level = costs.past(windows), week_level(costs, windows)
    middle, swing = usual_swing(costs, windows)
    weeks = past.reshape(len(past), WEEKS, RECENT_DAYS).sum(axis=2)
    dates = [costs.date_of(day) for day in range(costs.day_count)]
    month_day = np.array([day.day for day in dates])
    days_left = np.array([monthrange(day.year, day.month)[1] - day.day for day in dates])
    return np.column_stack(
        [
            weeks / level[:, None],
            middle / level,
            swing / level,
            past.max(axis=1) * RECENT_DAYS / level,
            (past == 0).mean(axis=1),
            _last_month(costs, windows),
            month_day[windows.days],
            days_left[windows.days],
        ]
    )


def shape_features(costs: Costs, windows: Windows) -> np.ndarray:
    """최근 7일이 앞 28일과 얼마나 다른지. 예측하지 않는 모델이 쓴다."""
    past, level = costs.past(windows), week_level(costs, windows)
    week = costs.slice(windows, RECENT_DAYS - 1, 0)
    recent = week.sum(axis=1)
    middle, swing = usual_swing(costs, windows)
    last_month = np.nan_to_num(_last_month(costs, windows), nan=1.0)
    return np.column_stack(
        [
            recent / level,
            (recent - past[:, -RECENT_DAYS:].sum(axis=1)) / level,
            (recent - middle) / swing,
            (week.max(axis=1) - past.max(axis=1)) * RECENT_DAYS / level,
            (week.min(axis=1) - past.min(axis=1)) * RECENT_DAYS / level,
            (week == 0).mean(axis=1) - (past == 0).mean(axis=1),
            recent / level - last_month,
        ]
    )
