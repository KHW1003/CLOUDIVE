"""요청서와 상태 (담당 채은)."""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import User
from app.cases.models import Case
from app.clock.service import get_base_date
from app.common.codes import CaseStatus, EventType, NoticeKind, Role
from app.common.errors import ApiError, FieldProblem
from app.notices.service import notify
from app.requests import repository
from app.requests.models import CaseEvent, Request
from app.requests.rules import MOVES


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
        raise ApiError(
            "invalid_input", fields=[FieldProblem(field="reason", message="꼭 입력해야 합니다.")]
        )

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
