"""홈의 할 일, 먼저 볼 비용, 받는 팀의 비용 (F-02-01, F-02-02). 값은 모두 지어낸 것이다."""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.ai.models import Investigation
from app.auth.models import Team, User
from app.cases.models import Case
from app.common.codes import Role
from app.costs.models import CostDaily
from app.data.models import LoadRun
from app.detection.models import DetectionResult, DetectionRun
from app.requests.models import Request

DAY = date(2026, 11, 20)
CODES = {
    Role.WRITER: ["unopened_warning", "rejected", "edited", "replied", "overdue"],
    Role.APPROVER: ["approval_wait"],
    Role.RECEIVER: ["new_request", "in_progress", "overdue"],
    Role.ADMIN: ["team_wait", "detection_failed"],
}


def ago(days: int) -> date:
    return DAY - timedelta(days=days)


@pytest.fixture
def pay(client, db) -> Team:
    return db.scalar(select(Team).where(Team.code == "pay"))


@pytest.fixture
def chat(client, db) -> Team:
    team = Team(code="chat", name="채팅팀")
    db.add(team)
    db.commit()
    return team


@pytest.fixture
def add(client, db):
    """쓰는 법: add("new", project="pay-core"). 이름이 겹치지 않게 부를 때마다 번호를 붙인다."""
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()
    made = []

    def make(status: str = "new", *, result: dict | None = None, **values) -> Case:
        made.append(status)
        key = {
            "kind": values.pop("kind", "increase"),
            "project_id": values.pop("project", f"proj-{len(made)}"),
            "service": "Compute",
        }
        numbers = {"recent_cost": 1284, "baseline_cost": 802, "increase_rate": "0.6010"}
        row = DetectionResult(
            run_id=run.id, result_code="normal", is_over=True, **key, **numbers | (result or {})
        )
        db.add(row)
        db.flush()
        base = {"grade": "warning", "found_date": DAY, "increase_amount": 482}
        case = Case(run_id=run.id, result_id=row.id, status=status, **key, **base | values)
        db.add(case)
        db.commit()
        return case

    return make


@pytest.fixture
def add_request(add, db, pay):
    users = {user.role: user.id for user in db.scalars(select(User))}

    def make(status: str, team: Team = pay, due: date | None = None, **values) -> Request:
        request = Request(
            case_id=add(status, warning_opened_at=datetime.now(UTC)).id,
            request_no=1,
            title="비용 증가 확인 요청",
            author_id=users[Role.WRITER],
            approver_id=users[Role.APPROVER] if due else None,
            team_id=team.id,
            base_date=DAY,
            recent_cost=1284,
            increase_amount=482,
            due_days=7,
            delivered_date=DAY if due else None,
            due_date=due,
            **values,
        )
        db.add(request)
        db.commit()
        return request

    return make


@pytest.fixture
def spend(client, db):
    """쓰는 법: spend("pay", 10, range(7)). 며칠 전들에 하루 얼마를 썼는지."""
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="raw", mart_hash="mart")
    db.add(load)
    db.flush()

    def run(tag: str | None, cost: int, days: range, project: str = "pay-core") -> None:
        db.add_all(
            CostDaily(
                load_run_id=load.id,
                usage_date=ago(back),
                account_id="acct-fake",
                project_id=project,
                service="Compute",
                tag_team=tag,
                total_cost=cost,
            )
            for back in days
        )
        db.commit()

    return run


def read(client) -> dict:
    response = client.get("/api/home")
    assert response.status_code == 200
    return response.json()


def todos(client) -> dict[str, tuple[int, str]]:
    return {row["code"]: (row["count"], row["link"]) for row in read(client)["todos"]}


@pytest.mark.parametrize("role", list(Role))
def test_each_role_gets_its_own_todos(login, role) -> None:
    """할 일이 없어도 0으로 보내고, 받는 팀만 브리핑 대신 팀 비용을 받는다."""
    home = read(login(role))
    assert [row["code"] for row in home["todos"]] == CODES[role]
    assert {row["count"] for row in home["todos"]} == {0}
    is_receiver = role == Role.RECEIVER
    assert home["briefing"] == (None if is_receiver else [])
    assert (home["team_cost"] is not None) == is_receiver


def test_writer_todos(add, add_request, login) -> None:
    add("new")
    add("new", grade="caution")
    add("dismissed", dismiss_reason="other")
    for status in ("rejected", "author_check", "done_reply", "unable_reply"):
        add_request(status)
    add_request("delivered", due=DAY)
    add_request("in_progress", due=ago(1))
    # 이미 회신한 것과 새 요청서로 바뀐 것은 기한이 지나도 세지 않는다
    add_request("done_reply", due=ago(1))
    add_request("delivered", due=ago(1), ended_status="unable_reply")
    assert todos(login(Role.WRITER)) == {
        "unopened_warning": (1, "/cases?grade=warning&status=new"),
        "rejected": (1, "/requests?status=rejected"),
        "edited": (1, "/requests?status=author_check"),
        "replied": (3, "/requests?status=done_reply"),
        "overdue": (1, "/requests?status=delivered"),
    }


