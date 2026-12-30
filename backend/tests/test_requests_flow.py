"""승인, 반려, 회신과 목록, 이력 API (담당 채은)."""

from collections.abc import Callable
from datetime import date, timedelta

import pytest
from httpx import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import Case
from app.clock.models import AppState
from app.common.codes import Role
from app.detection.models import DetectionResult, DetectionRun
from app.notices.models import Notification
from app.requests.models import CaseEvent, Request, RequestVersion

DAY = date(2026, 11, 20)
Act = Callable[..., Response]


@pytest.fixture
def make(client, db: Session) -> Callable[..., Request]:
    """쓰는 법: make("approval_wait"). 전달한 뒤의 상태면 due 로 기한을 정한다."""
    users = {user.role: user for user in db.scalars(select(User))}
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()

    def run_make(
        status: str, project: str = "pay-core", due: date | None = None, team: Team | None = None
    ) -> Request:
        key = {"kind": "increase", "project_id": project, "service": "Compute"}
        result = DetectionResult(
            run_id=run.id, result_code="normal", recent_cost=1284, is_over=True, **key
        )
        db.add(result)
        db.flush()
        team_id = team.id if team else users["receiver"].team_id
        case = Case(
            run_id=run.id,
            result_id=result.id,
            grade="warning",
            status=status,
            found_date=DAY,
            increase_amount=482,
            team_id=team_id,
            **key,
        )
        db.add(case)
        db.flush()
        request = Request(
            case_id=case.id,
            request_no=1,
            title=f"{project} Compute 비용 증가 확인 요청",
            author_id=users["writer"].id,
            team_id=team_id,
            base_date=DAY,
            recent_cost=1284,
            increase_amount=482,
            due_days=7,
            approver_id=users["approver"].id if due else None,
            delivered_date=DAY if due else None,
            due_date=due,
        )
        db.add(request)
        db.flush()
        db.add(
            RequestVersion(
                request_id=request.id,
                version_no=1,
                written_by="writer",
                user_id=users["writer"].id,
                cause_text="원인",
                action_text="요청할 일",
            )
        )
        db.commit()
        return request

    return run_make


@pytest.fixture
def act(login, db: Session) -> Act:
    """쓰는 법: act(Role.APPROVER, request, "approve"). 지금 version 으로 누른다."""

    def run(role: Role, request: Request, action: str, reason: str | None = None) -> Response:
        version = db.get_one(Case, request.case_id).version
        body = {"version": version, "reason": reason}
        return login(role).post(f"/api/requests/{request.id}/{action}", json=body)

    return run


def test_approve_to_close(make, act: Act, login, db: Session) -> None:
    request = make("approval_wait")
    approved = act(Role.APPROVER, request, "approve").json()
    assert (approved["status"], approved["grade"]) == ("delivered", "warning")
    assert approved["approver"]["name"] == "박승인"
    assert (approved["delivered_date"], approved["due_date"]) == ("2026-11-20", "2026-11-27")

    assert act(Role.RECEIVER, request, "start").json()["status"] == "in_progress"
    done = act(Role.RECEIVER, request, "complete", "밤에는 서버를 끄도록 했습니다.").json()
    assert (done["status"], done["reply_note"]) == ("done_reply", "밤에는 서버를 끄도록 했습니다.")
    closed = act(Role.WRITER, request, "close").json()
    assert (closed["status"], closed["allowed_actions"]) == ("closed", [])

    kinds = db.scalars(select(Notification.kind).order_by(Notification.id)).all()
    assert kinds == ["delivered", "delivered", "replied"]

    events = login(Role.ADMIN).get(f"/api/cases/{request.case_id}/events").json()
    assert events["total"] == 4
    assert [event["to_status"] for event in events["items"]] == [
        "delivered",
        "in_progress",
        "done_reply",
        "closed",
    ]
    assert events["items"][0]["actor"]["name"] == "박승인"
    assert events["items"][2]["reason"] == "밤에는 서버를 끄도록 했습니다."


