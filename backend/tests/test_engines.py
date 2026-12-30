"""탐지 모델 네 가지와 점수 1, 2. DB 없이 돌고, 모델 라이브러리가 없으면 건너뛴다."""

from decimal import Decimal
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")

from app.detection import chosen, rules, stat  # noqa: E402
from app.detection.engines import (  # noqa: E402
    Chronos3,
    all_engines,
    load,
    save,
)
from app.detection.rules import RECENT_DAYS  # noqa: E402
from app.detection.windows import (  # noqa: E402
    Costs,
    find_windows,
    past_features,
)
from app.scoring import scores  # noqa: E402
from tests.fake_costs import DAYS, START, add_jump, make_costs, make_daily  # noqa: E402

TEST_START = 100
JUMP = ("proj-1", "Compute")
LIBRARIES = {"stat": "numpy", "lightgbm": "lightgbm", "chronos3": "chronos", "iforest": "sklearn"}


def get_engine(name: str):
    pytest.importorskip(LIBRARIES[name])
    if name == "chronos3":
        from huggingface_hub import try_to_load_from_cache

        if not try_to_load_from_cache(
            Chronos3.MODEL, "model.safetensors", revision=Chronos3.REVISION
        ):
            pytest.skip("Chronos-3 모델 파일이 없습니다")
    return next(engine for engine in all_engines() if engine.name == name)


@pytest.fixture(scope="module")
def jumped() -> Costs:
    daily = make_daily()
    add_jump(daily, JUMP, start=130, days=10, times=2.5)
    return Costs.build(daily)


@pytest.mark.parametrize("name", LIBRARIES)
def test_engine_finds_a_clear_jump(name: str, jumped: Costs, tmp_path: Path) -> None:
    engine = get_engine(name)
    engine.fit(jumped, TEST_START - 1)
    windows = find_windows(jumped, TEST_START, DAYS - 1)
    verdict = engine.judge(jumped, windows)

    top = windows.pick(scores.top_cases(verdict.score, windows, 1))
    assert jumped.pairs[top.rows[0]] == JUMP
    assert 130 <= top.days[0] <= 145
    # 바로 앞까지 보고 예측하는 모델은 늘어난 비용에 곧 익숙해진다. 하루라도 알리면 된다
    in_jump = (windows.rows == top.rows[0]) & (windows.days >= 130) & (windows.days <= 139)
    assert verdict.is_over[in_jump].any()
    # 평소에는 드물게만 알린다
    before = windows.days < 130
    assert verdict.is_over[before].mean() < 0.2

    if verdict.expected is not None:
        error, inside = scores.forecast_error(
            jumped, windows.pick(before), verdict_of(verdict, before)
        )
        assert error < 0.2
        assert inside > 0.7

    # 저장했다가 불러와도 결과가 같다
    save(engine, tmp_path)
    again = load(name, tmp_path).judge(jumped, windows)
    np.testing.assert_allclose(again.score, verdict.score, rtol=1e-4)


def verdict_of(verdict, chosen):
    expected = [one for one, is_chosen in zip(verdict.expected, chosen, strict=True) if is_chosen]
    return type(verdict)(verdict.score[chosen], verdict.is_over[chosen], expected)


def test_stat_engine_matches_the_service(jumped: Costs) -> None:
    """서비스의 rules.measure 와 채점의 통계 기준이 같은 답을 낸다."""
    windows = find_windows(jumped, 130, 139)
    verdict = get_engine("stat").judge(jumped, windows)
    for i, (row, day) in enumerate(zip(windows.rows, windows.days, strict=True)):
        days = [Decimal(f"{cost:.6f}") for cost in jumped.values[row, day - 34 : day + 1]]
        number = rules.measure(days, short_data=False, short_pair=False)
        assert number.expected_high == verdict.expected[i].high
        assert number.is_over == verdict.is_over[i]


