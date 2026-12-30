"""채점 명령어와 태그 추천을 지어낸 파일로 끝까지 돌린다. 모델 라이브러리가 없으면 건너뛴다."""

import json
import sys
from datetime import timedelta
from pathlib import Path

import pytest

pytest.importorskip("numpy")
pd = pytest.importorskip("pandas")
pytest.importorskip("sklearn")
pytest.importorskip("catboost")

from app.common.config import get_config  # noqa: E402
from app.scoring.__main__ import main  # noqa: E402
from app.scoring.data import load_lines  # noqa: E402
from app.tags import suggest  # noqa: E402
from tests.fake_costs import (  # noqa: E402
    START,
    TEAMS,
    add_jump,
    make_daily,
    make_line_rows,
    write_mart,
    write_rows,
)
from tests.test_engines import LIBRARIES, get_engine  # noqa: E402

JUMP = ("proj-1", "Compute")


@pytest.fixture
def folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    for name in ("DATA_DIR", "MODEL_DIR", "SCORE_DIR"):
        monkeypatch.setenv(name, str(tmp_path / name))
    (tmp_path / "DATA_DIR").mkdir()
    get_config.cache_clear()
    yield tmp_path
    get_config.cache_clear()


def run(monkeypatch: pytest.MonkeyPatch, *words: object) -> None:
    monkeypatch.setattr(sys, "argv", ["scoring", *map(str, words)])
    main()


