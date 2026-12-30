"""태그 준수율과 확인 부서 지정 (F-10-01, F-10-04). 값은 모두 지어낸 것이다."""

from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.auth.models import Team
from app.cases.models import Case, CaseTeamShare
from app.common.codes import Role
from app.costs.models import CostDaily
from app.data.models import LoadRun
from app.detection.models import DetectionResult, DetectionRun
from app.notices.models import Notification
from app.requests.models import CaseEvent

DAY = date(2026, 11, 20)


@pytest.fixture
def add(client, db):
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="a", mart_hash="b")
    db.add(load)
    db.flush()

    def run(project, team, env, cost, lines, day=DAY):
        db.add(
            CostDaily(
                load_run_id=load.id,
                usage_date=day,
                project_id=project,
                service="Compute",
                tag_team=team,
                tag_env=env,
                total_cost=cost,
                line_item_count=lines,
            )
        )
        db.commit()

    return run


@pytest.mark.parametrize("role", list(Role))
def test_roles(add, login, role) -> None:
    expected = 200 if role in (Role.WRITER, Role.ADMIN) else 403
    assert login(role).get("/api/tags/compliance").status_code == expected


def test_compliance(add, login) -> None:
    add("web", "show", "prod", 600, 1)
    add("web", "show", None, 100, 3)
    add("lake", None, "prod", 200, 2)
    add("lake", None, None, 50, 1)
    add("log", "infra", "", 50, None)
    # 28일의 첫날은 들어가고, 그 앞날과 기준일 뒤는 들어가지 않는다
    add("web", "show", "prod", 0, 2, DAY - timedelta(days=27))
    add("old", None, None, 999, 9, DAY - timedelta(days=28))
    add("later", None, None, 999, 9, DAY + timedelta(days=1))
    assert login(Role.WRITER).get("/api/tags/compliance").json() == {
        "by_cost": 0.6,
        "by_line": 0.3,
        "projects": [
            {"project_id": "lake", "missing": ["team", "env"], "recent_cost": 250},
            {"project_id": "web", "missing": ["env"], "recent_cost": 100},
            {"project_id": "log", "missing": ["env"], "recent_cost": 50},
        ],
    }


@pytest.mark.parametrize(("tagged", "untagged", "expected"), [(100, -10, 1), (-10, 100, 0)])
def test_refunds_stay_between_0_and_1(add, login, tagged, untagged, expected) -> None:
    add("web", "show", "prod", tagged, 1)
    add("lake", None, None, untagged, 1)
    assert login(Role.WRITER).get("/api/tags/compliance").json()["by_cost"] == expected


def test_no_costs(add, login) -> None:
    body = login(Role.WRITER).get("/api/tags/compliance").json()
    assert body == {"by_cost": None, "by_line": None, "projects": []}


@pytest.fixture
def case(client, db) -> Case:
    """확인 부서가 미정이라 관리자를 기다리는 건."""
    key = {"kind": "increase", "project_id": "lake", "service": "Compute"}
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()
    result = DetectionResult(
        run_id=run.id, result_code="normal", recent_cost=900, is_over=True, **key
    )
    db.add(result)
    db.flush()
    case = Case(
        run_id=run.id,
        result_id=result.id,
        grade="warning",
        status="team_wait",
        found_date=DAY,
        increase_amount=300,
        **key,
    )
    db.add(case)
    db.flush()
    db.add(CaseTeamShare(case_id=case.id, team_id=None, increase_amount=300))
    db.commit()
    return case


@pytest.fixture
def team(client, db) -> Team:
    return db.scalars(select(Team)).one()


@pytest.mark.parametrize("role", list(Role))
def test_set_team_roles(case, team, login, db, role) -> None:
    body = {"version": 1, "team_id": team.id}
    response = login(role).post(f"/api/cases/{case.id}/team", json=body)
    db.refresh(case)
    if role == Role.ADMIN:
        assert response.json() == {"team": {"id": team.id, "name": "결제팀"}, "status": "checked"}
        assert (case.team_id, case.team_source, case.version) == (team.id, "admin", 2)
    else:
        assert response.status_code == 403
        assert (case.team_id, case.status, case.version) == (None, "team_wait", 1)


def test_set_team_returns_case_to_writer(add, case, team, login, db) -> None:
    add("lake", None, "prod", 200, 2)
    before = login(Role.WRITER).get("/api/tags/compliance").json()
    body = {"version": 1, "team_id": team.id}
    assert login(Role.ADMIN).post(f"/api/cases/{case.id}/team", json=body).status_code == 200

    # 원래 태그와 준수율, 태그 없는 몫은 그대로다 (RQ-TAG-03)
    assert login(Role.WRITER).get("/api/tags/compliance").json() == before
    assert db.scalars(select(CaseTeamShare.team_id)).all() == [None]
    notice = db.scalars(select(Notification)).one()
    assert (notice.kind, notice.message) == ("team_set", "lake의 Compute 확인 부서가 정해졌습니다.")
    event = db.scalars(select(CaseEvent)).one()
    assert (event.event_type, event.from_status, event.to_status) == (
        "team_set",
        "team_wait",
        "checked",
    )

    # 이제 작성자가 그 팀에 보낼 요청서를 쓸 수 있다
    path = f"/api/cases/{case.id}/requests"
    written = login(Role.WRITER).post(path, json={"version": 2}).json()
    assert written["status"] == "drafting"
    request = login(Role.WRITER).get(f"/api/requests/{written['request_id']}").json()
    assert request["team"]["name"] == "결제팀"


@pytest.mark.parametrize("picked", [{}, {"team_id": None}, {"team_id": 0}])
def test_set_team_needs_team(case, login, db, picked) -> None:
    response = login(Role.ADMIN).post(f"/api/cases/{case.id}/team", json={"version": 1, **picked})
    assert (response.status_code, response.json()["fields"]) == (
        422,
        [{"field": "team_id", "message": "팀을 골라 주십시오."}],
    )
    db.refresh(case)
    assert (case.status, case.version) == ("team_wait", 1)


def test_set_team_only_once(case, team, login) -> None:
    admin, body = login(Role.ADMIN), {"version": 1, "team_id": team.id}
    assert admin.post(f"/api/cases/{case.id}/team", json=body).status_code == 200
    assert admin.post(f"/api/cases/{case.id}/team", json=body).status_code == 409
    # 새 version 을 보내도 기다리는 건이 아니면 바꿀 수 없다
    again = admin.post(f"/api/cases/{case.id}/team", json={**body, "version": 2})
    assert again.status_code == 409


def test_set_team_unknown_case(team, login) -> None:
    body = {"version": 1, "team_id": team.id}
    assert login(Role.ADMIN).post("/api/cases/999999/team", json=body).status_code == 404