def test_reject_and_revise(make, act: Act) -> None:
    request = make("approval_wait")
    rejected = act(Role.APPROVER, request, "reject", "원인을 더 적어 주십시오.").json()
    assert (rejected["status"], rejected["reject_reason"]) == (
        "rejected",
        "원인을 더 적어 주십시오.",
    )
    # 고쳐 쓰는 동안에도 이유가 보인다
    again = act(Role.WRITER, request, "revise").json()
    assert (again["status"], again["reject_reason"]) == ("drafting", "원인을 더 적어 주십시오.")


def test_withdraw(make, act: Act) -> None:
    assert act(Role.WRITER, make("approval_wait"), "withdraw").json()["status"] == "drafting"


def test_cancel_and_unable(make, act: Act, login) -> None:
    first = make("delivered", due=DAY)
    assert act(Role.WRITER, first, "cancel", "잘못 보냈습니다.").json()["status"] == "canceled"
    # 받는 팀도 왜 취소되었는지 볼 수 있다
    seen = login(Role.RECEIVER).get(f"/api/requests/{first.id}").json()
    assert (seen["status"], seen["cancel_reason"]) == ("canceled", "잘못 보냈습니다.")
    second = make("delivered", project="chat-core", due=DAY)
    reply = act(Role.RECEIVER, second, "unable", "우리 팀 서버가 아닙니다.").json()
    assert (reply["status"], reply["reply_note"]) == ("unable_reply", "우리 팀 서버가 아닙니다.")


def test_reassign_to_other_team(make, act: Act, login, db: Session) -> None:
    other = Team(code="chat", name="채팅팀")
    db.add(other)
    db.flush()
    first = make("delivered", due=DAY)
    act(Role.RECEIVER, first, "unable", "우리 팀 서버가 아닙니다.")

    ended = act(Role.WRITER, first, "reassign").json()
    # 옛 요청서는 회신을 받은 모습 그대로 남고, 더 손댈 수 없다
    assert (ended["status"], ended["allowed_actions"]) == ("unable_reply", [])
    assert act(Role.WRITER, first, "close").status_code == 409
    case = db.get_one(Case, first.case_id)
    assert (case.status, case.team_id, case.team_source) == ("team_wait", None, None)
    last = db.scalars(select(Notification).order_by(Notification.id.desc())).first()
    assert (last.kind, db.get_one(User, last.user_id).role) == ("team_needed", Role.ADMIN)

    body = {"version": case.version, "team_id": other.id}
    assert login(Role.ADMIN).post(f"/api/cases/{case.id}/team", json=body).status_code == 200
    writer = login(Role.WRITER)
    written = writer.post(f"/api/cases/{case.id}/requests", json={"version": case.version}).json()
    second = writer.get(f"/api/requests/{written['request_id']}").json()
    assert (second["request_no"], second["team"]["name"]) == (2, "채팅팀")
    # 회신했던 팀에는 새 요청서가 보이지 않고, 자기가 회신한 것은 그대로 보인다
    receiver = login(Role.RECEIVER)
    assert receiver.get(f"/api/requests/{second['id']}").status_code == 404
    assert receiver.get(f"/api/requests/{first.id}").json()["status"] == "unable_reply"


def test_reassign_only_after_unable(make, act: Act) -> None:
    assert act(Role.WRITER, make("done_reply", due=DAY), "reassign").status_code == 409


@pytest.mark.parametrize(
    ("status", "role", "action", "text"),
    [
        ("approval_wait", Role.APPROVER, "reject", "이유를 써 주십시오."),
        ("delivered", Role.WRITER, "cancel", "이유를 써 주십시오."),
        ("in_progress", Role.RECEIVER, "complete", "한 일을 써 주십시오."),
        ("in_progress", Role.RECEIVER, "unable", "이유를 써 주십시오."),
    ],
)
def test_reason_is_required(
    make, act: Act, status: str, role: Role, action: str, text: str
) -> None:
    request = make(status, due=None if status == "approval_wait" else DAY)
    answer = act(role, request, action, " ")
    assert (answer.status_code, answer.json()["detail"]) == (422, text)