def test_scoring_from_start_to_end(
    folder: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    for name in LIBRARIES:
        get_engine(name)
    monkeypatch.setattr("app.scoring.scores.ROUNDS", 1)
    daily = make_daily(projects=2, days=120)
    add_jump(daily, JUMP, start=105, days=10, times=2.5)
    write_mart(folder / "DATA_DIR" / "mart", daily)
    done = folder / "SCORE_DIR"

    run(monkeypatch, "provided", "mart")
    key = json.loads((done / "key.json").read_text(encoding="utf-8"))
    page = (done / "judging.html").read_text(encoding="utf-8")
    assert key["page"] in page
    # 화면에는 프로젝트의 이름도, 어느 모델이 골랐는지도 없다
    assert "proj-" not in page
    cases = json.loads(page.split("const cases = ")[1].split(";\n")[0])
    assert set(cases[0]) == {"number", "service", "start", "bars", "rate", "share"}
    assert {one["number"] for one in cases} == set(key["models"])

    choices = dict.fromkeys(key["models"], "yes")
    judged = {"page": key["page"], "first": choices, "second": choices, "final": {}}
    (folder / "judged.json").write_text(json.dumps(judged), encoding="utf-8")
    run(monkeypatch, "judged", folder / "judged.json")

    run(monkeypatch, "synthetic", "mart")
    write_rows(
        folder / "answers",
        [
            {
                "project_id": JUMP[0],
                "service": JUMP[1],
                "start_date": (START + timedelta(days=105)).isoformat(),
                "end_date": (START + timedelta(days=114)).isoformat(),
            }
        ],
    )
    sent = done / "synthetic"
    alerts = json.loads((sent / "alerts.json").read_text(encoding="utf-8"))
    for name in alerts:
        table = pd.read_csv(sent / f"{name}.csv")
        assert list(table.columns) == ["usage_date", "project_id", "service", "alert"]
        # 시험 기간 60일의 모든 조합이 한 줄씩 있고, Y 는 알림과 같다
        assert len(table) == 60 * len(daily)
        assert table["usage_date"].min() == (START + timedelta(days=60)).isoformat()
        yes = table[table["alert"] == "Y"][["project_id", "service", "usage_date"]]
        assert sorted(yes.to_numpy().tolist()) == sorted(alerts[name]["service"])
    assert any(one["service"] for one in alerts.values())
    run(monkeypatch, "f1", sent / "alerts.json", folder / "answers")
    run(monkeypatch, "rank", sent / "f1.json")

    printed = capsys.readouterr().out
    assert "규칙대로 고르면" in printed
    assert "proj-" not in printed
    # 배운 것이 있는 모델만 모델 폴더에 저장한다
    saved = {path.stem for path in (folder / "MODEL_DIR" / "provided").iterdir()}
    assert saved == {"lightgbm", "iforest"}


def test_tags_from_start_to_end(
    folder: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    rows = make_line_rows()
    # 같은 번호의 줄, 음수 사용량, 비용이 빈 줄은 뺀다
    bad = [rows[0], rows[1] | {"line_item_id": "x", "usage_amount": -1}]
    bad.append(rows[2] | {"line_item_id": "y", "cost": ""})
    write_rows(folder / "DATA_DIR" / "raw", [*rows, *bad])
    run(monkeypatch, "tags", "raw")
    printed = capsys.readouterr().out
    assert f"뺀 줄 3\n모은 줄 {len(rows)}" in printed
    assert "| tag_team | CatBoost |" in printed
    assert "tag_team 추천: 보류" in printed
    assert not any(word in printed for word in ("proj-", "res-", "acct-"))
    assert (folder / "MODEL_DIR" / "tag_team.joblib").exists()


def test_catboost_learns_what_the_mode_cannot(folder: Path) -> None:
    write_rows(folder / "DATA_DIR" / "raw", make_line_rows())
    lines = load_lines("raw")
    found, model = suggest.compare(lines, "tag_team")
    assert found["catboost"].first > found["in_project"].first + 0.1

    # 프로젝트에서 많이 쓰는 팀은 pay 이지만 Database 는 search 가 쓴다
    known = lines[lines["tag_team"] != ""]
    asked = lines[
        (lines["tag_team"] == "")
        & (lines["project_id"] == "proj-0")
        & (lines["service"] == "Database")
    ]
    assert len(asked)
    table = suggest.find_candidates(asked, known, "tag_team")
    score = model.score(table)
    assert table["tag_team"].iloc[score.argmax()] == "search"
    assert score.max() > suggest.SURE


@pytest.mark.parametrize(("right", "is_trusted"), [(None, False), (0.79, False), (0.8, True)])
def test_exam_needs_80_percent(right: float | None, is_trusted: bool) -> None:
    score = suggest.TagScore(first=0.9, three=1.0, sure=0.5, sure_right=right)
    assert suggest.is_trusted(score) is is_trusted


def test_suggest_only_after_passing_the_exam(folder: Path) -> None:
    def load(pick_team) -> pd.DataFrame:
        rows = make_line_rows(projects=100, resources=2)
        rows = [row | {"tag_team": pick_team(number)} for number, row in enumerate(rows)]
        write_rows(folder / "DATA_DIR" / "raw", rows)
        return load_lines("raw")

    # 한 프로젝트의 두 리소스가 언제나 같은 팀이면 통과한다
    same = suggest.Suggester(load(lambda number: TEAMS[number // 2 % 4]), "tag_team")
    assert same.suggest("proj-1") == [("search", 1.0)]
    assert same.suggest("proj-new") == []

    # 언제나 다른 팀이면, 남은 한 줄만 보고 100% 확신해도 틀리므로 보류한다
    mixed = suggest.Suggester(load(lambda number: TEAMS[number % 4]), "tag_team")
    assert mixed.suggest("proj-1") == []

    # 태그가 하나도 없으면 시험할 수 없어 보류한다
    assert suggest.Suggester(load(lambda number: ""), "tag_team").suggest("proj-1") == []


def test_tags_are_counted_by_original_lines(folder: Path) -> None:
    # 리소스마다 10줄이고, 7줄은 프로젝트의 팀, 3줄은 나머지 세 팀이다
    rows = []
    for row in make_line_rows(projects=6, resources=10):
        own = TEAMS[int(row["project_id"][-1]) % len(TEAMS)]
        for number, team in enumerate([own] * 6 + TEAMS):
            line = {"line_item_id": f"{row['line_item_id']}-{number}", "tag_team": team}
            rows.append(row | line | {"tag_env": "prod"})
    write_rows(folder / "DATA_DIR" / "raw", rows)
    lines = load_lines("raw")
    assert lines["line_count"].sum() == len(rows)
    found, _ = suggest.compare(lines, "tag_team")
    # 줄 수를 세지 않으면 네 팀이 똑같아 보여 0.25 쯤이 된다
    assert found["in_project"].first == pytest.approx(0.7)
    assert found["catboost"].first == pytest.approx(0.7)
    facts = suggest.find_facts(lines, "tag_team")
    assert (facts.values, facts.mixed_projects, facts.mixed_resources) == (4, 1, 1)


def test_spikes_from_start_to_end(
    folder: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    # 날마다 100이 나오는 세 곳. 하나는 60일째 하루만 2배, 하나는 60일째부터 7일 내내 2배다
    times = {0: {60: 2}, 1: dict.fromkeys(range(60, 67), 2), 2: {}}
    rows = [
        make_line_rows(projects=3, resources=1)[place]
        | {
            "line_item_id": f"line-{place}-{day}",
            "account_id": f"acct-{place}",
            "usage_date": (START + timedelta(days=day)).isoformat(),
            "cost": 100 * jumps.get(day, 1),
        }
        for place, jumps in times.items()
        for day in range(90)
        # 이틀을 쉬었다가 다시 쓴 날은 급증이 아니다
        if (place, day) not in {(2, 40), (2, 41)}
    ]
    # 하루만 12배인 줄이 있지만 앞 기록이 7개보다 적어 판단하지 않는다
    rows += [
        rows[0]
        | {"line_item_id": f"new-{n}", "project_id": "proj-9", "account_id": "acct-9"}
        | {"resource_id": "res-9", "usage_date": rows[n]["usage_date"], "cost": cost}
        for n, cost in enumerate([100, 100, 1200])
    ]
    write_rows(folder / "DATA_DIR" / "raw", rows)
    run(monkeypatch, "spikes", "raw")
    printed = capsys.readouterr().out
    # 곳마다 앞 7일은 판단하지 않는다: 83 + 83 + 81
    for unit in ("계정", "리소스", "프로젝트와 서비스"):
        assert f"| {unit} | 4 | 247 | 2 | 0.008 | 0.0 |" in printed
    # 하루만 튄 것은 7일 합계로는 14%만 늘어 지금 기준이 놓친다
    assert "급증 2건 / 그중 지금 기준도 잡은 것 1건" in printed
    assert "| 비용 | 0 | 0 | 0 | 270 | 0 | 0 | 1 |" in printed
    assert not any(word in printed for word in ("proj-", "res-", "acct-"))


def test_unused_from_start_to_end(
    folder: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    # 같은 상품을 쓰는 여섯 곳이 40일 동안 날마다 사용량 100, 비용 100이다
    rows = [
        make_line_rows(projects=6, resources=1)[place]
        | {
            "line_item_id": f"line-{place}-{day}",
            "usage_date": (START + timedelta(days=day)).isoformat(),
            "usage_amount": 100,
            "cost": 100,
        }
        for place in range(6)
        for day in range(40)
    ]
    for row in rows[:40]:  # 0번은 내내 안 쓰는데 비용은 그대로다
        row["usage_amount"] = 2
    for row in rows[40:80:10]:  # 1번은 열흘에 하루만 안 쓴다
        row["usage_amount"] = 2
    rows[85]["cost"] = 700  # 2번은 하루만 비용이 7배다
    # 다른 상품은 네 곳뿐이라 판단하지 않는다
    rows += [
        row | {"line_item_id": f"other-{n}", "sku": "other"} for n, row in enumerate(rows[:160])
    ]
    write_rows(folder / "DATA_DIR" / "raw", rows)
    run(monkeypatch, "unused", "raw")
    printed = capsys.readouterr().out
    assert "비용에서 차지하는 비율 1.000" in printed
    for unit in ("프로젝트·서비스·sku", "리소스"):
        # 하루씩 흩어진 것은 28일 합계로는 찾지 못하고 하루로 보면 찾는다
        assert f"| {unit} | 28일 | 6 | 1 (1) | 1 (1) | 1 (1) | 1 (1) |" in printed
        assert f"| {unit} | 1일 | 6 | 2 (1) | 2 (1) | 2 (1) | 2 (1) |" in printed
    # 0번 80줄과 1번 8줄은 사용량이 적고, 2번 2줄은 비용이 많다
    assert "| 10배 이상 | 88 | 0 | 0 | 0 |" in printed
    assert "| 5~10배 | 0 | 2 | 0 | 0 |" in printed
    # 비싼 줄이 0번은 모두, 1번은 10%, 2번은 40줄에 하나다
    assert "| 10배 이상 | 1 | 0 | 0 | 1 |" in printed
    assert "| 5~10배 | 1 | 0 | 0 | 0 |" in printed
    assert not any(word in printed for word in ("proj-", "res-", "acct-"))


def test_error_message_hides_values(
    folder: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    def fail(name: str) -> None:
        raise ValueError("proj-secret")

    monkeypatch.setattr("app.scoring.data.load_costs", fail)
    with pytest.raises(SystemExit) as stopped:
        run(monkeypatch, "provided", "mart")
    assert str(stopped.value).startswith("오류: ValueError (__main__.py:")
    assert "proj-secret" not in str(stopped.value) + capsys.readouterr().out
