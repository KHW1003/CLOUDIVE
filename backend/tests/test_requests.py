"""상태와 이력 (담당 채은)."""

from collections.abc import Callable
from datetime import date

import pytest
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