def test_raised_warning_is_not_lost(add, login) -> None:
    """확인한 주의가 경고로 오르면 상태는 확인함이지만 다시 열어야 한다 (RQ-ALERT-07)."""
    add("new")
    raised = add("checked")
    client = login(Role.WRITER)
    assert todos(client)["unopened_warning"] == (2, "/cases?grade=warning")
    client.post(f"/api/cases/{raised.id}/open")
    assert todos(client)["unopened_warning"] == (1, "/cases?grade=warning&status=new")


def test_receiver_counts_only_own_team(add_request, chat, login) -> None:
    add_request("approval_wait")
    add_request("delivered", due=DAY)
    add_request("in_progress", due=ago(1))
    add_request("delivered", chat, due=ago(1))
    assert todos(login(Role.RECEIVER)) == {
        "new_request": (1, "/inbox"),
        "in_progress": (1, "/inbox"),
        "overdue": (1, "/inbox"),
    }


def test_approver_and_admin_todos(add, add_request, login, db) -> None:
    add("team_wait")
    add_request("approval_wait")
    assert todos(login(Role.APPROVER)) == {"approval_wait": (1, "/approvals")}
    admin = login(Role.ADMIN)
    assert todos(admin) == {"team_wait": (1, "/tags"), "detection_failed": (0, "/data")}

    def add_run(status: str) -> None:
        db.add(
            DetectionRun(
                base_date=DAY, kind="daily", status=status, model_name="stat", settings_id=1
            )
        )
        db.commit()

    add_run("running")
    assert todos(admin)["detection_failed"] == (0, "/data")
    # 두 번 실패해도 다시 실행할 날은 하루다
    add_run("failed")
    add_run("failed")
    assert todos(admin)["detection_failed"] == (1, "/data")


def test_briefing_follows_case_list_order(add, login, pay) -> None:
    add("new", grade="caution", increase_amount=900)
    add("new", increase_amount=100, team_id=pay.id)
    add("delivered", increase_amount=500)
    add("closed", increase_amount=999)
    add("new", grade="caution", increase_amount=950)
    client = login(Role.APPROVER)
    items = read(client)["briefing"]
    assert [item["rank_no"] for item in items] == [1, 2, 3]
    listed = [row["id"] for row in client.get("/api/cases").json()["items"]]
    assert [item["case_id"] for item in items] == listed[:3]
    assert [item["increase_amount"] for item in items] == [500, 100, 950]
    assert items[1]["team"] == {"id": pay.id, "name": "결제팀"}


def test_briefing_numbers(add, spend, login) -> None:
    case = add("new", project="pay-core")
    spend("pay", 80, range(-1, 40))
    spend(None, 20, range(3))
    item = read(login(Role.WRITER))["briefing"][0]
    assert item == {
        "rank_no": 1,
        "case_id": case.id,
        "kind": "increase",
        "project_id": "pay-core",
        "service": "Compute",
        "grade": "warning",
        "team": None,
        "status": "new",
        "recent_cost": 1284,
        "baseline_cost": 802,
        "increase_amount": 482,
        "increase_rate": 0.601,
        # 오래된 날부터 14일. 태그가 없는 줄도 더하고 기준일 뒤는 넣지 않는다
        "daily": [80] * 11 + [100] * 3,
        "cause_code": None,
        "reason": None,
    }


def test_briefing_uses_last_investigation(add, login, db) -> None:
    case = add("new")
    client = login(Role.WRITER)
    for status, cause in (("done", "new_resource"), ("held", None)):
        db.add(Investigation(case_id=case.id, status=status, cause_code=cause, base_date=DAY))
        db.commit()
        assert read(client)["briefing"][0]["cause_code"] == cause


def test_briefing_without_rate(add, spend, login) -> None:
    """새 비용은 증가율이 없고, 안 쓰는 곳은 묶는 일이 생기기 전까지 하루 비용을 비운다."""
    spend("pay", 80, range(20))
    add("new", project="pay-core", kind="idle", result={"increase_rate": None})
    add("new", grade="caution", result={"baseline_cost": 0, "increase_rate": None})
    idle, new = read(login(Role.WRITER))["briefing"]
    assert (idle["kind"], idle["daily"], idle["increase_rate"]) == ("idle", [], None)
    assert (new["kind"], new["baseline_cost"], new["increase_rate"]) == ("increase", 0, None)
    assert new["daily"] == [0] * 14


