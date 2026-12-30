"""탐지 결과와 건을 DB 에 저장하는 것 (명세서 5.2). 값은 모두 지어낸 것이다."""

from collections.abc import Callable, Iterator
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.models import Team
from app.cases.models import Case, CaseTeamShare
from app.cli import seed_dev
from app.clock.models import AppState
from app.common.config import get_config
from app.costs.models import CostDaily
from app.data.models import LoadRun
from app.detection import chosen, service
from app.detection.models import DetectionResult, DetectionRun
from app.detection.service import backfill, detect, update_cases
from app.notices.models import Notification

DAY = date(2026, 11, 20)
Spend = Callable[..., None]


def day(offset: int) -> date:
    return DAY + timedelta(days=offset)


@pytest.fixture
def events(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    seen: list[str] = []
    monkeypatch.setattr(service, "add_event", lambda db, **event: seen.append(event["event_type"]))
    return seen


@pytest.fixture
def spend(db: Session, events: list[str]) -> Spend:
    """first 일부터 last 일까지 하루에 cost 씩 쓴다. 0 이 DAY 다."""
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="a", mart_hash="b")
    db.add_all([load, Team(code="pay", name="결제팀"), Team(code="chat", name="채팅팀")])
    db.flush()

    def run(first: int, last: int, cost: int, project: str = "결제", team: str | None = "pay"):
        db.add_all(
            CostDaily(
                load_run_id=load.id,
                usage_date=day(offset),
                project_id=project,
                service="Compute",
                tag_team=team,
                total_cost=cost,
            )
            for offset in range(first, last + 1)
        )
        db.flush()

    return run


def run_day(db: Session, offset: int) -> int:
    run_id = detect(db, day(offset))
    update_cases(db, run_id)
    return run_id


def count(db: Session, table: type) -> int:
    return db.scalar(select(func.count()).select_from(table))


def team_name(db: Session, team_id: int | None) -> str | None:
    return None if team_id is None else db.get_one(Team, team_id).name


def close(db: Session, case: Case, **values) -> None:
    case.status = "closed"
    case.closed_date = DAY
    case.closed_amount = case.increase_amount
    for name, value in values.items():
        setattr(case, name, value)
    db.flush()


def test_new_case(db: Session, spend: Spend, events: list[str]) -> None:
    spend(-60, -7, 10)
    spend(-6, 0, 15)
    spend(-60, 0, 10, project="채팅")
    run_id = run_day(db, 0)

    case = db.scalars(select(Case)).one()
    assert (case.project_id, case.grade, case.status) == ("결제", "warning", "new")
    assert (case.found_date, case.warned_date, case.increase_amount) == (DAY, DAY, 35)
    assert (team_name(db, case.team_id), case.team_source) == ("결제팀", "tag")
    assert events == ["found"]
    # 기준을 넘지 않은 조합도 저장한다
    results = db.scalars(select(DetectionResult).where(DetectionResult.run_id == run_id)).all()
    assert {row.project_id: row.is_over for row in results} == {"결제": True, "채팅": False}
    run = db.get_one(DetectionRun, run_id)
    assert (run.status, run.kind, run.model_name) == ("done", "daily", "stat")
    assert run.used_fallback is False


def test_same_day_twice(db: Session, spend: Spend, events: list[str]) -> None:
    spend(-60, -7, 10)
    spend(-6, 0, 15)
    assert run_day(db, 0) == run_day(db, 0)
    assert (count(db, DetectionRun), count(db, DetectionResult), count(db, Case)) == (1, 1, 1)
    assert count(db, CaseTeamShare) == 1
    assert events == ["found"]


def test_open_case_is_refreshed(db: Session, spend: Spend, events: list[str]) -> None:
    spend(-60, -7, 10)
    spend(-6, 1, 14)
    run_day(db, 0)
    case = db.scalars(select(Case)).one()
    assert (case.grade, case.increase_amount, case.warned_date) == ("caution", 28, None)
    run_id = run_day(db, 1)
    assert count(db, Case) == 1
    assert (case.run_id, case.increase_amount) == (run_id, 27)
    assert (case.grade, case.found_date, case.is_declining) == ("caution", DAY, False)
    assert events == ["found"]


