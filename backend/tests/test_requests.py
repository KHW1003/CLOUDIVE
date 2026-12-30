"""상태와 이력 (담당 채은)."""

from collections.abc import Callable
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import Case
from app.cli import seed_dev
from app.common.codes import EventType, Role
from app.common.errors import ApiError
from app.detection.models import DetectionResult, DetectionRun
from app.requests import service
from app.requests.models import CaseEvent, Request
from app.requests.service import add_event, change_status

DAY = date(2026, 11, 20)


@pytest.fixture
def case(db: Session) -> Case:
    seed_dev(db)
    key = {"kind": "increase", "project_id": "결제", "service": "Compute"}
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()
    result = DetectionResult(
        run_id=run.id, result_code="normal", recent_cost=1284, is_over=True, **key
    )
    db.add(result)
    db.flush()
    case = Case(
        run_id=run.id,
        result_id=result.id,
        grade="warning",
        found_date=DAY,
        increase_amount=482,
        **key,
    )
    db.add(case)
    db.flush()
    return case


@pytest.fixture
def users(db: Session, case: Case) -> dict[str, User]:
    """역할마다 계정 하나. 건은 받는 팀의 것으로 둔다."""
    found = {user.role: user for user in db.scalars(select(User))}
    case.team_id = found[Role.RECEIVER].team_id
    db.flush()
    return found


