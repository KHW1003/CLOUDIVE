"""데이터 관리 (F-11-01). 값은 모두 지어낸 것이다."""

from datetime import UTC, date, datetime, timedelta

import pytest

from app.auth.models import Team
from app.cases.models import Case
from app.common.codes import Role
from app.common.config import get_config
from app.costs.models import CostDaily
from app.data import sample
from app.data.models import LoadRun
from app.data.service import load_data
from app.detection.models import DetectionResult
from app.detection.service import backfill, detect


@pytest.fixture
def loaded(client, db, tmp_path, monkeypatch) -> None:
    sample.write_sample(tmp_path)
    monkeypatch.setattr(get_config(), "data_dir", tmp_path)
    load_data(db)
    db.commit()


@pytest.mark.parametrize("role", list(Role))
def test_only_admin(loaded, login, role) -> None:
    expected = 200 if role == Role.ADMIN else 403
    assert login(role).get("/api/data/status").status_code == expected


def test_nothing_loaded(login) -> None:
    response = login(Role.ADMIN).get("/api/data/status")
    assert (response.status_code, response.json()["detail"]) == (404, "적재한 데이터가 없습니다.")


def test_status(loaded, login, db) -> None:
    response = login(Role.ADMIN).get("/api/data/status")
    body = response.json()
    assert (body["data_kind"], body["first_date"], body["base_date"], body["last_date"]) == (
        "synthetic",
        "2026-06-21",
        "2026-11-20",
        "2026-12-17",
    )
    assert body["load"]["failed_at"] is None
    checks = {(row["source"], row["check_code"]): row for row in body["checks"]}
    assert len(checks) == 14
    assert checks["raw", "duplicate_id"]["item_count"] == 5
    assert checks["raw", "duplicate_id"]["action"] == "excluded"
    assert checks["both", "cost_mismatch"]["item_count"] == 1
    # 한 조합의 비용을 5% 다르게 넣어 두었다
    assert body["totals"]["difference"] > 0
    assert body["detection"] is None
    assert "demo-" not in response.text and "res-" not in response.text


def test_totals_stop_at_base_date(loaded, login, db) -> None:
    client = login(Role.ADMIN)
    before = client.get("/api/data/status").json()["totals"]
    late = db.query(CostDaily).filter(CostDaily.usage_date > date(2026, 11, 20)).first()
    late.total_cost += 1000
    db.commit()
    assert client.get("/api/data/status").json()["totals"] == before


def test_failed_load_is_shown_with_old_rows(loaded, login, db) -> None:
    db.add(
        LoadRun(
            data_kind="synthetic",
            status="failed",
            raw_hash="a",
            mart_hash="b",
            finished_at=datetime.now(UTC),
        )
    )
    db.commit()
    load = login(Role.ADMIN).get("/api/data/status").json()["load"]
    assert load["failed_at"] is not None
    assert load["mart_rows"] > 0


def test_last_detection(loaded, login, db) -> None:
    client = login(Role.ADMIN)
    backfill(db)
    db.commit()
    assert client.get("/api/data/status").json()["detection"] == {
        "base_date": "2026-11-20",
        "status": "done",
        "found": None,
        "no_team": None,
        "raised": None,
    }
    before, today = sample.START, sample.START + timedelta(days=1)
    run_id = detect(db, today)
    result = db.query(DetectionResult).filter_by(run_id=run_id).first()
    team = db.query(Team).first()

    def add(project, found, warned, team_id):
        db.add(
            Case(
                kind="increase",
                project_id=project,
                service="Compute",
                grade="warning" if warned else "caution",
                run_id=run_id,
                result_id=result.id,
                found_date=found,
                warned_date=warned,
                increase_amount=100,
                team_id=team_id,
            )
        )

    add("new-warning", today, today, team.id)
    add("new-untagged", today, None, None)
    # 전에 찾은 건은 그날 경고로 올라간 것만 따로 센다
    add("raised", before, today, None)
    add("old-warning", before, before, None)
    add("old-caution", before, None, None)
    db.commit()
    assert client.get("/api/data/status").json()["detection"] == {
        "base_date": "2026-11-21",
        "status": "done",
        "found": 2,
        "no_team": 1,
        "raised": 1,
    }
