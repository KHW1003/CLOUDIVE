from collections.abc import Collection, Sequence
from typing import Literal

from sqlalchemy import Row, Select, and_, case, func, select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import Case, CaseTeamShare
from app.common.codes import CaseStatus
from app.requests.models import CaseEvent, Request, RequestVersion

Sort = Literal["recent", "due", "oldest"]
WAITING_REPLY = (CaseStatus.DELIVERED, CaseStatus.IN_PROGRESS)


def find_current_request(db: Session, case_id: int) -> Request | None:
    """지금 요청서. 새 요청서로 바뀐 것은 ended_status 가 채워져 있다."""
    return db.scalar(
        select(Request)
        .where(Request.case_id == case_id, Request.ended_status.is_(None))
        .order_by(Request.request_no.desc())
        .limit(1)
    )


def next_request_no(db: Session, case_id: int) -> int:
    last = db.scalar(select(func.max(Request.request_no)).where(Request.case_id == case_id))
    return (last or 0) + 1


def find_versions(db: Session, request_id: int) -> Sequence[Row[tuple[RequestVersion, str | None]]]:
    """글과 쓴 사람의 이름. AI 초안은 이름이 없다. 마지막이 지금 글이다."""
    return db.execute(
        select(RequestVersion, User.name)
        .outerjoin(User, User.id == RequestVersion.user_id)
        .where(RequestVersion.request_id == request_id)
        .order_by(RequestVersion.version_no)
    ).all()


def find_last_version(db: Session, request_id: int) -> RequestVersion | None:
    return db.scalar(
        select(RequestVersion)
        .where(RequestVersion.request_id == request_id)
        .order_by(RequestVersion.version_no.desc())
        .limit(1)
    )


def find_shares(db: Session, case_id: int) -> Sequence[Row[tuple[CaseTeamShare, str | None]]]:
    """팀마다의 증가액과 팀 이름. 큰 것부터."""
    return db.execute(
        select(CaseTeamShare, Team.name)
        .outerjoin(Team, Team.id == CaseTeamShare.team_id)
        .where(CaseTeamShare.case_id == case_id)
        .order_by(CaseTeamShare.increase_amount.desc(), CaseTeamShare.id)
    ).all()


def find_last_event(db: Session, request_id: int, to_status: CaseStatus) -> CaseEvent | None:
    """이 요청서가 마지막으로 그 상태가 된 기록."""
    return db.scalar(
        select(CaseEvent)
        .where(CaseEvent.request_id == request_id, CaseEvent.to_status == to_status)
        .order_by(CaseEvent.id.desc())
        .limit(1)
    )


def find_events(db: Session, case_id: int) -> Sequence[Row[tuple[CaseEvent, User | None]]]:
    """한 건의 이력을 오래된 것부터. 서비스가 한 일은 사람이 없다."""
    return db.execute(
        select(CaseEvent, User)
        .outerjoin(User, User.id == CaseEvent.actor_id)
        .where(CaseEvent.case_id == case_id)
        .order_by(CaseEvent.id)
    ).all()


def find_page(
    db: Session,
    *,
    statuses: Collection[CaseStatus],
    receiver_team_id: int | None,
    only_received: bool,
    sort: Sort,
    offset: int,
    limit: int,
) -> tuple[Sequence[Row], int]:
    """지금 요청서의 목록과 전체 수. 새 요청서로 바뀐 옛것은 넣지 않는다."""
    changed = (
        select(func.max(CaseEvent.base_date))
        .where(CaseEvent.request_id == Request.id)
        .correlate(Request)
        .scalar_subquery()
    )
    since = (
        select(func.max(CaseEvent.base_date))
        .where(CaseEvent.request_id == Request.id, CaseEvent.to_status == Case.status)
        .correlate(Request, Case)
        .scalar_subquery()
    )
    updated = func.coalesce(changed, Request.base_date).label("updated_date")
    waiting_since = since.label("waiting_since")
    query: Select = (
        select(Request, Case, Team, User, updated, waiting_since)
        .join(Case, Case.id == Request.case_id)
        .join(Team, Team.id == Request.team_id)
        .join(User, User.id == Request.author_id)
        .where(Request.ended_status.is_(None))
    )
    if statuses:
        query = query.where(Case.status.in_(statuses))
    if only_received:
        query = query.where(
            and_(Request.team_id == receiver_team_id, Request.delivered_date.is_not(None))
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0

    # 회신을 기다리는 것만 기한으로 줄 세우고, 나머지는 비워서 그 아래로 보낸다
    due = case((Case.status.in_(WAITING_REPLY), Request.due_date))
    order = {
        "recent": (updated.desc(),),
        "due": (due.asc().nulls_last(), updated.desc()),
        "oldest": (waiting_since.asc().nulls_last(),),
    }[sort]
    tie = Request.id.asc() if sort == "oldest" else Request.id.desc()
    return db.execute(query.order_by(*order, tie).offset(offset).limit(limit)).all(), total