@pytest.fixture
def notices(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    seen: list[str] = []
    monkeypatch.setattr(service, "notify", lambda db, **notice: seen.append(notice["kind"]))
    return seen


@pytest.fixture
def request_(db: Session, case: Case, users: dict[str, User]) -> Request:
    row = Request(
        case_id=case.id,
        request_no=1,
        title="결제 Compute 비용 증가 확인 요청",
        author_id=users["writer"].id,
        team_id=case.team_id,
        base_date=DAY,
        recent_cost=1284,
        increase_amount=482,
        due_days=7,
    )
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def act(db: Session, case: Case, users: dict[str, User], notices: list[str]) -> Callable[..., Case]:
    """쓰는 법: act("submit", "writer"). version 을 주지 않으면 지금 번호를 쓴다."""

    def run(action: str, role: str, reason: str | None = None, version: int | None = None) -> Case:
        return change_status(
            db,
            case_id=case.id,
            action=action,
            actor=users[role],
            version=case.version if version is None else version,
            reason=reason,
        )

    return run


def deliver(db: Session, request: Request, users: dict[str, User]) -> None:
    request.approver_id = users["approver"].id
    request.delivered_date = DAY
    db.flush()


def test_add_event_by_service(db: Session, case: Case) -> None:
    add_event(db, case_id=case.id, event_type=EventType.FOUND, base_date=DAY)

    event = db.scalars(select(CaseEvent)).one()
    assert (event.case_id, event.event_type, event.base_date) == (case.id, "found", DAY)
    # 서비스가 한 일은 사람을 비운다
    assert (event.actor_id, event.reason) == (None, None)


def test_add_event_by_person(db: Session, case: Case) -> None:
    admin = db.scalars(select(User).where(User.role == "admin")).one()
    add_event(
        db,
        case_id=case.id,
        event_type=EventType.TEAM_SET,
        base_date=DAY,
        actor=admin,
        reason="결제팀이 쓰는 프로젝트",
    )

    event = db.scalars(select(CaseEvent)).one()
    assert (event.event_type, event.actor_id) == ("team_set", admin.id)
    assert event.reason == "결제팀이 쓰는 프로젝트"


def test_whole_flow(
    db: Session,
    case: Case,
    users: dict[str, User],
    request_: Request,
    notices: list[str],
    act: Callable[..., Case],
) -> None:
    act("open", "writer")
    act("write_request", "writer")
    act("submit", "writer")
    act("approve", "approver")
    deliver(db, request_, users)
    act("start", "receiver")
    act("complete", "receiver", "밤에는 서버를 끄도록 했습니다.")
    act("close", "writer")

    assert (case.status, case.version) == ("closed", 8)
    assert (case.closed_date, case.closed_amount) == (DAY, 482)
    assert notices == ["approval_needed", "delivered", "replied"]

    events = db.scalars(select(CaseEvent).order_by(CaseEvent.id)).all()
    assert [(e.from_status, e.to_status) for e in events] == [
        ("new", "checked"),
        ("checked", "drafting"),
        ("drafting", "approval_wait"),
        ("approval_wait", "delivered"),
        ("delivered", "in_progress"),
        ("in_progress", "done_reply"),
        ("done_reply", "closed"),
    ]
    assert events[5].actor_id == users["receiver"].id
    assert events[5].reason == "밤에는 서버를 끄도록 했습니다."
    assert {e.request_id for e in events} == {request_.id}


def test_unknown_team_goes_to_admin(
    db: Session, case: Case, notices: list[str], act: Callable[..., Case], users: dict[str, User]
) -> None:
    case.status, case.team_id = "checked", None
    db.flush()
    assert act("write_request", "writer").status == "team_wait"

    case.team_id = users["receiver"].team_id
    assert act("set_team", "admin").status == "checked"
    assert notices == ["team_needed", "team_set"]
    kinds = db.scalars(select(CaseEvent.event_type).order_by(CaseEvent.id)).all()
    assert kinds == ["status", "team_set"]


def test_save_leaves_no_event(db: Session, case: Case, act: Callable[..., Case]) -> None:
    case.status = "drafting"
    db.flush()
    assert (act("save", "writer").status, case.version) == ("drafting", 2)
    assert db.scalars(select(CaseEvent)).all() == []


@pytest.mark.parametrize(
    ("status", "action", "role", "code"),
    [
        ("approval_wait", "approve", "writer", "forbidden"),
        ("drafting", "submit", "admin", "forbidden"),
        ("drafting", "approve", "approver", "already_handled"),
        ("closed", "open", "writer", "already_handled"),
        ("approval_wait", "reject", "approver", "invalid_input"),
        # 승인하기 전에는 받는 팀에게 있는지도 알려 주지 않는다
        ("approval_wait", "start", "receiver", "not_found"),
    ],
)
def test_blocked(
    db: Session,
    case: Case,
    request_: Request,
    act: Callable[..., Case],
    status: str,
    action: str,
    role: str,
    code: str,
) -> None:
    case.status = status
    db.flush()
    with pytest.raises(ApiError) as error:
        act(action, role)
    assert error.value.code == code
    assert (case.status, case.version) == (status, 1)
    assert db.scalars(select(CaseEvent)).all() == []


def test_blank_reason_is_rejected(
    db: Session, case: Case, request_: Request, act: Callable[..., Case]
) -> None:
    case.status = "approval_wait"
    db.flush()
    with pytest.raises(ApiError) as error:
        act("reject", "approver", "   ")
    assert error.value.fields[0].field == "reason"


def test_same_version_works_once(
    db: Session, case: Case, request_: Request, act: Callable[..., Case]
) -> None:
    case.status = "approval_wait"
    db.flush()
    act("approve", "approver", version=1)
    with pytest.raises(ApiError) as error:
        act("approve", "approver", version=1)
    assert error.value.code == "already_handled"


def test_other_team_cannot_see(
    db: Session, case: Case, users: dict[str, User], request_: Request, act: Callable[..., Case]
) -> None:
    other = Team(code="chat", name="채팅팀")
    db.add(other)
    db.flush()
    case.status, request_.team_id = "delivered", other.id
    deliver(db, request_, users)
    with pytest.raises(ApiError) as error:
        act("start", "receiver")
    assert error.value.code == "not_found"


def test_author_cannot_approve(
    db: Session, case: Case, users: dict[str, User], request_: Request, act: Callable[..., Case]
) -> None:
    case.status, request_.author_id = "approval_wait", users["approver"].id
    db.flush()
    with pytest.raises(ApiError) as error:
        act("approve", "approver")
    assert error.value.code == "own_request"


def test_only_author_can_cancel(
    db: Session, case: Case, users: dict[str, User], request_: Request, act: Callable[..., Case]
) -> None:
    case.status, request_.author_id = "delivered", users["admin"].id
    db.flush()
    with pytest.raises(ApiError) as error:
        act("cancel", "writer", "잘못 보냈습니다.")
    assert error.value.code == "forbidden"


def test_dismiss_keeps_reason_filled_before(
    db: Session, case: Case, act: Callable[..., Case]
) -> None:
    case.status, case.dismiss_reason = "checked", "planned"
    act("dismiss", "writer", "계획된 증가")
    assert (case.status, case.dismiss_reason, case.closed_date) == ("dismissed", "planned", DAY)


TEXT = {
    "cause_text": "최근 7일 비용이 1,284로 482 늘었습니다.",
    "actual_reason": None,
    "action_text": "밤에도 필요한 서버인지 확인해 주십시오.",
    "due_days": 5,
}


@pytest.fixture
def written(login, db: Session, case: Case, users: dict[str, User]) -> tuple[TestClient, dict]:
    """작성자가 요청서를 막 만든 상태."""
    case.status = "checked"
    db.commit()
    client = login(Role.WRITER)
    made = client.post(f"/api/cases/{case.id}/requests", json={"version": case.version}).json()
    return client, client.get(f"/api/requests/{made['request_id']}").json()


def test_write_fixes_numbers(written: tuple[TestClient, dict], db: Session, case: Case) -> None:
    _, body = written
    assert (body["status"], body["request_no"], body["due_days"]) == ("drafting", 1, 7)
    assert body["title"] == "결제 Compute 비용 증가 확인 요청"
    assert (body["period_from"], body["period_to"]) == ("2026-11-14", "2026-11-20")
    assert body["numbers"]["recent_cost"] == 1284
    assert body["numbers"]["increase_amount"] == 482
    assert body["team"]["name"] == "결제팀"
    assert (body["versions"], body["other_shares"]) == ([], None)
    assert body["allowed_actions"] == ["save", "submit", "dismiss"]


def test_unknown_team_makes_no_request(login, db: Session, case: Case) -> None:
    case.status = "checked"
    db.commit()
    answer = login(Role.WRITER).post(f"/api/cases/{case.id}/requests", json={"version": 1})
    assert answer.json() == {"request_id": None, "status": "team_wait"}
    assert db.scalars(select(Request)).all() == []


def test_save_keeps_every_version(written: tuple[TestClient, dict]) -> None:
    client, body = written
    url = f"/api/requests/{body['id']}/versions"
    first = client.post(url, json={**TEXT, "version": body["version"]}).json()
    second = client.post(
        url, json={**TEXT, "cause_text": "비용이 999 늘었습니다.", "version": first["version"]}
    ).json()

    assert [v["version_no"] for v in second["versions"]] == [1, 2]
    assert second["versions"][0]["cause_text"] == TEXT["cause_text"]
    assert second["versions"][1]["user_name"] == "김작성"
    assert (second["version"], second["due_days"]) == (body["version"] + 2, 5)
    # 계산한 값에 없는 숫자는 막지 않고 알려만 준다
    assert (first["number_warnings"], second["number_warnings"]) == ([], ["999"])
    # 옛 화면에서 누른 저장은 받지 않는다
    old = client.post(url, json={**TEXT, "version": body["version"]})
    assert (old.status_code, old.json()["code"]) == (409, "already_handled")


@pytest.mark.parametrize("days", [0, 31])
def test_due_days_range(written: tuple[TestClient, dict], days: int) -> None:
    client, body = written
    answer = client.post(
        f"/api/requests/{body['id']}/versions",
        json={**TEXT, "due_days": days, "version": body["version"]},
    )
    assert answer.status_code == 422
    assert answer.json()["fields"][0]["field"] == "due_days"


def test_submit_needs_text(written: tuple[TestClient, dict]) -> None:
    client, body = written
    url = f"/api/requests/{body['id']}"
    empty = client.post(f"{url}/submit", json={"version": body["version"]})
    assert empty.status_code == 422
    assert [f["field"] for f in empty.json()["fields"]] == ["cause_text", "action_text"]

    saved = client.post(f"{url}/versions", json={**TEXT, "version": body["version"]}).json()
    sent = client.post(f"{url}/submit", json={"version": saved["version"]}).json()
    assert (sent["status"], sent["waiting_since"]) == ("approval_wait", "2026-11-20")
    # 승인을 요청한 뒤에는 고칠 수 없다
    late = client.post(f"{url}/versions", json={**TEXT, "version": sent["version"]})
    assert late.status_code == 409


def test_who_can_read(
    written: tuple[TestClient, dict], login, db: Session, users: dict[str, User]
) -> None:
    client, body = written
    url = f"/api/requests/{body['id']}"
    for _ in range(2):
        body = client.post(f"{url}/versions", json={**TEXT, "version": body["version"]}).json()

    assert login(Role.APPROVER).get(url).json()["allowed_actions"] == []
    # 전달하기 전에는 받는 팀에게 없는 것으로 답한다
    assert login(Role.RECEIVER).get(url).status_code == 404

    row = db.get_one(Request, body["id"])
    db.get_one(Case, row.case_id).status = "delivered"
    row.due_date = DAY
    deliver(db, row, users)
    db.commit()
    seen = login(Role.RECEIVER).get(url).json()
    assert [v["version_no"] for v in seen["versions"]] == [2]
    assert seen["allowed_actions"] == ["start", "unable"]
    # 기한 당일은 아직 지난 것이 아니다
    assert seen["is_overdue"] is False


def test_only_writer_can_write(login, db: Session, case: Case) -> None:
    client = login(Role.APPROVER)
    answer = client.post(f"/api/cases/{case.id}/requests", json={"version": 1})
    assert answer.status_code == 403


def test_request_again(
    written: tuple[TestClient, dict], db: Session, case: Case, users: dict[str, User]
) -> None:
    client, body = written
    case.status = "unable_reply"
    db.commit()
    again = client.post(f"/api/cases/{case.id}/requests", json={"version": case.version}).json()
    assert again["request_id"] != body["id"]
    new = client.get(f"/api/requests/{again['request_id']}").json()
    old = client.get(f"/api/requests/{body['id']}").json()
    assert (new["request_no"], new["status"]) == (2, "drafting")
    # 이전 요청서는 그때 상태로 남고 손댈 수 없다
    assert (old["status"], old["allowed_actions"]) == ("unable_reply", [])
    late = client.post(f"/api/requests/{old['id']}/submit", json={"version": new["version"]})
    assert late.status_code == 409
