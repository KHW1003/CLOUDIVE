"""태그 준수율 (F-10-01, RQ-TAG-01). 값은 모두 지어낸 것이다."""

from datetime import date, timedelta

import pytest

from app.common.codes import Role
from app.costs.models import CostDaily
from app.data.models import LoadRun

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
