"""탐지 모델 네 가지 (분석서 8.1). 모두 fit 으로 배우고 judge 로 판단해 서로 바꿔 끼울 수 있다.

라이브러리는 requirements-models.txt 에 있고, 쓰는 모델의 것만 불러온다.
"""

import os
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Protocol

import numpy as np

from app.detection import stat
from app.detection.rules import NEEDED_DAYS, RECENT_DAYS
from app.detection.stat import Expected
from app.detection.windows import (
    Costs,
    Windows,
    find_windows,
    past_features,
    shape_features,
    usual_swing,
    week_level,
)


@dataclass
class Verdict:
    """score 는 클수록 이상하다. 모델마다 눈금이 달라 서로 견주지 않는다."""

    score: np.ndarray
    is_over: np.ndarray
    # 예측하지 않는 모델은 비운다
    expected: list[Expected] | None = None


class Engine(Protocol):
    name: str

    def fit(self, costs: Costs, last_day: int) -> None: ...

    def judge(self, costs: Costs, windows: Windows) -> Verdict: ...


class Forecaster:
    """다음 7일의 비용을 예측하고, 범위를 넘으면 이상으로 본다."""

    name: str

    def fit(self, costs: Costs, last_day: int) -> None:
        """미리 배울 것이 없는 모델은 그대로 둔다."""

    def predict(self, costs: Costs, windows: Windows) -> list[Expected]:
        raise NotImplementedError

    def judge(self, costs: Costs, windows: Windows) -> Verdict:
        expected = self.predict(costs, windows)
        cost, _, high = np.array(expected, dtype=float).reshape(-1, 3).T
        recent = costs.recent(windows)
        # 비용이 거의 없던 곳은 범위의 폭이 0이 될 수 있다
        margin = np.maximum(high - cost, week_level(costs, windows) * 0.01)
        return Verdict((recent - cost) / margin, recent > high, expected)


def to_expected(costs: Iterable[float], swings: Iterable[float]) -> list[Expected]:
    return [
        stat.to_range(Decimal(f"{max(cost, 0):.6f}"), Decimal(f"{max(swing, 0):.6f}"))
        for cost, swing in zip(costs, swings, strict=True)
    ]


class Stat(Forecaster):
    """1. 통계 기준. 서비스가 쓰는 계산을 그대로 부른다."""

    name = stat.NAME

    def predict(self, costs: Costs, windows: Windows) -> list[Expected]:
        return [
            stat.predict([Decimal(f"{cost:.6f}") for cost in past]) for past in costs.past(windows)
        ]


class LightGBM(Forecaster):
    """2. 앞의 기록으로 다음 7일이 한 주 평균의 몇 배일지 배운다."""

    name = "lightgbm"
    PARAMS = {
        "objective": "l1",
        "learning_rate": 0.05,
        "num_leaves": 15,
        "min_data_in_leaf": 40,
        "seed": 0,
        "deterministic": True,
        "verbosity": -1,
    }
    ROUNDS = 200
    # 학습 기간의 뒤쪽 이만큼으로 평소 오차를 잰다
    CHECK_PART = 0.25

    def fit(self, costs: Costs, last_day: int) -> None:
        windows = find_windows(costs, 0, last_day)
        split = last_day - int((last_day - NEEDED_DAYS) * self.CHECK_PART)
        late = windows.pick(windows.days > split)
        self.booster = self._train(costs, windows.pick(windows.days <= split - RECENT_DAYS))
        # 평소 흔들림의 몇 배만큼 틀리는지 잰다. 조합마다 재지 않아 처음 보는 조합에도 쓸 수 있다
        error = np.abs(costs.recent(late) - self._cost(costs, late))
        self.error_rate = float(np.median(error / usual_swing(costs, late)[1])) * float(stat.TO_STD)
        self.booster = self._train(costs, windows)

    def _train(self, costs: Costs, windows: Windows):
        import lightgbm

        target = costs.recent(windows) / week_level(costs, windows)
        data = lightgbm.Dataset(past_features(costs, windows), target)
        return lightgbm.train(self.PARAMS, data, num_boost_round=self.ROUNDS)

    def _cost(self, costs: Costs, windows: Windows) -> np.ndarray:
        return self.booster.predict(past_features(costs, windows)) * week_level(costs, windows)

    def predict(self, costs: Costs, windows: Windows) -> list[Expected]:
        swing = usual_swing(costs, windows)[1] * self.error_rate
        return to_expected(self._cost(costs, windows), swing)


