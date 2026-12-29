"""가상 데이터와 적재 (RQ-DATA-01, 명세서 4.3과 4.4)."""

import csv
import json
from collections import Counter
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.auth.models import Team
from app.cases.models import Case
from app.clock.models import AppState
from app.common.config import get_config
from app.costs.models import BillingRaw, CostDaily
from app.data import sample
from app.data import service as data_service
from app.data.models import LoadRun, QualityCheck
from app.data.service import load_data, make_sample
from app.detection.service import backfill, detect, update_cases


@pytest.fixture(scope="module")
def made(tmp_path_factory) -> Path:
    folder = tmp_path_factory.mktemp("sample")
    sample.write_sample(folder)
    return folder


@pytest.fixture
def folder(made, tmp_path, monkeypatch) -> Path:
    """시험마다 고쳐 쓸 수 있는 복사본. 적재가 이 폴더를 읽는다."""
    for file in made.iterdir():
        (tmp_path / file.name).write_bytes(file.read_bytes())
    monkeypatch.setattr(get_config(), "data_dir", tmp_path)
    return tmp_path


def totals(db):
    return db.execute(
        select(func.count(), func.sum(CostDaily.total_cost)).select_from(CostDaily)
    ).one(), db.execute(
        select(func.count(), func.sum(BillingRaw.cost)).select_from(BillingRaw)
    ).one()


def test_same_files_every_time(made, tmp_path):
    sample.write_sample(tmp_path)
    for file in made.iterdir():
        assert file.read_bytes() == (tmp_path / file.name).read_bytes()


def test_sample_has_enough_cases():
    causes = Counter(event.cause for event in sample.EVENTS)
    for cause in ("usage_up", "new_resource", "pricier_sku", "idle", "moved", "normal_event"):
        assert causes[cause] >= 3
    assert causes["not_enough"] >= 2 and causes["no_team_tag"] >= 2 and causes["mixed_teams"] >= 1


def test_make_sample_never_writes_to_private(tmp_path, monkeypatch):
    monkeypatch.setattr(get_config(), "data_dir", tmp_path / "_private" / "data")
    monkeypatch.setattr(data_service, "SAMPLE_DIR", tmp_path / "samples")
    make_sample()
    assert not (tmp_path / "_private").exists()
    assert (tmp_path / "samples" / sample.RAW_FILE).is_file()


def test_load_counts_and_state(db, folder, capsys):
    load_data(db)
    answers = json.loads((folder / sample.ANSWER_FILE).read_text(encoding="utf-8"))
    for check in db.scalars(select(QualityCheck)):
        expected = answers["quality"][check.source].get(check.check_code, 0)
        assert (check.source, check.check_code, check.item_count) == (
            check.source,
            check.check_code,
            expected,
        )
    days = db.scalar(select(func.count(CostDaily.usage_date.distinct())))
    assert days == 180
    state = db.get_one(AppState, 1)
    assert (state.data_kind, state.start_date, state.base_date, state.last_date) == (
        "synthetic",
        date(2026, 11, 20),
        date(2026, 11, 20),
        date(2026, 12, 17),
    )
    assert set(db.scalars(select(Team.code))) == {"chat", "pay", "show", "data", "infra"}
    assert "demo-" not in capsys.readouterr().out


def test_line_without_id_is_left_out(db, folder):
    """줄 번호가 비면 겹쳤는지 알 수 없어 뺀다."""
    load_data(db)
    first = totals(db)
    with (folder / sample.RAW_FILE).open(encoding="utf-8", newline="") as file:
        row = next(csv.DictReader(file)) | {"line_item_id": ""}
    with (folder / sample.RAW_FILE).open("a", encoding="utf-8", newline="") as file:
        csv.DictWriter(file, sample.RAW_COLUMNS, lineterminator="\n").writerow(row)
    load_data(db)
    assert totals(db) == first
    counts = db.scalars(
        select(QualityCheck.item_count)
        .where(QualityCheck.source == "raw", QualityCheck.check_code == "required_missing")
        .order_by(QualityCheck.id)
    ).all()
    assert counts[-1] == 5


def test_load_twice_gives_the_same(db, folder):
    load_data(db)
    first = totals(db)
    db.get_one(AppState, 1).base_date = date(2026, 11, 25)
    load_data(db)
    assert totals(db) == first
    assert db.get_one(AppState, 1).base_date == date(2026, 11, 25)