def test_complete_needs_start(make, act: Act) -> None:
    answer = act(Role.RECEIVER, make("delivered", due=DAY), "complete", "했습니다.")
    assert answer.status_code == 409


@pytest.mark.parametrize(
    ("action", "allowed"),
    [
        ("withdraw", Role.WRITER),
        ("revise", Role.WRITER),
        ("cancel", Role.WRITER),
        ("close", Role.WRITER),
        ("reassign", Role.WRITER),
        ("approve", Role.APPROVER),
        ("reject", Role.APPROVER),
        ("start", Role.RECEIVER),
        ("complete", Role.RECEIVER),
        ("unable", Role.RECEIVER),
    ],
)
def test_other_roles_are_blocked(make, act: Act, action: str, allowed: Role) -> None:
    request = make("delivered", due=DAY)
    for role in set(Role) - {allowed}:
        assert act(role, request, action, "이유").status_code == 403, role


def test_receiver_sees_only_own_delivered(make, login, db: Session) -> None:
    other = Team(code="chat", name="채팅팀")
    db.add(other)
    db.flush()
    mine = make("delivered", due=DAY)
    make("approval_wait", project="waiting")
    theirs = make("delivered", project="chat-core", due=DAY, team=other)

    client = login(Role.RECEIVER)
    # 조건으로 다른 상태를 골라도 넓어지지 않는다
    for url in ("/api/requests", "/api/requests?status=approval_wait,delivered"):
        body = client.get(url).json()
        assert ([row["id"] for row in body["items"]], body["total"]) == ([mine.id], 1)
    assert client.get(f"/api/requests/{theirs.id}").status_code == 404
    assert client.get(f"/api/cases/{mine.case_id}/events").status_code == 403


def test_sort_by_due(make, login, db: Session) -> None:
    db.scalars(select(AppState)).one().base_date = DAY + timedelta(days=5)
    closed = make("closed", project="a", due=DAY)
    late = make("in_progress", project="b", due=DAY + timedelta(days=4))
    today = make("delivered", project="c", due=DAY + timedelta(days=5))
    draft = make("drafting", project="d")
    db.add(
        CaseEvent(
            case_id=draft.case_id,
            request_id=draft.id,
            event_type="status",
            to_status="drafting",
            base_date=DAY + timedelta(days=3),
        )
    )
    db.commit()
    rows = login(Role.WRITER).get("/api/requests?sort=due").json()["items"]
    assert [row["id"] for row in rows] == [late.id, today.id, draft.id, closed.id]
    # 기한 당일은 지난 것이 아니고, 끝난 것은 기한이 지났다고 하지 않는다
    assert [row["is_overdue"] for row in rows] == [True, False, False, False]
    assert rows[2]["updated_date"] == "2026-11-23"


def test_approval_box_oldest_first(make, login, db: Session) -> None:
    newer, older = make("approval_wait", project="a"), make("approval_wait", project="b")
    for request, day in ((newer, DAY), (older, DAY - timedelta(days=2))):
        db.add(
            CaseEvent(
                case_id=request.case_id,
                request_id=request.id,
                event_type="status",
                to_status="approval_wait",
                base_date=day,
            )
        )
    make("drafting", project="c")
    db.commit()
    url = "/api/requests?status=approval_wait,author_check&sort=oldest"
    body = login(Role.APPROVER).get(url).json()
    assert [row["id"] for row in body["items"]] == [older.id, newer.id]
    assert body["items"][0]["waiting_since"] == "2026-11-18"

    page = login(Role.APPROVER).get(url + "&size=1&page=2").json()
    assert ([row["id"] for row in page["items"]], page["total"]) == ([newer.id], 2)


def test_unknown_status_is_rejected(login) -> None:
    assert login(Role.WRITER).get("/api/requests?status=nothing").status_code == 422


# 승인자가 문구 고치기와 작성자의 동의 (F-07-04, F-06-06)