class Chronos3(Forecaster):
    """3. 사전학습 모델. 우리 데이터로 배우지 않고 7일 합계의 범위를 바로 예측한다.

    모델 파일은 미리 받아 두고, 돌릴 때는 인터넷에 연결하지 않는다 (분석서 8.1의 규칙 5).
    """

    name = "chronos3"
    MODEL = "amazon/chronos-3-small"
    REVISION = "970fce788f2d59b637d65c748afc6e6ee580a14c"
    # 반년만 본다. 월말이 여섯 번 들어가고, 1년을 볼 때보다 빠르다 [제안]
    LONGEST = 182
    # 정규분포에서 90% 자리는 가운데에서 표준편차의 1.2816배 떨어져 있다
    TO_90 = 1.2816

    _pipeline = None

    def _load(self):
        if Chronos3._pipeline is None:
            os.environ["HF_HUB_OFFLINE"] = "1"
            from chronos import Chronos3Pipeline

            Chronos3._pipeline = Chronos3Pipeline.from_pretrained(
                self.MODEL, revision=self.REVISION, local_files_only=True, device_map="cpu"
            )
        return Chronos3._pipeline

    def predict(self, costs: Costs, windows: Windows) -> list[Expected]:
        if not len(windows.rows):
            return []
        ends = windows.days - RECENT_DAYS + 1
        starts = np.maximum(costs.first[windows.rows], ends - self.LONGEST)
        history = [
            costs.values[row, start:end].astype(np.float32)
            for row, start, end in zip(windows.rows, starts, ends, strict=True)
        ]
        # cross_learning 을 켜면 함께 넣은 다른 조합에 따라 결과가 달라진다
        quantiles, _ = self._load().predict_quantiles(
            history,
            prediction_length=RECENT_DAYS,
            quantile_levels=[0.5, 0.9],
            aggregation="sum",
            cross_learning=False,
        )
        middle, upper = np.array([item[0, 0].numpy() for item in quantiles], dtype=float).T
        return to_expected(middle, (upper - middle) / self.TO_90)


class IForest:
    """4. Isolation Forest. 예측하지 않고 최근 7일의 모양이 특이한지 본다."""

    name = "iforest"
    # 학습 기간에서 가장 특이한 1%를 이상으로 본다 [제안]
    ODD_PART = 0.01

    def fit(self, costs: Costs, last_day: int) -> None:
        from sklearn.ensemble import IsolationForest

        features = shape_features(costs, find_windows(costs, 0, last_day))
        self.forest = IsolationForest(n_estimators=300, random_state=0).fit(features)
        odd = -self.forest.score_samples(features)
        self.middle, self.limit = np.quantile(odd, [0.5, 1 - self.ODD_PART])

    def judge(self, costs: Costs, windows: Windows) -> Verdict:
        odd = -self.forest.score_samples(shape_features(costs, windows))
        score = (odd - self.middle) / (self.limit - self.middle)
        # 비용이 줄어서 특이한 것은 알리지 않는다
        score[costs.recent(windows) <= week_level(costs, windows)] = 0
        return Verdict(score, score > 1)


def all_engines() -> list[Engine]:
    return [Stat(), LightGBM(), Chronos3(), IForest()]


def save(engine: Engine, folder: Path) -> None:
    """배운 것이 있는 모델만 저장한다. folder 는 CLAUDE.md 가 정한 모델 폴더 아래여야 한다."""
    if vars(engine):
        import joblib

        folder.mkdir(parents=True, exist_ok=True)
        joblib.dump(engine, folder / f"{engine.name}.joblib")


def load(name: str, folder: Path) -> Engine:
    """저장한 모델을 불러온다. 우리가 직접 만든 파일만 연다."""
    path = folder / f"{name}.joblib"
    if path.exists():
        import joblib

        return joblib.load(path)
    return next(engine for engine in all_engines() if engine.name == name)
