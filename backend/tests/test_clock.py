"""다음 날과 처음 상태로 되돌리기 (F-11-02, F-11-03, F-11-04). 값은 모두 지어낸 것이다."""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app import cli
from app.ai.models import LlmCall
from app.auth.models import User
from app.cases.models import Case
from app.clock import next_day
from app.clock.models import AppState
from app.clock.repository import CASE_TABLES, DATE_LOCK
from app.common.codes import DataKind, Role
from app.common.config import get_config
from app.common.db import Base, get_engine
from app.common.errors import ApiError
from app.costs.models import CostDaily
from app.data.models import LoadRun
from app.detection.models import DetectionResult, DetectionRun
from app.detection.service import backfill
from app.notices.models import Notification
from app.reports.models import MonthlySummary
from app.settings.models import SettingsVersion

START = date(2026, 11, 20)
NEXT = START + timedelta(days=1)


def count(db, table) -> int:
    return db.scalar(select(func.count()).select_from(table))


def state(db) -> AppState:
    return db.get_one(AppState, 1)


@pytest.fixture
def costs(client, db) -> None:
    """결제는 시작일 다음 날부터 크게 늘고, 채팅은 늘 같다. 마지막 날은 이틀 뒤다."""
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="a", mart_hash="b")
    db.add(load)
    db.flush()
    for back in range(-2, 80):
        day = START - timedelta(days=back)
        for project, cost in (("결제", 100 if day >= NEXT else 10), ("채팅", 10)):
            db.add(
                CostDaily(
                    load_run_id=load.id,
                    usage_date=day,
                    project_id=project,
                    service="Compute",
                    tag_team="pay",
                    total_cost=cost,
                )
            )
    state(db).last_date = START + timedelta(days=2)
    db.commit()


@pytest.fixture
def admin(costs, login):
    return login(Role.ADMIN)


def go_next(client, day: date = START):
    return client.post("/api/base-date/next", json={"base_date": day.isoformat()})


@pytest.mark.parametrize("role", list(Role))
def test_only_admin(costs, login, role) -> None:
    client = login(role)
    is_admin = role == Role.ADMIN
    assert go_next(client).status_code == (200 if is_admin else 403)
    assert client.post("/api/base-date/reset").status_code == (204 if is_admin else 403)


def test_next_day(admin, db) -> None:
    response = go_next(admin)
    assert (response.status_code, response.json()) == (
        200,
        {"base_date": "2026-11-21", "new_warnings": 1, "new_cautions": 0, "used_fallback": False},
    )
    assert state(db).base_date == NEXT
    notice = db.scalars(select(Notification)).one()
    assert (notice.kind, notice.base_date) == ("warning", NEXT)
    # 버튼으로 넘기면 알림 시각을 기다리지 않는다
    assert notice.visible_at <= datetime.now(UTC)


def test_two_clicks_move_one_day(admin, db) -> None:
    assert go_next(admin).status_code == 200
    response = go_next(admin)
    assert (response.status_code, response.json()["code"]) == (409, "already_handled")
    assert state(db).base_date == NEXT


def test_last_date(admin, db) -> None:
    for day in (START, NEXT):
        assert go_next(admin, day).status_code == 200
    response = go_next(admin, START + timedelta(days=2))
    assert (response.status_code, response.json()["detail"]) == (409, "데이터의 마지막 날입니다.")
    assert count(db, DetectionRun) == 2


@pytest.mark.parametrize("path", ["next", "reset"])
def test_busy(admin, db, path) -> None:
    with get_engine().connect() as other:
        other.execute(select(func.pg_advisory_xact_lock(DATE_LOCK)))
        response = admin.post(f"/api/base-date/{path}", json={"base_date": START.isoformat()})
    assert (response.status_code, response.json()["code"]) == (409, "busy")
    assert state(db).base_date == START


