from collections.abc import Sequence

from sqlalchemy import Row, func, select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import CaseTeamShare
from app.common.codes import CaseStatus
from app.requests.models import CaseEvent, Request, RequestVersion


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
