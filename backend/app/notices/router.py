"""홈과 알림 API (담당 세환, 비용 도시는 해원). 남은 것: /home, /city"""

from datetime import UTC, datetime

from fastapi import APIRouter

from app.common.db import DbSession
from app.common.schemas import Page, Paging
from app.common.security import CurrentUser
from app.notices import repository, service
from app.notices.schemas import NoticeOut, UnreadOut

router = APIRouter(tags=["홈과 알림"])


@router.get("/notifications")
def read_notices(user: CurrentUser, db: DbSession, paging: Paging) -> Page[NoticeOut]:
    """내 알림. 읽지 않은 것 먼저, 그 안에서 최신순."""
    return service.read_notices(db, user, paging)


@router.get("/notifications/unread-count")
def read_unread_count(user: CurrentUser, db: DbSession) -> UnreadOut:
    """읽지 않은 수. 화면이 1분마다 부른다 (F-03-03)"""
    return UnreadOut(count=repository.count_unread(db, user.id, datetime.now(UTC)))


@router.post("/notifications/read-all", status_code=204)
def read_all_notices(user: CurrentUser, db: DbSession) -> None:
    repository.mark_all_read(db, user.id, datetime.now(UTC))
    db.commit()


@router.post("/notifications/{notice_id}/read", status_code=204)
def read_notice(notice_id: int, user: CurrentUser, db: DbSession) -> None:
    """읽음으로 바꾼다. 여러 번 불러도 된다."""
    service.read_notice(db, notice_id, user)
    db.commit()
