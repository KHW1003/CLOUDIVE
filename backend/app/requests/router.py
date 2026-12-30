"""요청서 API (담당 채은)"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.auth.models import User
from app.common.codes import CaseStatus, Role
from app.common.db import DbSession
from app.common.errors import ApiError, FieldProblem
from app.common.schemas import Page, Paging
from app.common.security import CurrentUser, require_role
from app.requests import service
from app.requests.repository import Sort
from app.requests.schemas import (
    ActionIn,
    EditIn,
    EventsOut,
    RequestOut,
    RequestRowOut,
    SaveIn,
    VersionIn,
    WriteOut,
)

router = APIRouter(tags=["요청서"])

Writer = Annotated[User, Depends(require_role(Role.WRITER))]
Approver = Annotated[User, Depends(require_role(Role.APPROVER))]
Receiver = Annotated[User, Depends(require_role(Role.RECEIVER))]
NotReceiver = Annotated[User, Depends(require_role(Role.WRITER, Role.APPROVER, Role.ADMIN))]


def pick_statuses(status: Annotated[str | None, Query()] = None) -> list[CaseStatus]:
    """쉼표로 여러 상태를 받는다. 예: status=approval_wait,author_check"""
    try:
        return [CaseStatus(code) for code in status.split(",")] if status else []
    except ValueError:
        raise ApiError(
            "invalid_input", fields=[FieldProblem(field="status", message="없는 상태입니다.")]
        ) from None


@router.get("/cases/{case_id}/events")
def read_events(case_id: int, user: NotReceiver, db: DbSession) -> EventsOut:
    return service.list_events(db, case_id)


@router.post("/cases/{case_id}/requests")
def write_request(case_id: int, body: VersionIn, user: Writer, db: DbSession) -> WriteOut:
    written = service.write_request(db, case_id, user, body.version)
    db.commit()
    return written


@router.get("/requests")
def read_requests(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    statuses: Annotated[list[CaseStatus], Depends(pick_statuses)],
    sort: Sort = "recent",
) -> Page[RequestRowOut]:
    return service.list_requests(db, user, paging, statuses, sort)


@router.get("/requests/{request_id}")
def read_request(request_id: int, user: CurrentUser, db: DbSession) -> RequestOut:
    return service.read_request(db, service.find_visible_request(db, request_id, user), user)


@router.post("/requests/{request_id}/versions")
def save_request(request_id: int, body: SaveIn, user: Writer, db: DbSession) -> RequestOut:
    request = service.find_open_request(db, request_id, user)
    service.save_request(db, request, user, body)
    db.commit()
    return service.read_request(db, request, user)


@router.post("/requests/{request_id}/submit")
def submit_request(request_id: int, body: VersionIn, user: Writer, db: DbSession) -> RequestOut:
    request = service.find_open_request(db, request_id, user)
    service.submit_request(db, request, user, body.version)
    db.commit()
    return service.read_request(db, request, user)


def act(db: DbSession, request_id: int, user: User, action: str, body: ActionIn) -> RequestOut:
    request = service.find_open_request(db, request_id, user)
    service.act_on_request(db, request, user, action, body.version, body.reason)
    db.commit()
    return service.read_request(db, request, user)


@router.post("/requests/{request_id}/withdraw")
def withdraw_request(request_id: int, body: ActionIn, user: Writer, db: DbSession) -> RequestOut:
    """승인을 기다리는 요청서를 거둬들인다 (F-06-05)"""
    return act(db, request_id, user, "withdraw", body)


@router.post("/requests/{request_id}/revise")
def revise_request(request_id: int, body: ActionIn, user: Writer, db: DbSession) -> RequestOut:
    """반려된 요청서를 고쳐 쓴다 (F-06-07)"""
    return act(db, request_id, user, "revise", body)


@router.post("/requests/{request_id}/agree")
def agree_request(request_id: int, body: ActionIn, user: Writer, db: DbSession) -> RequestOut:
    """승인자가 고친 글에 동의해 다시 승인을 기다린다 (F-06-06)"""
    return act(db, request_id, user, "agree", body)


@router.post("/requests/{request_id}/cancel")
def cancel_request(request_id: int, body: ActionIn, user: Writer, db: DbSession) -> RequestOut:
    """전달한 요청서를 이유를 적어 취소한다. 쓴 사람만 (F-06-08)"""
    return act(db, request_id, user, "cancel", body)


@router.post("/requests/{request_id}/close")
def close_request(request_id: int, body: ActionIn, user: Writer, db: DbSession) -> RequestOut:
    """회신을 확인하고 닫는다 (F-06-09)"""
    return act(db, request_id, user, "close", body)


@router.post("/requests/{request_id}/reassign")
def reassign_request(request_id: int, body: ActionIn, user: Writer, db: DbSession) -> RequestOut:
    """처리 불가로 회신한 부서 대신 다른 부서를 지정하도록 관리자에게 보낸다 (F-06-13)"""
    return act(db, request_id, user, "reassign", body)


@router.post("/requests/{request_id}/approve")
def approve_request(request_id: int, body: ActionIn, user: Approver, db: DbSession) -> RequestOut:
    """승인하고 바로 받는 팀에 전달한다 (F-07-02)"""
    return act(db, request_id, user, "approve", body)


@router.post("/requests/{request_id}/reject")
def reject_request(request_id: int, body: ActionIn, user: Approver, db: DbSession) -> RequestOut:
    """이유를 적어 돌려보낸다 (F-07-03)"""
    return act(db, request_id, user, "reject", body)


@router.post("/requests/{request_id}/approver-edit")
def edit_request(request_id: int, body: EditIn, user: Approver, db: DbSession) -> RequestOut:
    """문장을 고쳐 작성자에게 확인을 부탁한다 (F-07-04)"""
    request = service.find_open_request(db, request_id, user)
    service.edit_request(db, request, user, body)
    db.commit()
    return service.read_request(db, request, user)


@router.post("/requests/{request_id}/start")
def start_request(request_id: int, body: ActionIn, user: Receiver, db: DbSession) -> RequestOut:
    """처리를 시작한다 (F-08-02)"""
    return act(db, request_id, user, "start", body)


@router.post("/requests/{request_id}/complete")
def complete_request(request_id: int, body: ActionIn, user: Receiver, db: DbSession) -> RequestOut:
    """한 일을 적어 완료로 회신한다 (F-08-03)"""
    return act(db, request_id, user, "complete", body)


@router.post("/requests/{request_id}/unable")
def unable_request(request_id: int, body: ActionIn, user: Receiver, db: DbSession) -> RequestOut:
    """이유를 적어 처리 불가로 회신한다 (F-08-04)"""
    return act(db, request_id, user, "unable", body)