NEW_TEXT = "밤에도 켜 두어야 하는 서버인지 확인해 주십시오."
Edit = Callable[..., Response]


@pytest.fixture
def edit(login, db: Session) -> Edit:
    def run(request: Request, text: str = NEW_TEXT, role: Role = Role.APPROVER) -> Response:
        version = db.get_one(Case, request.case_id).version
        # 숫자, 팀, 기한을 함께 보내도 쓰지 않는다
        body = {"version": version, "action_text": text, "due_days": 30, "team_id": 1}
        return login(role).post(f"/api/requests/{request.id}/approver-edit", json=body)

    return run


def test_edit_agree_approve(make, act, edit: Edit, login, db: Session) -> None:
    request = make("approval_wait")
    before = login(Role.APPROVER).get(f"/api/requests/{request.id}").json()
    assert before["allowed_actions"] == ["approve", "reject", "approver_edit"]

    edited = edit(request).json()
    assert (edited["status"], edited["allowed_actions"]) == ("author_check", [])
    assert edited["due_days"] == 7
    assert edited["numbers"] == before["numbers"]
    last = edited["versions"][-1]
    assert (last["version_no"], last["written_by"], last["user_name"]) == (2, "approver", "박승인")
    assert (last["cause_text"], last["action_text"]) == ("원인", NEW_TEXT)

    # 작성자가 동의하기 전에는 승인할 수 없다
    assert act(Role.APPROVER, request, "approve").status_code == 409

    seen = login(Role.WRITER).get(f"/api/requests/{request.id}").json()
    assert seen["allowed_actions"][:2] == ["agree", "revise"]
    assert act(Role.WRITER, request, "agree").json()["status"] == "approval_wait"
    assert act(Role.APPROVER, request, "approve").json()["status"] == "delivered"

    # 받는 팀은 승인된 마지막 글만 본다
    received = login(Role.RECEIVER).get(f"/api/requests/{request.id}").json()
    assert [version["action_text"] for version in received["versions"]] == [NEW_TEXT]
    kinds = db.scalars(select(Notification.kind).order_by(Notification.id)).all()
    assert kinds[:2] == ["edited", "approval_needed"]


def test_writer_can_rewrite(make, act, edit: Edit) -> None:
    request = make("approval_wait")
    edit(request)
    again = act(Role.WRITER, request, "revise").json()
    # 고친 글에서 이어 쓰고, 반려된 것은 아니므로 반려 이유가 없다
    assert (again["status"], again["reject_reason"]) == ("drafting", None)
    assert again["versions"][-1]["action_text"] == NEW_TEXT


def test_old_reject_reason_is_not_shown_again(make, act, edit: Edit) -> None:
    request = make("approval_wait")
    act(Role.APPROVER, request, "reject", "원인을 더 적어 주십시오.")
    assert act(Role.WRITER, request, "revise").json()["reject_reason"]
    act(Role.WRITER, request, "submit")
    edit(request)
    assert act(Role.WRITER, request, "revise").json()["reject_reason"] is None


@pytest.mark.parametrize(
    ("text", "detail"), [("  ", "꼭 써야 하는 칸입니다."), ("요청할 일 ", "고친 곳이 없습니다.")]
)
def test_edit_needs_new_text(make, edit: Edit, db: Session, text: str, detail: str) -> None:
    request = make("approval_wait")
    answer = edit(request, text)
    assert (answer.status_code, answer.json()["detail"]) == (422, detail)
    db.expire_all()
    assert db.get_one(Case, request.case_id).status == "approval_wait"
    assert len(db.scalars(select(RequestVersion)).all()) == 1


def test_only_the_right_role(make, act, edit: Edit) -> None:
    request = make("approval_wait")
    for role in set(Role) - {Role.APPROVER}:
        assert edit(request, role=role).status_code == 403, role
    edit(request)
    for role in set(Role) - {Role.WRITER}:
        assert act(role, request, "agree").status_code == 403, role
