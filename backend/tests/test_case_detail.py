"""건 상세와 처음 연 것 남기기 (F-05-01). 값은 모두 지어낸 것이다."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.ai.models import Investigation
from app.auth.models import Team, User
from app.cases.models import Case, CaseTeamShare
from app.cases.service import find_since
from app.common.codes import CaseStatus, Role
from app.common.config import get_config
from app.costs.models import CostDaily
from app.data.models import LoadRun
from app.detection.models import DetectionResult, DetectionRun
from app.requests.models import CaseEvent, Request

DAY = date(2026, 11, 20)
NOW = datetime(2026, 11, 20, tzinfo=UTC)
PLACE = {"project_id": "pay-core", "service": "Compute"}


def ago(days: int) -> date:
    return DAY - timedelta(days=days)


@pytest.fixture
def team(client, db) -> Team:
    return db.scalar(select(Team).where(Team.code == "pay"))


@pytest.fixture
def add(client, db):
    """쓰는 법: add(status="checked"). result 로 탐지 결과의 값을 바꾼다."""

    def make(*, result: dict | None = None, base_date: date = DAY, **values) -> int:
        kind = values.pop("kind", "increase")
        run = DetectionRun(
            base_date=base_date, kind="daily", status="done", model_name="stat", settings_id=1
        )
        db.add(run)
        db.flush()
        numbers = {
            "result_code": "normal",
            "recent_cost": 1284,
            "baseline_cost": 802,
            "increase_rate": "0.6010",
            "share": "0.4210",
            "expected_cost": 802,
            "expected_low": 724,
            "expected_high": 880,
            "is_over": True,
        }
        row = DetectionResult(run_id=run.id, kind=kind, **PLACE, **numbers | (result or {}))
        db.add(row)
        db.flush()
        base = {"grade": "warning", "found_date": DAY, "increase_amount": 482}
        case = Case(kind=kind, run_id=run.id, result_id=row.id, **PLACE, **base | values)
        db.add(case)
        db.commit()
        return case.id

    return make


@pytest.fixture
def add_costs(db):
    """날마다 두 줄(팀 태그 있음, 없음)로 나눠 넣는다. 최근 사흘은 두 배를 쓴다."""

    def make(days: int = 45, *, resources: bool = True) -> None:
        load = LoadRun(data_kind="synthetic", status="done", raw_hash="raw", mart_hash="mart")
        db.add(load)
        db.flush()
        for back in range(-1, days):
            is_high = back < 3
            for tag, cost, count in (("pay", 80, 10), (None, 20, 2)):
                db.add(
                    CostDaily(
                        load_run_id=load.id,
                        usage_date=ago(back),
                        account_id="acct-fake",
                        tag_team=tag,
                        total_cost=cost * (2 if is_high else 1),
                        resource_count=count + (4 if is_high else 0) if resources else None,
                        **PLACE,
                    )
                )
        db.commit()

    return make


@pytest.mark.parametrize("role", list(Role))
def test_roles(add, login, role) -> None:
    case_id = add()
    client = login(role)
    read = client.get(f"/api/cases/{case_id}")
    opened = client.post(f"/api/cases/{case_id}/open")
    assert read.status_code == (403 if role == Role.RECEIVER else 200)
    assert opened.status_code == (200 if role == Role.WRITER else 403)
    if role == Role.RECEIVER:
        assert "pay-core" not in read.text


def test_missing_case(login) -> None:
    writer = login(Role.WRITER)
    assert writer.get("/api/cases/999").json()["code"] == "not_found"
    assert writer.post("/api/cases/999/open").json()["code"] == "not_found"


def test_shape(add, login, db, team) -> None:
    case_id = add(status="checked", team_id=team.id, team_source="tag", warning_opened_at=NOW)
    db.add_all(
        [
            CaseTeamShare(case_id=case_id, team_id=None, increase_amount=82),
            CaseTeamShare(case_id=case_id, team_id=team.id, increase_amount=400),
        ]
    )
    db.commit()
    body = login(Role.WRITER).get(f"/api/cases/{case_id}").json()
    trend = body.pop("trend")
    assert len(trend) == 35
    ref = {"id": team.id, "name": team.name}
    assert body == {
        "id": case_id,
        "version": 1,
        "kind": "increase",
        "grade": "warning",
        "status": "checked",
        **PLACE,
        "sku": None,
        "team": ref,
        "team_source": "tag",
        "found_date": "2026-11-20",
        "is_declining": False,
        "numbers": {
            "result_code": "normal",
            "recent_cost": 1284,
            "baseline_cost": 802,
            "increase_amount": 482,
            "increase_rate": 0.601,
            "share": 0.421,
            "expected_cost": 802,
            "expected_low": 724,
            "expected_high": 880,
            "usage_ratio": None,
            "cost_ratio": None,
        },
        "criteria": {"rate": 0.5, "share": 0.1, "cost_limit": None},
        "increased_since": None,
        "resource_count": None,
        "shares": [
            {"team": ref, "increase_amount": 400},
            {"team": None, "increase_amount": 82},
        ],
        "investigation": {
            "status": "disabled",
            "cause_code": None,
            "summary": None,
            "evidence": [],
            "other_causes": [],
            "check_points": [],
            "base_date": None,
            "finished_at": None,
        },
        "current_request_id": None,
        "allowed_actions": ["write_request", "dismiss"],
    }


def test_trend(add, add_costs, login, db) -> None:
    case_id = add()
    add_costs()
    # 어제의 탐지에도 예상 범위가 있고, 그 앞은 탐지한 적이 없다
    run = DetectionRun(
        base_date=ago(1), kind="daily", status="done", model_name="stat", settings_id=1
    )
    db.add(run)
    db.flush()
    db.add(
        DetectionResult(
            run_id=run.id,
            kind="increase",
            result_code="normal",
            recent_cost=900,
            expected_low=700,
            expected_high=800,
            is_over=True,
            **PLACE,
        )
    )
    db.commit()
    body = login(Role.WRITER).get(f"/api/cases/{case_id}").json()
    trend = body["trend"]
    # 기준일 뒤의 비용은 넣지 않는다 (F-00-07)
    assert (trend[0]["date"], trend[-1]["date"]) == ("2026-10-17", "2026-11-20")
    assert trend[-1] == {
        "date": "2026-11-20",
        "cost": 200,
        "recent_cost": 1000,
        "expected_low": 724,
        "expected_high": 880,
    }
    assert (trend[-2]["expected_low"], trend[-2]["expected_high"]) == (700, 800)
    assert (trend[-3]["expected_low"], trend[-3]["expected_high"]) == (None, None)
    # 35일의 첫날도 앞 6일을 더한 7일 합계다
    assert (trend[0]["cost"], trend[0]["recent_cost"]) == (100, 700)
    assert body["increased_since"] == "2026-11-18"
    assert body["resource_count"] == {"before": 12, "after": 20}
    assert "acct-fake" not in str(body)


def test_trend_ends_on_last_detection(add, add_costs, login) -> None:
    """찾은 뒤에도 숫자가 새로 고쳐지므로, 찾은 날이 아니라 마지막으로 탐지한 날까지 보여 준다."""
    add_costs()
    case_id = add(base_date=ago(1), found_date=ago(5))
    trend = login(Role.WRITER).get(f"/api/cases/{case_id}").json()["trend"]
    assert (len(trend), trend[-1]["date"], trend[-1]["recent_cost"]) == (35, "2026-11-19", 900)


def test_other_places_are_not_mixed(add, add_costs, login, db) -> None:
    """같은 프로젝트의 다른 서비스와, 실패한 탐지의 값은 넣지 않는다."""
    case_id = add()
    add_costs()
    load_id = db.scalar(select(LoadRun.id))
    db.add(
        CostDaily(
            load_run_id=load_id,
            usage_date=DAY,
            project_id="pay-core",
            service="Storage",
            total_cost=999,
            resource_count=50,
        )
    )
    for back, status, service in ((0, "done", "Storage"), (1, "failed", "Compute")):
        run = db.scalar(select(DetectionRun)) if back == 0 else None
        if run is None:
            run = DetectionRun(
                base_date=ago(back), kind="daily", status=status, model_name="stat", settings_id=1
            )
            db.add(run)
            db.flush()
        db.add(
            DetectionResult(
                run_id=run.id,
                kind="increase",
                project_id="pay-core",
                service=service,
                result_code="normal",
                recent_cost=1,
                expected_low=1,
                expected_high=2,
                is_over=False,
            )
        )
    db.commit()
    body = login(Role.WRITER).get(f"/api/cases/{case_id}").json()
    assert (body["trend"][-1]["cost"], body["trend"][-1]["expected_low"]) == (200, 724)
    assert body["trend"][-2]["expected_low"] is None
    assert body["resource_count"]["after"] == 20


def test_no_resource_record(add, add_costs, login) -> None:
    case_id = add()
    add_costs(resources=False)
    assert login(Role.WRITER).get(f"/api/cases/{case_id}").json()["resource_count"] is None


def test_new_cost(add, login) -> None:
    empty = {"result_code": "new_cost", "baseline_cost": 0, "increase_rate": None}
    body = login(Role.WRITER).get(f"/api/cases/{add(result=empty)}").json()
    assert body["numbers"]["result_code"] == "new_cost"
    assert body["numbers"]["increase_rate"] is None


def test_idle(add, add_costs, login) -> None:
    """안 쓰는 곳은 묶인 리소스만 봐야 하므로 프로젝트 전체의 추이를 주지 않는다."""
    ratios = {"usage_ratio": "0.12", "cost_ratio": "0.95", "increase_rate": None, "share": None}
    add_costs()
    case_id = add(kind="idle", grade="caution", increase_amount=300, result=ratios)
    body = login(Role.WRITER).get(f"/api/cases/{case_id}").json()
    assert (body["numbers"]["usage_ratio"], body["numbers"]["cost_ratio"]) == (0.12, 0.95)
    assert body["numbers"]["increase_amount"] == 300
    assert (body["criteria"], body["trend"], body["resource_count"]) == (None, [], None)


def test_caution_uses_caution_criteria(add, login) -> None:
    body = login(Role.WRITER).get(f"/api/cases/{add(grade='caution')}").json()
    assert body["criteria"] == {"rate": 0.3, "share": 0.05, "cost_limit": None}


def test_open_checks_once(add, login, db) -> None:
    case_id = add()
    writer = login(Role.WRITER)
    # 읽기만 해서는 바뀌지 않는다
    before = writer.get(f"/api/cases/{case_id}").json()
    assert (before["status"], before["allowed_actions"]) == ("new", ["open", "dismiss"])

    opened = writer.post(f"/api/cases/{case_id}/open").json()
    assert (opened["status"], opened["version"]) == ("checked", 2)
    assert opened["allowed_actions"] == ["write_request", "dismiss"]
    first = db.get_one(Case, case_id).warning_opened_at
    assert first is not None

    # 저장까지 끝냈으므로 되돌려도 남는다
    db.rollback()
    assert db.get_one(Case, case_id).status == "checked"

    again = writer.post(f"/api/cases/{case_id}/open").json()
    assert (again["status"], again["version"]) == ("checked", 2)
    assert db.get_one(Case, case_id).warning_opened_at == first
    events = db.scalars(select(CaseEvent).where(CaseEvent.case_id == case_id)).all()
    assert [(event.from_status, event.to_status) for event in events] == [("new", "checked")]


def test_open_caution_leaves_no_warning_time(add, login, db) -> None:
    case_id = add(grade="caution")
    assert login(Role.WRITER).post(f"/api/cases/{case_id}/open").json()["status"] == "checked"
    assert db.get_one(Case, case_id).warning_opened_at is None


def test_open_again_after_grade_up(add, login, db) -> None:
    """확인한 주의가 경고로 오르면 다시 연 것을 남긴다. 상태와 version 은 그대로다."""
    case_id = add(status="checked")
    writer = login(Role.WRITER)
    assert "open" in writer.get(f"/api/cases/{case_id}").json()["allowed_actions"]
    opened = writer.post(f"/api/cases/{case_id}/open").json()
    assert (opened["status"], opened["version"]) == ("checked", 1)
    assert "open" not in opened["allowed_actions"]
    assert db.get_one(Case, case_id).warning_opened_at is not None


def test_only_writer_leaves_warning_opened(add, login, db) -> None:
    case_id = add(status="checked")
    for role in (Role.APPROVER, Role.ADMIN):
        client = login(role)
        assert "open" not in client.get(f"/api/cases/{case_id}").json()["allowed_actions"]
        assert client.post(f"/api/cases/{case_id}/open").status_code == 403
    assert db.get_one(Case, case_id).warning_opened_at is None


def test_finished_case_stays(add, login, db) -> None:
    case_id = add(status="closed")
    opened = login(Role.WRITER).post(f"/api/cases/{case_id}/open").json()
    assert (opened["status"], opened["allowed_actions"]) == ("closed", [])
    assert db.get_one(Case, case_id).warning_opened_at is None


def test_actions_by_role(add, login) -> None:
    case_id = add(status="team_wait", warning_opened_at=NOW)
    actions = {
        role: login(role).get(f"/api/cases/{case_id}").json()["allowed_actions"]
        for role in (Role.WRITER, Role.APPROVER, Role.ADMIN)
    }
    assert actions == {"writer": ["dismiss"], "approver": [], "admin": ["set_team"]}


def test_current_request(add, login, db, team) -> None:
    case_id = add(status="drafting", team_id=team.id, warning_opened_at=NOW)
    author = db.scalar(select(User.id).where(User.role == Role.WRITER))
    for number, ended in ((1, CaseStatus.UNABLE_REPLY), (2, None)):
        db.add(
            Request(
                case_id=case_id,
                request_no=number,
                title="비용 증가 확인 요청",
                author_id=author,
                team_id=team.id,
                base_date=DAY,
                recent_cost=1284,
                increase_amount=482,
                due_days=7,
                ended_status=ended,
            )
        )
        db.flush()
    db.commit()
    last = db.scalar(select(Request.id).where(Request.request_no == 2))
    body = login(Role.APPROVER).get(f"/api/cases/{case_id}").json()
    assert body["current_request_id"] == last
    # 승인 요청처럼 요청서에서 하는 일은 넣지 않는다
    assert login(Role.WRITER).get(f"/api/cases/{case_id}").json()["allowed_actions"] == ["dismiss"]


def test_investigation_status(add, login, db, monkeypatch) -> None:
    monkeypatch.setattr(get_config(), "llm_enabled", True)
    monkeypatch.setattr(get_config(), "llm_model", "fake")
    case_id = add()
    writer = login(Role.WRITER)

    def status() -> str:
        return writer.get(f"/api/cases/{case_id}").json()["investigation"]["status"]

    assert status() == "none"
    for saved in ("failed", "running"):
        db.add(Investigation(case_id=case_id, status=saved, base_date=DAY))
        db.commit()
        assert status() == saved


def test_since_compares_same_weekday() -> None:
    dates = [ago(back) for back in reversed(range(35))]
    # 주말에 늘 두 배를 쓰면 주말은 늘어난 날이 아니다
    costs = {day: Decimal(200 if day.weekday() >= 5 else 100) for day in dates}
    assert find_since(costs, dates) is None
    # 30% 는 아직 아니고, 넘으면 늘어난 날이다
    costs[ago(3)] = Decimal(130)
    assert find_since(costs, dates) is None
    costs[ago(2)] = Decimal(131)
    assert find_since(costs, dates) == ago(2)


def test_since_goes_back_over_a_week() -> None:
    """열흘 전부터 늘었으면 최근 7일의 첫날이 아니라 열흘 전이다."""
    dates = [ago(back) for back in reversed(range(35))]
    costs = {day: Decimal(200 if day >= ago(9) else 100) for day in dates}
    assert find_since(costs, dates) == ago(9)