@pytest.mark.parametrize("name", LIBRARIES)
def test_service_judges_like_the_scoring(name: str) -> None:
    """서비스는 하루씩, 읽을 만큼만 읽는다. 그래도 채점할 때와 똑같이 판단해야 한다."""
    engine, daily = get_engine(name), make_daily(projects=2, days=260)
    add_jump(daily, JUMP, start=250, days=10, times=2.5)
    costs = Costs.build(daily)
    engine.fit(costs, TEST_START - 1)
    windows = find_windows(costs, 252, 252)
    verdict = engine.judge(costs, windows)

    base_date = costs.date_of(252)
    start = costs.date_of(253 - chosen.HISTORY_DAYS)
    read = {
        pair: {day: cost for day, cost in days.items() if start <= day <= base_date}
        for pair, days in daily.items()
    }
    judged = chosen.judge(engine, read, dict.fromkeys(daily, START), start, base_date)
    assert len(judged) == len(windows.rows) == len(daily)
    for n, row in enumerate(windows.rows):
        one = judged[costs.pairs[row]]
        assert one.is_over == verdict.is_over[n]
        if verdict.expected:
            assert float(one.expected.high) == pytest.approx(float(verdict.expected[n].high))
    assert judged[JUMP].is_over


def test_service_reads_enough_days() -> None:
    assert chosen.HISTORY_DAYS == Chronos3.LONGEST + RECENT_DAYS


def test_measure_takes_another_model() -> None:
    days = [Decimal(100)] * 28 + [Decimal(130)] * 7
    expected = stat.to_range(Decimal(900), Decimal(10))
    number = rules.measure(days, short_data=False, short_pair=False, expected=expected)
    assert (number.expected_cost, number.is_over) == (900, False)
    assert rules.measure(days, short_data=False, short_pair=False, is_over=False).is_over is False


def test_features_do_not_see_the_answer() -> None:
    costs = make_costs()
    windows = find_windows(costs, 90, 90)
    changed = costs.values.copy()
    changed[:, 84:] *= 5
    np.testing.assert_array_equal(
        past_features(costs, windows), past_features(costs.with_values(changed), windows)
    )


def test_windows_need_35_days_and_past_cost() -> None:
    daily = make_daily(projects=2, days=60)
    late = ("proj-0", "Compute")
    daily[late] = {day: cost for day, cost in daily[late].items() if day.month == 2}
    costs = Costs.build(daily)
    windows = find_windows(costs, 0, costs.day_count - 1)
    assert windows.days.min() == 34
    # 2월 1일은 31번 칸이고, 기록은 60번째 날까지라 35일이 되지 않는다
    assert costs.pairs.index(late) not in windows.rows


def test_top_cases_are_different_cases() -> None:
    costs = make_costs()
    windows = find_windows(costs, 100, 149)
    score = np.where(windows.rows == 0, windows.days / 100, 0)
    # 한 조합의 50일에서 28일보다 떨어진 것은 둘뿐이고, 0점은 고르지 않는다
    assert windows.days[scores.top_cases(score, windows, 5)].tolist() == [149, 120]


class Known:
    """심은 곳에 높은 점수를 주거나(보는 모델), 언제나 같은 점수를 주는(못 보는 모델) 가짜 모델."""

    def __init__(self, costs: Costs, is_blind: bool) -> None:
        self.costs, self.is_blind = costs, is_blind

    def judge(self, costs: Costs, windows):
        added = costs.recent(windows) - self.costs.recent(windows)
        return type("Verdict", (), {"score": np.zeros(len(added)) if self.is_blind else added})


def test_recall_from_zero_to_one() -> None:
    costs = make_costs()
    windows = find_windows(costs, TEST_START, DAYS - 1)
    before = np.zeros(len(windows.rows))
    assert scores.recall(Known(costs, False), costs, windows, before) == 1
    assert scores.recall(Known(costs, True), costs, windows, before) == 0


def test_alerts_follow_the_grade_rule(jumped: Costs) -> None:
    windows = find_windows(jumped, TEST_START, DAYS - 1)
    verdict = get_engine("stat").judge(jumped, windows)
    alerts = scores.find_alerts(jumped, windows, verdict)
    assert [*JUMP, jumped.date_of(136).isoformat()] in alerts["service"]
    assert {tuple(one) for one in alerts["service"]} <= {tuple(one) for one in alerts["model"]}
