"""요청서와 상태 (담당 채은)."""

from collections.abc import Collection
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import Case
from app.clock.service import get_base_date
from app.common.codes import CaseKind, CaseStatus, EventType, NoticeKind, Role
from app.common.errors import ApiError, FieldProblem
from app.common.schemas import NamedRef, Page, PageParams
from app.detection.models import DetectionResult
from app.notices.service import notify
from app.requests import repository
from app.requests.models import CaseEvent, Request, RequestVersion
from app.requests.numbers import find_unknown
from app.requests.rules import MOVES, allowed_actions
from app.requests.schemas import (
    EditIn,
    EventOut,
    EventsOut,
    NumbersOut,
    RequestOut,
    RequestRowOut,
    RequestVersionOut,
    SaveIn,
    ShareOut,
    WriteOut,
)
from app.settings.service import get_settings

WINDOW_DAYS = 7


def change_status(
    db: Session,
    *,
    case_id: int,
    action: str,
    actor: User | None,
    version: int,
    reason: str | None = None,
) -> Case:
    """상태를 바꾸는 유일한 곳. 규칙은 rules.py 의 표 하나에 있다.

    commit 은 하지 않는다. dismiss 는 부르기 전에 case.dismiss_reason 을 채워 둔다.
    """
    move = MOVES[action]
    # 다른 사람이 동시에 처리하지 못하게 이 건을 잠그고 최신 값을 읽는다
    case = db.scalar(
        select(Case)
        .where(Case.id == case_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if case is None:
        raise ApiError("not_found")
    if actor is None or actor.role != move.role:
        raise ApiError("forbidden")

    request = repository.find_current_request(db, case_id)
    if move.role == Role.RECEIVER and not _is_delivered_to(request, actor):
        raise ApiError("not_found")
    if case.version != version or case.status not in move.moves:
        raise ApiError("already_handled")
    if action == "approve" and request and request.author_id == actor.id:
        raise ApiError("own_request")
    if action == "cancel" and request and request.author_id != actor.id:
        raise ApiError("forbidden", "직접 쓴 요청서만 취소할 수 있습니다.")
    if move.needs_reason and not (reason and reason.strip()):
        text = "한 일을 써 주십시오." if action == "complete" else "이유를 써 주십시오."
        raise ApiError("invalid_input", text, [FieldProblem(field="reason", message=text)])

    before, after, notice = case.status, move.moves[case.status], move.notice
    if action == "write_request" and case.team_id is None:
        after, notice = CaseStatus.TEAM_WAIT, NoticeKind.TEAM_NEEDED

    base_date = get_base_date(db)
    case.status = after
    case.version += 1
    if after in (CaseStatus.CLOSED, CaseStatus.DISMISSED):
        case.closed_date = base_date
        case.closed_amount = case.increase_amount
    if before != after:
        db.add(
            CaseEvent(
                case_id=case_id,
                request_id=request.id if request else None,
                event_type=EventType.TEAM_SET if action == "set_team" else EventType.STATUS,
                from_status=before,
                to_status=after,
                actor_id=actor.id,
                base_date=base_date,
                reason=reason,
            )
        )
    db.flush()
    if notice:
        notify(db, kind=notice, base_date=base_date, case_id=case_id)
    return case


def _is_delivered_to(request: Request | None, user: User) -> bool:
    """승인되어 이 사람의 팀에 전달된 요청서인지. 아니면 있는지도 알려 주지 않는다."""
    return (
        request is not None
        and request.team_id == user.team_id
        and request.delivered_date is not None
    )


def add_event(
    db: Session,
    *,
    case_id: int,
    event_type: EventType,
    base_date: date,
    actor: User | None = None,
    reason: str | None = None,
) -> None:
    """상태가 바뀌지 않는 일(찾음, 등급이 오름)을 이력에 남긴다. commit 은 하지 않는다."""
    db.add(
        CaseEvent(
            case_id=case_id,
            event_type=event_type,
            base_date=base_date,
            actor_id=actor.id if actor else None,
            reason=reason,
        )
    )


def write_request(db: Session, case_id: int, user: User, version: int) -> WriteOut:
    """요청서를 새로 만든다 (F-05-04, F-06-10). 숫자는 지금 기준일의 값으로 고정한다."""
    old = repository.find_current_request(db, case_id)
    old_status = db.scalar(select(Case.status).where(Case.id == case_id))
    case = change_status(db, case_id=case_id, action="write_request", actor=user, version=version)
    if case.team_id is None:
        return WriteOut(request_id=None, status=CaseStatus.TEAM_WAIT)
    if old is not None:
        old.ended_status = old_status

    result = db.get_one(DetectionResult, case.result_id)
    shares = [
        {"team": name, "increase_amount": str(share.increase_amount)}
        for share, name in repository.find_shares(db, case_id)
        if share.team_id != case.team_id
    ]
    request = Request(
        case_id=case_id,
        request_no=repository.next_request_no(db, case_id),
        title=_title_of(case),
        author_id=user.id,
        team_id=case.team_id,
        base_date=get_base_date(db),
        recent_cost=result.recent_cost,
        baseline_cost=result.baseline_cost,
        increase_amount=case.increase_amount,
        increase_rate=result.increase_rate,
        other_shares=shares or None,
        due_days=get_settings(db).due_days,
    )
    db.add(request)
    db.flush()
    return WriteOut(request_id=request.id, status=CaseStatus(case.status))


def find_visible_request(db: Session, request_id: int, user: User) -> Request:
    """받는 팀에게는 자기 팀에 전달된 것만 보인다. 나머지는 없는 것으로 답한다 (RQ-FLOW-03)."""
    request = db.get(Request, request_id)
    if request is None or (user.role == Role.RECEIVER and not _is_delivered_to(request, user)):
        raise ApiError("not_found")
    return request


def find_open_request(db: Session, request_id: int, user: User) -> Request:
    """고치거나 처리할 요청서. 새 요청서로 바뀐 옛것은 손댈 수 없다."""
    request = find_visible_request(db, request_id, user)
    if request.ended_status is not None:
        raise ApiError("already_handled")
    return request


def save_request(db: Session, request: Request, user: User, body: SaveIn) -> None:
    """고친 글을 새 버전으로 남긴다 (F-06-02). 이전 글은 그대로 있다."""
    change_status(db, case_id=request.case_id, action="save", actor=user, version=body.version)
    last = repository.find_last_version(db, request.id)
    request.due_days = body.due_days
    db.add(
        RequestVersion(
            request_id=request.id,
            version_no=last.version_no + 1 if last else 1,
            written_by="writer",
            user_id=user.id,
            cause_text=body.cause_text,
            actual_reason=body.actual_reason,
            action_text=body.action_text,
        )
    )
    db.flush()


def edit_request(db: Session, request: Request, user: User, body: EditIn) -> None:
    """승인자가 고친 문장을 새 버전으로 남기고 작성자에게 확인을 부탁한다 (F-07-04)."""
    last = repository.find_last_version(db, request.id)
    text = body.action_text.strip()
    if not text or last is None or text == last.action_text.strip():
        problem = "고친 곳이 없습니다." if text else "꼭 써야 하는 칸입니다."
        raise ApiError(
            "invalid_input", problem, [FieldProblem(field="action_text", message=problem)]
        )
    change_status(
        db, case_id=request.case_id, action="approver_edit", actor=user, version=body.version
    )
    db.add(
        RequestVersion(
            request_id=request.id,
            version_no=last.version_no + 1,
            written_by="approver",
            user_id=user.id,
            cause_text=last.cause_text,
            actual_reason=last.actual_reason,
            action_text=text,
        )
    )
    db.flush()


def submit_request(db: Session, request: Request, user: User, version: int) -> None:
    """승인을 요청한다 (F-06-04). 꼭 써야 하는 칸이 비어 있으면 그 칸을 알려 준다."""
    last = repository.find_last_version(db, request.id)
    blanks = [
        FieldProblem(field=field, message="꼭 써야 하는 칸입니다.")
        for field in ("cause_text", "action_text")
        if last is None or not getattr(last, field).strip()
    ]
    if blanks:
        raise ApiError("invalid_input", "꼭 써야 하는 칸입니다.", blanks)
    change_status(db, case_id=request.case_id, action="submit", actor=user, version=version)


def act_on_request(
    db: Session, request: Request, user: User, action: str, version: int, reason: str | None = None
) -> None:
    """버튼 하나로 끝나는 일. 상태는 change_status 가 바꾸고, 여기서는 요청서의 칸만 채운다."""
    case = change_status(
        db, case_id=request.case_id, action=action, actor=user, version=version, reason=reason
    )
    if action == "approve":
        # 승인하면 바로 전달한다. 기한은 전달한 기준일부터 센다 (RQ-FLOW-05, 10)
        request.approver_id = user.id
        request.delivered_date = get_base_date(db)
        request.due_date = request.delivered_date + timedelta(days=request.due_days)
    elif action in ("complete", "unable"):
        request.reply_note = reason
        request.replied_by = user.id
    elif action == "reassign":
        # 이 요청서는 회신을 받은 채로 끝난다. 새 부서에는 새 요청서를 쓴다
        request.ended_status = CaseStatus.UNABLE_REPLY
        case.team_id = case.team_source = None
    db.flush()


def list_requests(
    db: Session,
    user: User,
    paging: PageParams,
    statuses: Collection[CaseStatus],
    sort: repository.Sort,
) -> Page[RequestRowOut]:
    """받는 팀은 조건과 상관없이 자기 팀에 전달된 것만 나온다."""
    base_date = get_base_date(db)
    rows, total = repository.find_page(
        db,
        statuses=statuses,
        receiver_team_id=user.team_id,
        only_received=user.role == Role.RECEIVER,
        sort=sort,
        offset=paging.offset,
        limit=paging.size,
    )
    items = [
        RequestRowOut(
            id=request.id,
            case_id=case.id,
            status=CaseStatus(case.status),
            title=request.title,
            project_id=case.project_id,
            service=case.service,
            team=NamedRef.model_validate(team),
            author=NamedRef.model_validate(author),
            increase_amount=request.increase_amount,
            delivered_date=request.delivered_date,
            due_date=request.due_date,
            is_overdue=_is_overdue(request, case.status, base_date),
            waiting_since=waiting_since,
            updated_date=updated_date,
        )
        for request, case, team, author, updated_date, waiting_since in rows
    ]
    return Page(items=items, total=total, page=paging.page, size=paging.size)


def list_events(db: Session, case_id: int) -> EventsOut:
    """누가 언제 무엇을 했는지 시간 순서로 (F-05-06)."""
    if db.get(Case, case_id) is None:
        raise ApiError("not_found")
    items = [
        EventOut(
            id=event.id,
            event_type=event.event_type,
            from_status=event.from_status,
            to_status=event.to_status,
            actor=NamedRef.model_validate(actor) if actor else None,
            base_date=event.base_date,
            created_at=event.created_at,
            reason=event.reason,
        )
        for event, actor in repository.find_events(db, case_id)
    ]
    return EventsOut(items=items, total=len(items))


def _is_overdue(request: Request, status: str, base_date: date) -> bool:
    """기한 당일은 아직 지난 것이 아니다."""
    return (
        status in repository.WAITING_REPLY
        and request.due_date is not None
        and request.due_date < base_date
    )


def read_request(db: Session, request: Request, user: User) -> RequestOut:
    case = db.get_one(Case, request.case_id)
    status = CaseStatus(request.ended_status or case.status)
    author = db.get_one(User, request.author_id)
    approver = db.get_one(User, request.approver_id) if request.approver_id else None
    versions = [
        RequestVersionOut(
            version_no=row.version_no,
            written_by=row.written_by,
            user_name=name,
            cause_text=row.cause_text,
            actual_reason=row.actual_reason,
            action_text=row.action_text,
            created_at=row.created_at,
        )
        for row, name in repository.find_versions(db, request.id)
    ]
    if user.role == Role.RECEIVER:
        versions = versions[-1:]

    waiting = rejected = canceled = None
    if status in (CaseStatus.APPROVAL_WAIT, CaseStatus.AUTHOR_CHECK):
        waiting = repository.find_last_event(db, request.id, status)
    # 고쳐 쓰는 동안에도 반려된 이유를 보여 준다 (F-06-07)
    if status == CaseStatus.DRAFTING:
        started = repository.find_last_event(db, request.id, status)
        is_rejected = started is not None and started.from_status == CaseStatus.REJECTED
    else:
        is_rejected = status == CaseStatus.REJECTED
    if is_rejected:
        rejected = repository.find_last_event(db, request.id, CaseStatus.REJECTED)
    # 받는 팀은 이력을 볼 수 없어서 취소한 이유를 여기에 담는다
    if status == CaseStatus.CANCELED:
        canceled = repository.find_last_event(db, request.id, status)

    return RequestOut(
        id=request.id,
        case_id=case.id,
        request_no=request.request_no,
        version=case.version,
        status=status,
        grade=case.grade,
        title=request.title,
        project_id=case.project_id,
        service=case.service,
        author=NamedRef.model_validate(author),
        approver=NamedRef.model_validate(approver) if approver else None,
        team=NamedRef.model_validate(db.get_one(Team, request.team_id)),
        base_date=request.base_date,
        period_from=request.base_date - timedelta(days=WINDOW_DAYS - 1),
        period_to=request.base_date,
        numbers=NumbersOut.model_validate(request),
        other_shares=[ShareOut.model_validate(share) for share in request.other_shares]
        if request.other_shares
        else None,
        due_days=request.due_days,
        delivered_date=request.delivered_date,
        due_date=request.due_date,
        is_overdue=_is_overdue(request, status, get_base_date(db)),
        waiting_since=waiting.base_date if waiting else None,
        reject_reason=rejected.reason if rejected else None,
        cancel_reason=canceled.reason if canceled else None,
        reply_note=request.reply_note,
        versions=versions,
        number_warnings=_number_warnings(request, versions),
        allowed_actions=_actions_for(request, status, user),
    )


def _title_of(case: Case) -> str:
    what = "비용 증가" if case.kind == CaseKind.INCREASE else "안 쓰는 곳"
    return f"{case.project_id} {case.service} {what} 확인 요청"


def _actions_for(request: Request, status: CaseStatus, user: User) -> list[str]:
    if request.ended_status is not None:
        return []
    actions = allowed_actions(status, user.role)
    is_author = request.author_id == user.id
    # 취소는 쓴 사람만, 승인은 쓴 사람이 아닌 사람만 한다
    return [
        action
        for action in actions
        if not (action == "cancel" and not is_author) and not (action == "approve" and is_author)
    ]


def _number_warnings(request: Request, versions: list[RequestVersionOut]) -> list[str]:
    if not versions or versions[-1].written_by == "ai":
        return []
    last = versions[-1]
    start = request.base_date - timedelta(days=WINDOW_DAYS - 1)
    known = [
        request.recent_cost,
        request.baseline_cost,
        request.increase_amount,
        request.increase_rate * 100 if request.increase_rate is not None else None,
        request.due_days,
        WINDOW_DAYS,
        *(part for day in (start, request.base_date) for part in (day.year, day.month, day.day)),
        *(Decimal(share["increase_amount"]) for share in request.other_shares or []),
    ]
    return find_unknown((last.cause_text, last.actual_reason, last.action_text), known)
