"""건 목록 (F-04-01, F-04-02). 값은 모두 지어낸 것이다."""

from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.ai.models import Investigation
from app.auth.models import Team
from app.cases.models import Case
from app.common.codes import CaseStatus, Role
from app.common.config import get_config
from app.detection.models import DetectionResult, DetectionRun

DAY = date(2026, 11, 20)


@pytest.fixture
def add(client, db):
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()

    def make(project: str, amount=100, *, kind="increase", rate="0.6005", **values) -> int:
        key = {"kind": kind, "project_id": project, "service": "Compute"}
        result = DetectionResult(
            run_id=run.id,
            result_code="normal" if rate else "new_cost",
            recent_cost=1284,
            increase_rate=rate,
            is_over=True,
            **key,
        )
        db.add(result)
        db.flush()
        base = {"grade": "caution", "found_date": DAY, "increase_amount": amount}
        case = Case(run_id=run.id, result_id=result.id, **key, **base | values)
        db.add(case)
        db.commit()
        return case.id

    return make


@pytest.fixture
def names(login):
    """조건에 맞는 프로젝트 이름을 순서대로."""
    writer = login(Role.WRITER)

    def run(**params) -> list[str]:
        response = writer.get("/api/cases", params=params)
        assert response.status_code == 200, response.text
        return [item["project_id"] for item in response.json()["items"]]

    return run


@pytest.mark.parametrize("role", list(Role))
def test_roles(add, login, role) -> None:
    add("web")
    response = login(role).get("/api/cases")
    if role == Role.RECEIVER:
        assert response.status_code == 403
        assert "web" not in response.text
    else:
        assert response.json()["total"] == 1


def test_needs_login(client) -> None:
    assert client.get("/api/cases").status_code == 401


def test_row(add, login, db) -> None:
    team = db.scalar(select(Team).where(Team.code == "pay"))
    case_id = add("pay-api", 482, grade="warning", team_id=team.id, is_declining=True)
    body = login(Role.WRITER).get("/api/cases").json()
    assert body == {
        "items": [
            {
                "id": case_id,
                "version": 1,
                "kind": "increase",
                "grade": "warning",
                "status": "new",
                "project_id": "pay-api",
                "service": "Compute",
                "team": {"id": team.id, "name": team.name},
                "recent_cost": 1284,
                "increase_amount": 482,
                "increase_rate": 0.6005,
                "is_declining": True,
                "investigation_status": "disabled",
                "found_date": "2026-11-20",
            }
        ],
        "total": 1,
        "page": 1,
        "size": 20,
        "open_counts": [{"status": "new", "kind": "increase", "grade": "warning", "count": 1}],
    }


def test_new_cost_has_no_rate_and_no_team(add, login) -> None:
    add("web", rate=None)
    item = login(Role.WRITER).get("/api/cases").json()["items"][0]
    assert item["increase_rate"] is None
    assert item["team"] is None
    assert item["is_declining"] is False


def test_warnings_first_then_bigger_increase(add, names) -> None:
    add("small-caution", 10)
    add("big-caution", 900)
    add("small-warning", 20, grade="warning")
    add("big-warning", 300, grade="warning")
    assert names() == ["big-warning", "small-warning", "big-caution", "small-caution"]


def test_oldest_first(add, names) -> None:
    add("today", 900, status="team_wait")
    add("before", 10, status="team_wait", found_date=DAY - timedelta(days=3))
    add("other", 10)
    assert names(status="team_wait", sort="oldest") == ["before", "today"]


def test_state(add, names) -> None:
    for status in CaseStatus:
        reason = {"dismiss_reason": "planned"} if status == CaseStatus.DISMISSED else {}
        add(status.value, status=status, **reason)
    finished = {"closed", "dismissed"}
    assert set(names()) == set(CaseStatus) - finished
    assert set(names(state="closed")) == finished
    assert set(names(state="all")) == set(CaseStatus)


def test_filters(add, names, db) -> None:
    team_id = db.scalar(select(Team.id).where(Team.code == "pay"))
    add("pay-api", 500, grade="warning", team_id=team_id)
    add("pay-old", 400, found_date=DAY - timedelta(days=1), status="checked")
    add("log", 300, kind="idle", rate=None)
    assert names(grade="warning") == ["pay-api"]
    # 안 쓰는 곳의 등급도 주의다 (RQ-DETECT-02)
    assert names(grade="caution") == ["pay-old", "log"]
    assert names(kind="idle") == ["log"]
    assert names(status="checked") == ["pay-old"]
    assert names(team_id=team_id) == ["pay-api"]
    assert names(found_date="2026-11-20") == ["pay-api", "log"]
    assert names(q=" PAY ") == ["pay-api", "pay-old"]
    assert names(q="pay", grade="caution") == ["pay-old"]


def test_search_ignores_nul(add, names) -> None:
    add("web")
    assert names(q="w\0eb") == ["web"]


@pytest.mark.parametrize("text", ["%", "_", "\\"])
def test_search_takes_signs_as_letters(add, names, text) -> None:
    add("web")
    add(f"a{text}b")
    assert names(q=text) == [f"a{text}b"]


def test_open_counts_ignore_filters(add, login) -> None:
    add("one", grade="warning")
    add("two")
    add("three")
    add("idle", kind="idle")
    add("done", status="closed")
    body = login(Role.WRITER).get("/api/cases", params={"q": "one"}).json()
    assert body["total"] == 1
    assert body["open_counts"] == [
        {"status": "new", "kind": "increase", "grade": "warning", "count": 1},
        {"status": "new", "kind": "increase", "grade": "caution", "count": 2},
        {"status": "new", "kind": "idle", "grade": "caution", "count": 1},
    ]


def test_pages_do_not_repeat(add, names, login, db) -> None:
    ids = [add(f"p{number}") for number in range(25)]
    # 줄을 고치면 DB 가 읽는 순서가 바뀐다. 그래도 값이 같은 건은 id 순서다
    db.get_one(Case, ids[0]).is_declining = True
    db.commit()
    assert names() + names(page=2) == [f"p{number}" for number in range(25)]
    body = login(Role.WRITER).get("/api/cases", params={"page": 3}).json()
    assert (body["items"], body["total"], body["page"]) == ([], 25, 3)


def test_last_investigation_counts(add, login, db, monkeypatch) -> None:
    monkeypatch.setattr(get_config(), "llm_enabled", True)
    monkeypatch.setattr(get_config(), "llm_model", "fake")
    case_id = add("done")
    for status in ("failed", "done"):
        db.add(Investigation(case_id=case_id, status=status, base_date=DAY))
        db.flush()
    add("never", 1)
    writer = login(Role.WRITER)

    def statuses() -> list[str]:
        items = writer.get("/api/cases").json()["items"]
        return [item["investigation_status"] for item in items]

    assert statuses() == ["done", "none"]
    # AI 를 꺼도 이미 한 조사는 그대로 보인다
    monkeypatch.setattr(get_config(), "llm_enabled", False)
    assert statuses() == ["done", "disabled"]


@pytest.mark.parametrize(
    "params",
    [
        {"state": "x"},
        {"status": "x"},
        {"grade": "x"},
        {"found_date": "x"},
        {"page": 0},
        {"team_id": 2**63},
        {"q": "x" * 101},
    ],
)
def test_wrong_values(login, params) -> None:
    response = login(Role.WRITER).get("/api/cases", params=params)
    assert response.status_code == 422
    assert [one["field"] for one in response.json()["fields"]] == list(params)