def test_briefing_graph_ends_with_its_numbers(add, spend, login, db) -> None:
    """기록이 모자라 숫자가 멈춘 건은 그래프도 그날까지만 그린다. 건 상세와 같다."""
    case = add("new", project="pay-core")
    db.get_one(DetectionRun, case.run_id).base_date = ago(3)
    db.commit()
    spend("pay", 5, range(3))
    spend("pay", 100, range(3, 20))
    client = login(Role.WRITER)
    trend = client.get(f"/api/cases/{case.id}").json()["trend"]
    assert (
        read(client)["briefing"][0]["daily"] == [day["cost"] for day in trend[-14:]] == [100] * 14
    )


def test_team_cost(add, spend, chat, login, pay) -> None:
    spend("pay", 20, range(-1, 7))
    spend("pay", 10, range(7, 35))
    # 비교하는 28일보다 앞의 비용은 넣지 않는다
    spend("pay", 999, range(35, 40))
    spend("pay", 5, range(7), project="new-one")
    spend("chat", 700, range(40))
    spend(None, 300, range(40))
    add("new", project="pay-core", team_id=pay.id)
    add("new", project="new-one", team_id=chat.id)
    cost = read(login(Role.RECEIVER))["team_cost"]
    assert cost["recent_cost"] == 7 * 25
    assert cost["baseline_cost"] == 70
    assert cost["increase_rate"] == 1.5
    assert [day["cost"] for day in cost["daily"]] == [10] * 21 + [25] * 7
    assert (cost["daily"][0]["date"], cost["daily"][-1]["date"]) == (str(ago(27)), str(DAY))
    assert cost["services"] == [
        {
            "project_id": "pay-core",
            "service": "Compute",
            "recent_cost": 140,
            "increase_rate": 1.0,
            "grade": "warning",
        },
        # 다른 팀이 확인할 건의 등급은 알려 주지 않는다
        {
            "project_id": "new-one",
            "service": "Compute",
            "recent_cost": 35,
            "increase_rate": None,
            "grade": None,
        },
    ]


def test_team_cost_compares_only_places_with_35_days(spend, login) -> None:
    """기준일 뒤의 기록은 보지 않는다. 34일 전에 시작한 곳까지만 견준다."""
    spend("pay", 10, range(35), project="old")
    spend("pay", 10, range(34), project="young")
    spend("pay", 9, range(-3, 0), project="later")
    cost = read(login(Role.RECEIVER))["team_cost"]
    assert [(row["project_id"], row["increase_rate"]) for row in cost["services"]] == [
        ("old", 0),
        ("young", None),
    ]


def test_team_cost_of_new_team(spend, login) -> None:
    """회사의 기록은 길어도 우리 팀이 이제 막 쓰기 시작했으면 견주지 않는다."""
    spend("chat", 700, range(60), project="other")
    spend("pay", 50, range(20))
    client = login(Role.RECEIVER)
    cost = read(client)["team_cost"]
    assert (cost["recent_cost"], cost["baseline_cost"], cost["increase_rate"]) == (350, None, None)
    # 오래된 곳을 우리 팀이 처음 쓰면 견줄 값이 0이다
    spend("pay", 10, range(3), project="other")
    services = read(client)["team_cost"]["services"]
    assert services[1]["project_id"] == "other"
    assert services[1]["increase_rate"] is None


def test_team_cost_with_refund(spend, login) -> None:
    spend("pay", 100, range(40))
    spend("pay", -30, range(40), project="refund")
    cost = read(login(Role.RECEIVER))["team_cost"]
    assert (cost["recent_cost"], cost["baseline_cost"]) == (490, 490)
    assert [row["project_id"] for row in cost["services"]] == ["pay-core"]


def test_team_cost_after_refund(spend, login) -> None:
    """지난 4주가 환불뿐이면 증가율이 뜻이 없다."""
    spend("pay", 100, range(7))
    spend("pay", -30, range(7, 40))
    cost = read(login(Role.RECEIVER))["team_cost"]
    assert (cost["baseline_cost"], cost["increase_rate"]) == (-210, None)


@pytest.mark.parametrize(("days", "baseline", "rate"), [(34, None, None), (35, 70, 0)])
def test_team_cost_needs_35_days(spend, login, days, baseline, rate) -> None:
    spend("pay", 10, range(days))
    cost = read(login(Role.RECEIVER))["team_cost"]
    assert (cost["baseline_cost"], cost["increase_rate"]) == (baseline, rate)
    assert cost["services"][0]["increase_rate"] == rate
