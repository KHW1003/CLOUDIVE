from datetime import date

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import Case
from app.common.codes import Grade, NoticeKind, Role
from app.notices.models import Notification
from app.requests.models import Request


def find_user_ids(db: Session, role: Role, team_id: int | None) -> list[int]:
    """그 역할의 모든 계정. 받는 팀은 team_id 의 계정만."""
    query = select(User.id).where(User.role == role)
    if role == Role.RECEIVER:
        query = query.where(User.team_id == team_id)
    return list(db.scalars(query.order_by(User.id)))


def find_request(db: Session, case_id: int) -> tuple[Request, str, str]:
    """지금 요청서와 작성자 이름, 받는 팀 이름."""
    return db.execute(
        select(Request, User.name, Team.name)
        .join(User, User.id == Request.author_id)
        .join(Team, Team.id == Request.team_id)
        .where(Request.case_id == case_id, Request.ended_status.is_(None))
        .order_by(Request.request_no.desc())
        .limit(1)
    ).one()


def was_reminded(db: Session, case_id: int, before: date) -> bool:
    return (
        db.scalar(
            select(Notification.id)
            .where(
                Notification.kind == NoticeKind.REMINDER,
                Notification.case_id == case_id,
                Notification.base_date < before,
            )
            .limit(1)
        )
        is not None
    )


def find_new_warnings(db: Session, base_date: date) -> list[int]:
    """이날 경고가 된 건. 주의에서 올라간 것도 들어간다. 증가액이 큰 것부터."""
    return list(
        db.scalars(
            select(Case.id)
            .where(Case.grade == Grade.WARNING, Case.warned_date == base_date)
            .order_by(Case.increase_amount.desc(), Case.id)
        )
    )


def find_new_cautions(db: Session, base_date: date) -> list[int]:
    """이날 처음 찾은 주의. 안 쓰는 곳도 들어간다."""
    return list(
        db.scalars(
            select(Case.id)
            .where(Case.grade == Grade.CAUTION, Case.found_date == base_date)
            .order_by(Case.increase_amount.desc(), Case.id)
        )
    )


def add_notices(db: Session, rows: list[dict[str, object]]) -> int:
    """이미 있는 알림은 건너뛰고, 새로 넣은 수를 돌려준다."""
    if not rows:
        return 0
    return len(
        db.scalars(
            insert(Notification)
            .on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"])
            .returning(Notification.id),
            rows,
        ).all()
    )
