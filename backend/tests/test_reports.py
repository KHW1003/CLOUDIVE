"""월간 보고서 (F-13-01). 값은 모두 지어낸 것이다."""

from datetime import date, timedelta

import pytest

from app.auth.models import Team
from app.clock.models import AppState
from app.common.codes import Role
from app.costs.models import CostDaily
from app.data.models import LoadRun


@pytest.fixture
def costs(client, db):
    """9월 11일부터 12월 1일까지. 결제팀은 10월에 100, 11월부터 150이다. 기준일은 11월 20일이다."""
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="a", mart_hash="b")
    db.add_all([load, Team(code="chat", name="채팅팀")])
    db.flush()

    def add(day, project, service, team, env, cost):
        db.add(
            CostDaily(
                load_run_id=load.id,
                usage_date=day,
                account_id="acct-secret",
                project_id=project,
                service=service,
                tag_team=team,
                tag_env=env,
                total_cost=cost,
            )
        )

    for n in range(82):
        day = date(2026, 9, 11) + timedelta(days=n)
        add(day, "pay-core", "Compute", "pay", "prod", 100 if day.month < 11 else 150)
        add(day, "chat-core", "Network", "chat", None, 40)
        add(day, "data-lake", "Storage", None, None, 10)
    db.commit()


def move_to(db, day):
    db.get_one(AppState, 1).base_date = day
    db.commit()


def test_month_in_progress(costs, login) -> None:
    """이번 달은 기준일까지, 지난달도 같은 날까지만 견준다."""
    response = login(Role.WRITER).get("/api/reports/2026-11")
    body = response.json()
    assert body["months"] == ["2026-11", "2026-10", "2026-09"]
    assert [body[name] for name in ("made_on", "a_from", "a_to", "b_from", "b_to")] == [
        "2026-11-20",
        "2026-11-01",
        "2026-11-20",
        "2026-10-01",
        "2026-10-20",
    ]
    assert [
        (row["team"] and row["team"]["name"], row["cost"], row["previous"]) for row in body["teams"]
    ] == [
        ("결제팀", 3000, 2000),
        ("채팅팀", 800, 800),
        (None, 200, 200),
    ]
    assert body["services"] == [
        {"service": "Compute", "cost": 3000, "previous": 2000},
        {"service": "Network", "cost": 800, "previous": 800},
        {"service": "Storage", "cost": 200, "previous": 200},
    ]
    assert (len(body["daily"]), body["daily"][-1]) == (20, {"date": "2026-11-20", "cost": 200})
    # 환경 태그만 없어도 태그가 모두 있는 비용이 아니다
    assert body["tag_by_cost"] == 0.75
    assert body["summary"] is None
    assert "acct-secret" not in response.text


def test_finished_month(costs, login, db) -> None:
    """지난달은 한 달 모두를 견준다. 날짜 수가 달라도 자르지 않는다."""
    move_to(db, date(2026, 12, 1))
    body = login(Role.APPROVER).get("/api/reports/2026-11").json()
    assert [body[name] for name in ("made_on", "a_to", "b_from", "b_to")] == [
        "2026-12-01",
        "2026-11-30",
        "2026-10-01",
        "2026-10-31",
    ]
    assert body["teams"][0]["cost"] == 4500
    assert body["teams"][0]["previous"] == 3100


def test_last_day_of_month_is_whole(costs, login, db) -> None:
    move_to(db, date(2026, 11, 30))
    body = login(Role.WRITER).get("/api/reports/2026-11").json()
    assert (body["made_on"], body["b_to"]) == ("2026-11-30", "2026-10-31")


@pytest.mark.parametrize(
    ("month", "a_from"), [("2026-10", "2026-10-01"), ("2026-09", "2026-09-11")]
)
def test_no_whole_month_before(costs, login, month, a_from) -> None:
    """지난달의 기록이 모자라면 견주지 않는다."""
    body = login(Role.WRITER).get(f"/api/reports/{month}").json()
    assert (body["a_from"], body["b_from"], body["b_to"]) == (a_from, None, None)
    assert {row["previous"] for row in body["teams"] + body["services"]} == {None}


@pytest.mark.parametrize("role", list(Role))
def test_roles(costs, login, role) -> None:
    """모두 볼 수 있고, 받는 팀에게는 팀별 합계만 준다."""
    response = login(role).get("/api/reports/2026-11")
    body = response.json()
    assert response.status_code == 200
    assert len(body["teams"]) == 3
    limited = role == Role.RECEIVER
    for name in ("services", "daily", "tag_by_cost"):
        assert (body[name] is None) == limited
    assert ("Compute" in response.text) != limited


@pytest.mark.parametrize(
    ("month", "status"),
    # 기준일 뒤의 달, 기록이 없는 달, 없는 달, 모양이 다른 것
    [("2026-12", 404), ("2026-08", 404), ("2026-13", 404), ("2026-1", 422), ("latest", 422)],
)
def test_wrong_month(costs, login, month, status) -> None:
    assert login(Role.WRITER).get(f"/api/reports/{month}").status_code == status