@pytest.mark.parametrize(
    "step", ["detect", "update_cases", "send_case_alerts", "find_new_cautions"]
)
def test_failure_undoes_everything(admin, db, monkeypatch, step) -> None:
    def crash(*_, **__):
        raise ValueError("비밀 값")

    with monkeypatch.context() as patch:
        patch.setattr(next_day, step, crash)
        response = go_next(admin)
        assert go_next(admin).status_code == 500
    assert (response.status_code, response.json()["code"]) == (500, "detection_failed")
    assert state(db).base_date == START
    assert count(db, Case) == count(db, DetectionResult) == 0
    # 실패한 기록과 관리자 알림은 남는다. 두 번 실패해도 알림은 하나다
    runs = db.scalars(select(DetectionRun)).all()
    assert [(run.base_date, run.status, run.error_message) for run in runs] == [
        (NEXT, "failed", "ValueError")
    ] * 2
    notice = db.scalars(select(Notification)).one()
    assert (notice.kind, db.get_one(User, notice.user_id).role) == ("system_failed", "admin")

    # "다시 실행"은 "다음 날"과 같다
    assert go_next(admin).json()["new_warnings"] == 1
    assert state(db).base_date == NEXT


def test_fallback_is_told(admin, db, monkeypatch, tmp_path) -> None:
    """모델 파일이 없으면 통계 기준으로 넘기고, 화면과 관리자에게 알린다."""
    monkeypatch.setattr(get_config(), "detection_model", "lightgbm")
    monkeypatch.setattr(get_config(), "model_dir", tmp_path)
    body = go_next(admin).json()
    assert (body["new_warnings"], body["used_fallback"]) == (1, True)
    assert set(db.scalars(select(Notification.kind))) == {"warning", "system_failed"}


def test_failed_investigation_keeps_the_day(admin, db, monkeypatch) -> None:
    seen = []

    def crash(base_date: date) -> None:
        seen.append((base_date, state(db).base_date))
        raise ValueError

    monkeypatch.setattr(next_day, "investigate_warnings", crash)
    assert go_next(admin).status_code == 200
    # 기준일을 저장한 다음에 부른다
    assert seen == [(NEXT, NEXT)]
    assert count(db, Case) == 1


def test_command_waits_for_notify_hour(costs, db, monkeypatch) -> None:
    seen = []
    monkeypatch.setattr(next_day, "send_case_alerts", lambda *_, is_auto: seen.append(is_auto))
    cli.next_day(db)
    assert (seen, state(db).base_date) == ([True], NEXT)


def test_command_stops_on_failure(costs, db) -> None:
    state(db).base_date = state(db).last_date
    with pytest.raises(SystemExit, match="데이터의 마지막 날입니다."):
        cli.next_day(db)


def add_summary(db, month: date) -> None:
    call = LlmCall(
        purpose="monthly",
        model_name="test",
        prompt_version="1",
        input="",
        status="success",
        duration_ms=1,
        case_id=1,
    )
    db.add(call)
    db.flush()
    db.add(MonthlySummary(month=month, version_no=1, content="", numbers={}, llm_call_id=call.id))


def test_reset(admin, db) -> None:
    backfill(db)
    for month in (10, 11, 12):
        add_summary(db, date(2026, month, 1))
    db.commit()
    kept = {table: count(db, table) for table in (User, SettingsVersion, LlmCall, CostDaily)}
    before = count(db, DetectionRun), count(db, DetectionResult)
    first = go_next(admin).json()
    first_case = db.scalars(select(Case.id)).one()

    assert admin.post("/api/base-date/reset").status_code == 204
    assert state(db).base_date == START
    for name in CASE_TABLES:
        assert count(db, Base.metadata.tables[name]) == 0, name
    assert (count(db, DetectionRun), count(db, DetectionResult)) == before
    assert list(db.scalars(select(MonthlySummary.month))) == [date(2026, 10, 1)]
    assert {table: count(db, table) for table in kept} == kept

    # 다시 넘기면 같은 결과가 나오고, 건 번호는 이어진다
    assert go_next(admin).json() == first
    assert db.scalars(select(Case.id)).one() > first_case


def test_reset_only_synthetic(admin, db) -> None:
    go_next(admin)
    state(db).data_kind = DataKind.PROVIDED
    db.commit()
    response = admin.post("/api/base-date/reset")
    assert (response.status_code, response.json()["detail"]) == (
        403,
        "가상 데이터에서만 되돌릴 수 있습니다.",
    )
    assert (state(db).base_date, count(db, Case)) == (NEXT, 1)


def test_nothing_loaded(db) -> None:
    with pytest.raises(ApiError) as error:
        next_day.run_next_day(db)
    assert error.value.code == "not_found"
