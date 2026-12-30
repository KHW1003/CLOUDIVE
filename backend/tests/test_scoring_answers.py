"""판정과 정답으로 내는 점수. 모델 라이브러리 없이 돈다. 값은 모두 지어낸 것이다."""

from datetime import date
from pathlib import Path

import pytest

from app.scoring import answers
from app.scoring.answers import ScoreError

PAIR = ("proj-1", "Compute")
PLANTED = [(PAIR, date(2026, 5, 10), date(2026, 5, 16))]


def alerts(*days: int, pair: tuple[str, str] = PAIR) -> list[list[str]]:
    return [[*pair, date(2026, 5, day).isoformat()] for day in days]


@pytest.mark.parametrize(
    ("alerted", "expected"),
    [
        # 심은 기간 안에서 하루라도 알리면 찾은 것이다
        (alerts(16), (1, 0, 0)),
        (alerts(12, 13, 14), (1, 0, 0)),
        # 기간이 끝난 뒤에만 알리면 놓쳤지만, 심은 비용이 섞인 6일까지는 잘못 알린 것이 아니다
        (alerts(17, 22), (0, 1, 0)),
        (alerts(23), (0, 1, 1)),
        # 이어진 날은 한 건, 끊기면 두 건이다
        (alerts(1, 2, 3, 5, 12), (1, 0, 2)),
        (alerts(12, pair=("proj-2", "Compute")), (0, 1, 1)),
        ([], (0, 1, 0)),
    ],
)
def test_f1_counts(alerted: list[list[str]], expected: tuple[int, int, int]) -> None:
    score = answers.score_f1(alerted, PLANTED)
    assert (score["found"], score["missed"], score["wrong"]) == expected


def test_f1_value() -> None:
    # 하나 찾고 하나 놓치고 하나 잘못 알렸다
    planted = [*PLANTED, (("proj-3", "Storage"), date(2026, 5, 1), date(2026, 5, 7))]
    assert answers.score_f1(alerts(1, 12), planted)["f1"] == pytest.approx(0.5)


def test_answers_file(tmp_path: Path) -> None:
    path = tmp_path / "answers"
    path.write_text(
        "project_id,service,start_date,end_date,kind\nproj-1,Compute,2026-05-10,2026-05-16,x\n",
        encoding="utf-8",
    )
    assert answers.read_answers(path) == PLANTED


KEY = {
    "page": "a",
    "models": {"1": ["stat", "lightgbm"], "2": ["stat"], "3": ["lightgbm"], "4": ["stat"]},
}


def test_judged_score() -> None:
    judged = {
        "page": "a",
        "first": {"1": "yes", "2": "no", "3": "yes", "4": "yes"},
        "second": {"1": "yes", "2": "no", "3": "no", "4": "no"},
        "final": {"3": "unknown", "4": "yes"},
    }
    result = answers.score_judged(KEY, judged)
    assert result["scores"]["stat"] == pytest.approx(2 / 3)
    # "모르겠다"는 점수에서 뺀다
    assert result["scores"]["lightgbm"] == 1
    assert result["scores"]["iforest"] is None
    assert (result["agreement"], result["excluded"], result["total"]) == (0.5, 1, 4)


@pytest.mark.parametrize(
    "judged",
    [
        {"page": "b", "first": {}, "second": {}, "final": {}},
        {"page": "a", "first": {"1": "yes"}, "second": {}, "final": {}},
        {
            "page": "a",
            "first": dict.fromkeys("1234", "yes"),
            "second": dict.fromkeys("1234", "no"),
            "final": {},
        },
    ],
)
def test_unfinished_judging_is_refused(judged: dict) -> None:
    with pytest.raises(ScoreError):
        answers.score_judged(KEY, judged)


def test_ranks_share_ties_and_skip_missing() -> None:
    scores = {"stat": 0.5, "lightgbm": 0.9, "chronos3": 0.5, "iforest": None}
    assert answers.to_ranks(scores, is_higher_better=True) == {
        "stat": 2.5,
        "lightgbm": 1,
        "chronos3": 2.5,
    }
    assert answers.to_ranks(scores, is_higher_better=False)["lightgbm"] == 3


def scores(*values: float | None) -> dict[str, float | None]:
    return dict(zip(answers.NAMES, values, strict=True))


def test_table_picks_the_best_model() -> None:
    table = answers.make_table(
        [
            scores(0.5, 0.9, 0.7, 0.6),
            scores(0.3, 0.1, 0.2, None),
            scores(0.5, 0.9, 0.7, 0.6),
            scores(0.5, 0.9, 0.7, 0.6),
        ]
    )
    assert "| LightGBM | 0.900 | 0.100 | 0.900 | 0.900 | 1.00 |" in table
    assert "| Isolation Forest | 0.600 | - | 0.600 | 0.600 | 3.00 |" in table
    assert table.endswith("LightGBM")


def test_close_rank_keeps_the_easier_model() -> None:
    better, worse = scores(0.9, 0.8, 0.1, 0.1), scores(0.8, 0.9, 0.1, 0.1)
    # 통계 기준과 LightGBM 의 평균 순위가 같다
    table = answers.make_table([better, scores(0.1, 0.2, 0.3, None), worse, worse])
    assert table.endswith("통계 기준")