def test_caution_becomes_warning(db: Session, spend: Spend, events: list[str]) -> None:
    spend(-60, -7, 10)
    spend(-6, 0, 13)
    spend(1, 7, 20)
    run_day(db, 0)
    run_day(db, 7)
    run_day(db, 7)
    case = db.scalars(select(Case)).one()
    assert (case.grade, case.found_date, case.warned_date) == ("warning", DAY, day(7))
    assert events == ["found", "grade_up"]


@pytest.mark.parametrize(("cost", "grade"), [(15, "warning"), (13, "caution")])
def test_grade_is_kept_when_falling(
    db: Session, spend: Spend, events: list[str], cost: int, grade: str
) -> None:
    spend(-60, -7, 10)
    spend(-6, 0, cost)
    spend(1, 7, 10)
    run_day(db, 0)
    run_day(db, 7)
    case = db.scalars(select(Case)).one()
    assert (case.grade, case.is_declining) == (grade, True)
    assert events == ["found"]


@pytest.mark.parametrize(("cost", "cases"), [(15, 1), (30, 2)])
def test_closed_case_needs_more_growth(db: Session, spend: Spend, cost: int, cases: int) -> None:
    spend(-60, -7, 10)
    spend(-6, 0, 15)
    spend(1, 1, cost)
    run_day(db, 0)
    close(db, db.scalars(select(Case)).one())
    # 닫을 때의 증가액은 35 이고, 하루 뒤에는 33.75 와 48.75 다. 둘 다 기준은 넘는다
    run_id = run_day(db, 1)
    result = db.scalars(select(DetectionResult).where(DetectionResult.run_id == run_id)).one()
    assert (result.is_over, result.increase_rate > Decimal("0.3")) == (True, True)
    assert count(db, Case) == cases


@pytest.mark.parametrize(("closed_on", "cases"), [(1, 1), (0, 2)])
def test_closed_case_is_forgotten(db: Session, spend: Spend, closed_on: int, cases: int) -> None:
    spend(-60, -7, 10)
    spend(-6, 21, 13)
    spend(22, 28, 17)
    run_day(db, 0)
    case = db.scalars(select(Case)).one()
    close(db, case, closed_date=day(closed_on), closed_amount=1000)
    run_day(db, 28)
    assert count(db, Case) == cases


def test_team_is_the_largest_share(db: Session, spend: Spend) -> None:
    spend(-60, 0, 10, team="pay")
    spend(-6, 0, 3, team="pay")
    spend(-6, 0, 5, team="chat")
    run_day(db, 0)
    case = db.scalars(select(Case)).one()
    shares = db.scalars(select(CaseTeamShare).order_by(CaseTeamShare.increase_amount.desc()))
    names = [(team_name(db, share.team_id), share.increase_amount) for share in shares]
    assert names == [("채팅팀", 35), ("결제팀", 21)]
    assert team_name(db, case.team_id) == "채팅팀"


def test_unknown_team(db: Session, spend: Spend) -> None:
    spend(-60, 0, 10, team="pay")
    spend(-6, 0, 4, team=None)
    spend(-6, 0, 4, team="없는팀")
    run_day(db, 0)
    case = db.scalars(select(Case)).one()
    assert (case.team_id, case.team_source) == (None, None)
    # 태그가 없는 것과 모르는 팀은 한 줄로 모은다
    assert db.scalars(select(CaseTeamShare)).one().increase_amount == 56


def test_new_and_short_pairs(db: Session, spend: Spend) -> None:
    spend(-60, 0, 10)
    spend(-3, 0, 10, project="새 비용")
    spend(-20, 0, 10, project="기록 부족")
    run_day(db, 0)
    codes = {row.project_id: row.result_code for row in db.scalars(select(DetectionResult))}
    assert codes == {"결제": "normal", "새 비용": "new_cost", "기록 부족": "short_history"}
    assert db.scalars(select(Case)).one().project_id == "새 비용"


