from sqlalchemy import select
from sqlalchemy.orm import Session

from app.requests.models import Request


def find_current_request(db: Session, case_id: int) -> Request | None:
    """지금 요청서. 새 요청서로 바뀐 것은 ended_status 가 채워져 있다."""
    return db.scalar(
        select(Request)
        .where(Request.case_id == case_id, Request.ended_status.is_(None))
        .order_by(Request.request_no.desc())
        .limit(1)
    )
