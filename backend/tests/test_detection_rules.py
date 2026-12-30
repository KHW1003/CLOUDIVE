"""탐지와 등급의 계산. DB 없이 돈다. 값은 모두 지어낸 것이다."""

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.common.codes import Grade
from app.detection import rules, stat
from app.detection.rules import Numbers
from app.settings.service import Settings

DAY = date(2026, 11, 20)
SETTINGS = Settings(
    id=1,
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


def costs(past: str, recent: str) -> list[Decimal]:
    return [Decimal(past)] * 28 + [Decimal(recent)] * 7


def measure(past: str, recent: str, **flags: bool) -> Numbers:
    return rules.measure(costs(past, recent), **{"short_data": False, "short_pair": False} | flags)


def test_numbers_of_one_pair() -> None:
    row = measure("100", "130")
    assert (row.recent_cost, row.baseline_cost, row.increase_amount) == (910, 700, 210)
    assert row.increase_rate == Decimal("0.3000")
    assert row.result_code == "normal"
    assert row.is_over


@pytest.mark.parametrize(
    ("recent", "share", "grade"),
    [
        ("129", "1", None),
        ("130", "1", Grade.CAUTION),
        ("149", "1", Grade.CAUTION),
        ("150", "1", Grade.WARNING),
        # 비중이 모자라면 등급이 내려가거나 건이 되지 않는다
        ("150", "0.0999", Grade.CAUTION),
        ("150", "0.0499", None),
        ("130", "0.05", Grade.CAUTION),
        ("90", None, None),
    ],
)
def test_grade(recent: str, share: str | None, grade: Grade | None) -> None:
    row = measure("100", recent)
    row.share = Decimal(share) if share else None
    assert rules.grade_of(row, SETTINGS) == grade


def test_grade_needs_model_and_limit() -> None:
    row = measure("100", "150")
    row.share = Decimal(1)
    limited = SETTINGS.model_copy(update={"cost_limit": Decimal(351)})
    assert row.increase_amount == 350
    assert rules.grade_of(row, limited) is None
    limited = SETTINGS.model_copy(update={"cost_limit": Decimal(350)})
    assert rules.grade_of(row, limited) == Grade.WARNING
    row.is_over = False
    assert rules.grade_of(row, SETTINGS) is None


def test_new_cost_is_graded_by_share_only() -> None:
    row = measure("0", "10", short_pair=True)
    assert row.result_code == "new_cost"
    assert row.increase_rate is None
    for share, grade in (("0.04", None), ("0.05", Grade.CAUTION), ("0.10", Grade.WARNING)):
        row.share = Decimal(share)
        assert rules.grade_of(row, SETTINGS) == grade


@pytest.mark.parametrize("flags", [{"short_data": True}, {"short_pair": True}])
def test_short_history_is_not_judged(flags: dict[str, bool]) -> None:
    row = measure("100", "900", **flags)
    assert row.result_code == "short_history"
    assert row.increase_amount is None
    assert rules.grade_of(row, SETTINGS) is None


def test_new_cost_is_not_judged_when_all_data_is_short() -> None:
    assert measure("0", "10", short_data=True, short_pair=True).result_code == "short_history"


def test_share_counts_only_growing_pairs() -> None:
    rows = [measure("100", "130"), measure("100", "110"), measure("100", "20")]
    rules.fill_shares(rows)
    assert [row.share for row in rows] == [Decimal("0.75"), Decimal("0.25"), None]


def test_no_growth_has_no_share() -> None:
    rows = [measure("100", "100"), measure("100", "0")]
    rules.fill_shares(rows)
    assert [row.share for row in rows] == [None, None]


def test_rate_fits_the_column() -> None:
    assert measure("0.000001", "900").increase_rate == rules.MAX_RATE


def test_expected_range_follows_usual_swing() -> None:
    steady = stat.predict([Decimal(100)] * 28)
    assert steady == (700, 595, 805)
    # 평일과 주말의 차이는 7일로 묶으면 없어진다
    assert stat.predict(([Decimal(120)] * 5 + [Decimal(50)] * 2) * 4) == steady
    # 원래 크게 오르내리던 곳은 범위가 넓다
    wild = stat.predict([Decimal(60 if n // 7 % 2 else 140) for n in range(28)])
    assert wild.high > steady.high
    assert wild.low >= 0


@pytest.mark.parametrize(
    ("days", "increase", "again"),
    [(1, "120", False), (1, "120.01", True), (27, "120", False), (28, "1", True)],
)
def test_reopen(days: int, increase: str, again: bool) -> None:
    today = DAY + timedelta(days=days)
    assert rules.should_reopen(Decimal(increase), today, DAY, Decimal(100)) is again


def test_team_shares() -> None:
    def split(**teams: tuple[int, int]) -> list[tuple[int | None, Decimal]]:
        keys = {"none": None, "pay": 1, "chat": 2}
        values = {keys[name]: (Decimal(new), Decimal(old)) for name, (new, old) in teams.items()}
        return rules.split_by_team(values)

    # 줄어든 팀은 몫이 없다
    assert split(pay=(100, 200), chat=(300, 400), none=(10, 400)) == [(2, 200), (1, 50)]
    # 태그 없는 몫이 가장 크면 맨 앞이 None 이라 "확인 부서 미정"이 된다
    assert split(pay=(100, 200), none=(300, 400))[0] == (None, 200)
    assert split(pay=(100, 0), none=(100, 0))[0] == (1, 100)