def test_later_days_are_not_read(db: Session, spend: Spend) -> None:
    spend(-60, 0, 10)
    spend(1, 5, 900)
    run_day(db, 0)
    assert db.scalars(select(DetectionResult)).one().recent_cost == 70
    assert count(db, Case) == 0


def test_backfill(db: Session, spend: Spend) -> None:
    db.add(AppState(data_kind="synthetic", start_date=DAY, base_date=DAY, last_date=day(10)))
    spend(-80, -7, 10)
    spend(-6, 0, 15)
    backfill(db)
    backfill(db)
    runs = db.scalars(select(DetectionRun).order_by(DetectionRun.base_date)).all()
    assert (len(runs), runs[0].base_date, runs[-1].base_date) == (35, day(-34), DAY)
    assert {(run.kind, run.status) for run in runs} == {("backfill", "done")}
    # 숫자만 저장하고 건은 만들지 않는다
    assert (count(db, DetectionResult), count(db, Case)) == (35, 0)


@pytest.fixture
def use_model(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[Callable[..., Path]]:
    """모델을 고르고, 배운 모델을 넣어 둘 빈 폴더를 돌려준다."""

    def clear() -> None:
        get_config.cache_clear()
        chosen._load_engine.cache_clear()

    def run(name: str) -> Path:
        monkeypatch.setenv("DETECTION_MODEL", name)
        monkeypatch.setenv("MODEL_DIR", str(tmp_path))
        clear()
        return tmp_path / "synthetic"

    yield run
    monkeypatch.undo()
    clear()


@pytest.mark.parametrize("name", ["stat", "lightgbm", "chronos3", "iforest"])
def test_every_model_runs_the_same_flow(
    db: Session, spend: Spend, events: list[str], use_model, name: str
) -> None:
    pytest.importorskip("numpy")
    from app.detection.engines import save
    from tests.fake_costs import DAYS, make_costs
    from tests.test_engines import get_engine

    engine = get_engine(name)
    engine.fit(make_costs(), DAYS - 1)
    save(engine, use_model(name))
    spend(-100, -7, 10)
    spend(-6, 0, 20)
    spend(-100, 0, 10, project="채팅")
    spend(-3, 0, 10, project="새 비용")
    run_id = run_day(db, 0)

    run = db.get_one(DetectionRun, run_id)
    assert run.model_name == name
    assert (run.used_fallback, run.error_message) == (False, None)
    results = {row.project_id: row for row in db.scalars(select(DetectionResult))}
    assert {name: row.is_over for name, row in results.items()} == {
        "결제": True,
        "채팅": False,
        "새 비용": True,
    }
    assert results["결제"].expected_cost is not None
    assert {(case.project_id, case.grade) for case in db.scalars(select(Case))} == {
        ("결제", "warning"),
        ("새 비용", "warning"),
    }
    assert events == ["found", "found"]


def test_broken_model_falls_back_to_stat(db: Session, spend: Spend, use_model) -> None:
    seed_dev(db)
    # 배운 모델이 없는 폴더라 실행되지 않는다
    use_model("lightgbm")
    spend(-60, -7, 10)
    spend(-6, 0, 15)
    run = db.get_one(DetectionRun, run_day(db, 0))
    assert (run.status, run.model_name, run.used_fallback) == ("done", "lightgbm", True)
    assert run.error_message.startswith("lightgbm: ")
    assert db.scalars(select(Case)).one().grade == "warning"
    assert db.scalars(select(Notification.kind)).one() == "system_failed"


def test_backfill_does_not_notify(db: Session, spend: Spend, use_model) -> None:
    seed_dev(db)
    use_model("lightgbm")
    spend(-60, 0, 10)
    detect(db, DAY, kind="backfill")
    assert db.scalars(select(DetectionRun)).one().used_fallback is True
    assert count(db, Notification) == 0