def test_failure_keeps_old_data(db, folder):
    load_data(db)
    first = totals(db)
    (folder / sample.MART_FILE).write_text("usage_date\n비밀값\n", encoding="utf-8")
    with pytest.raises(SystemExit) as stopped:
        load_data(db)
    assert totals(db) == first
    assert db.get_one(AppState, 1).data_kind == "synthetic"
    run = db.scalars(select(LoadRun).order_by(LoadRun.id.desc())).first()
    assert (run.status, run.data_kind) == ("failed", "provided")
    assert "total_cost" in run.error_message
    assert "비밀값" not in str(stopped.value)


def test_other_errors_leave_no_values(db, folder, monkeypatch):
    def fail(*_):
        raise RuntimeError("비밀값")

    monkeypatch.setattr(data_service, "_count_mismatch", fail)
    with pytest.raises(SystemExit) as stopped:
        load_data(db)
    assert db.scalar(select(LoadRun.error_message)) == "RuntimeError"
    assert "비밀값" not in str(stopped.value)
    assert db.scalar(select(func.count()).select_from(BillingRaw)) == 0


def test_provided_data_stays_off_the_server(db, folder, monkeypatch):
    (folder / sample.ANSWER_FILE).unlink()
    monkeypatch.setattr(get_config(), "app_env", "prod")
    with pytest.raises(SystemExit):
        load_data(db)
    assert db.scalar(select(func.count()).select_from(LoadRun)) == 0


def test_new_files_do_not_mix_with_old_detection(db, folder):
    load_data(db)
    first = totals(db)
    detect(db, date(2026, 11, 20))
    with (folder / sample.MART_FILE).open("a", encoding="utf-8") as file:
        file.write("\n")
    with pytest.raises(SystemExit):
        load_data(db)
    assert totals(db) == first


def test_demo_days(db, folder):
    """다음 날을 세 번: 기능 명세서 2장의 사용자 여정에 나오는 건만 그날 생긴다."""
    load_data(db)
    backfill(db)
    names = {team.id: team.code for team in db.scalars(select(Team))}
    found = []
    for n in range(1, 4):
        update_cases(db, detect(db, sample.START + timedelta(days=n)))
        db.expire_all()
        cases = {(c.project_id, c.grade, names.get(c.team_id)) for c in db.scalars(select(Case))}
        found.append(cases)
        if n == 2:
            # 공연 행사는 "계획된 증가"로 닫는다. 셋째 날 다시 걸리면 안 된다
            show = db.scalars(select(Case).where(Case.project_id == "stage-live")).one()
            show.status = "dismissed"
            show.dismiss_reason = "planned"
            show.closed_date = sample.START + timedelta(days=n)
            show.closed_amount = show.increase_amount
            db.flush()
    first = {("pay-batch", "warning", "pay")}
    second = first | {
        ("chat-core", "warning", "chat"),
        ("data-lake", "caution", None),
        ("stage-live", "caution", "show"),
    }
    assert found == [first, second, second]
    assert db.scalar(select(func.count()).select_from(Case)) == len(second)


def test_every_increase_is_found(db, folder):
    """시연 기간에 심은 일은 모두 건이 되고, 심지 않은 곳은 건이 되지 않는다."""
    load_data(db)
    for n in range(28):
        update_cases(db, detect(db, sample.START + timedelta(days=n)))
    cases = {(case.project_id, case.service) for case in db.scalars(select(Case))}
    assert cases == {(e.project, e.service) for e in sample.EVENTS if e.start >= -2}


def test_idle_costs_stay(made):
    """안 쓰는 리소스는 사용량만 5% 아래로 줄고 비용은 절반 넘게 남는다."""
    with (made / sample.MART_FILE).open(encoding="utf-8", newline="") as file:
        rows = [r for r in csv.DictReader(file) if r["project_id"] == "pay-legacy"]
    usage = {r["usage_date"]: Decimal(r["total_usage_amount"]) for r in rows}
    cost = {r["usage_date"]: Decimal(r["total_cost"]) for r in rows}
    assert usage["2026-12-01"] < usage["2026-10-01"] * Decimal("0.05")
    assert cost["2026-12-01"] > cost["2026-10-01"] * Decimal("0.5")
