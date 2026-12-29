"""비용 조회 (F-09-01 ~ 03, RQ-VIEW-02). 값은 모두 지어낸 것이다."""

from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.auth.models import Team
from app.clock.models import AppState
from app.common.codes import Role
from app.costs.models import CostDaily
from app.data.models import LoadRun

DAY = date(2026, 11, 20)


@pytest.fixture
def costs(client, db):
    """결제팀과 채팅팀, 태그 없는 비용이 10월 1일부터 매일 있다. 기준일 뒤의 비용도 있다."""
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="a", mart_hash="b")
    db.add_all([load, Team(code="chat", name="채팅팀")])
    db.flush()

    def add(day, project, team, cost, service="Compute"):
        db.add(
            CostDaily(
                load_run_id=load.id,
                usage_date=day,
                account_id="acct-secret",
                project_id=project,
                service=service,
                tag_team=team,
                total_cost=cost,
            )
        )

    for n in range(52):
        day = date(2026, 10, 1) + timedelta(days=n)
        add(day, "pay-core", "pay", 100)
        add(day, "pay-core", "pay", 50, "Database")
        add(day, "chat-core", "chat", 200)
        add(day, "data-lake", None, 10)
    add(DAY, "pay-core", "pay", 30.5)
    db.commit()


def by_team(body):
    return {row["team"]["name"] if row["team"] else None: row for row in body["teams"]}


def test_daily(costs, login) -> None:
    body = login(Role.WRITER).get("/api/costs/daily").json()
    assert (body["date"], body["previous_date"], body["week_ago_date"], body["first_date"]) == (
        "2026-11-20",
        "2026-11-19",
        "2026-11-13",
        "2026-10-01",
    )
    assert body["total"] == {"cost": 390.5, "previous": 360, "week_ago": 360}
    teams = by_team(body)
    assert list(teams) == ["채팅팀", "결제팀", None]
    assert teams["결제팀"]["cost"] == 180.5
    assert teams["결제팀"]["usual"] == 150
    assert teams["결제팀"]["children"] == [
        {
            "project_id": "pay-core",
            "service": "Compute",
            "cost": 130.5,
            "previous": 100,
            "week_ago": 100,
        },
        {
            "project_id": "pay-core",
            "service": "Database",
            "cost": 50,
            "previous": 50,
            "week_ago": 50,
        },
    ]
    assert len(body["trend"]) == 28
    assert (body["trend"][0]["date"], body["trend"][-1]["date"]) == ("2026-10-24", "2026-11-20")
    last = body["trend"][-1]
    assert last["total"] == sum(team["cost"] for team in last["teams"]) == 390.5


def test_no_record_is_null_not_zero(costs, login) -> None:
    client = login(Role.WRITER)
    first = client.get("/api/costs/daily", params={"date": "2026-10-01"}).json()
    assert first["total"] == {"cost": 360, "previous": None, "week_ago": None}
    none = client.get("/api/costs/daily", params={"date": "2026-09-01"}).json()
    assert none["total"]["cost"] is None
    assert all(team["cost"] is None for team in none["teams"])


def test_no_costs_at_all(client, login) -> None:
    body = login(Role.WRITER).get("/api/costs/daily").json()
    assert (body["first_date"], body["teams"], body["total"]["cost"]) == (None, [], None)


def test_compare_defaults_to_same_days_of_last_month(costs, login) -> None:
    body = login(Role.WRITER).get("/api/costs/compare").json()
    assert [body[key] for key in ("a_from", "a_to", "b_from", "b_to")] == [
        "2026-11-01",
        "2026-11-20",
        "2026-10-01",
        "2026-10-20",
    ]
    assert body["different_length"] is False
    assert body["total"] == {"cost": 7230.5, "previous": 7200, "change": 30.5}
    assert by_team(body)["결제팀"]["change"] == 30.5


def test_last_month_can_be_shorter(costs, login, db) -> None:
    state = db.get(AppState, 1)
    state.last_date = state.base_date = date(2026, 12, 31)
    db.commit()
    body = login(Role.WRITER).get("/api/costs/compare").json()
    assert (body["b_from"], body["b_to"]) == ("2026-11-01", "2026-11-30")
    assert body["different_length"] is True


def test_period_is_the_sum_of_its_days(costs, login) -> None:
    client = login(Role.WRITER)
    days = [str(DAY - timedelta(days=n)) for n in range(3)]
    daily = [client.get("/api/costs/daily", params={"date": day}).json() for day in days]
    body = client.get("/api/costs/compare", params={"a_from": days[-1], "a_to": days[0]}).json()
    assert body["total"]["cost"] == sum(one["total"]["cost"] for one in daily)
    assert body["different_length"] is True


@pytest.mark.parametrize(
    ("path", "params", "field"),
    [
        ("daily", {"date": "2026-11-21"}, "date"),
        ("daily", {"date": "0001-01-02"}, "date"),
        ("compare", {"a_to": "2026-11-21"}, "a_to"),
        ("compare", {"b_to": "2026-11-21"}, "b_to"),
        ("compare", {"a_from": "2026-11-10", "a_to": "2026-11-09"}, "a_from"),
        ("compare", {"b_from": "2026-11-10", "b_to": "2026-11-09"}, "b_from"),
    ],
)
def test_wrong_dates(costs, login, path, params, field) -> None:
    response = login(Role.WRITER).get(f"/api/costs/{path}", params=params)
    assert response.status_code == 422
    assert [item["field"] for item in response.json()["fields"]] == [field]


@pytest.mark.parametrize("path", ["daily", "compare"])
@pytest.mark.parametrize("role", list(Role))
def test_receiver_sees_only_totals_of_other_teams(costs, login, role, path) -> None:
    response = login(role).get(f"/api/costs/{path}")
    assert response.status_code == 200
    teams = by_team(response.json())
    assert teams["결제팀"]["children"]
    hidden = role == Role.RECEIVER
    for other in ("채팅팀", None):
        assert teams[other]["cost"] > 0
        assert (teams[other]["children"] is None) == hidden
    assert ("chat-core" in response.text) != hidden
    assert ("data-lake" in response.text) != hidden
    assert "acct-secret" not in response.text


def test_unknown_team_tag_is_no_team(costs, login, db) -> None:
    load_id = db.scalar(select(LoadRun.id))
    db.add(
        CostDaily(
            load_run_id=load_id,
            usage_date=DAY,
            project_id="new",
            service="Compute",
            tag_team="who",
            total_cost=5,
        )
    )
    db.commit()
    assert by_team(login(Role.WRITER).get("/api/costs/daily").json())[None]["cost"] == 15
