"""요청서와 상태 (담당 채은)."""

from datetime import date

from sqlalchemy.orm import Session

from app.auth.models import User
from app.cases.models import Case
from app.common.codes import EventType
from app.common.errors import ApiError
from app.common.stub import not_ready
from app.requests.models import CaseEvent


def change_status(
    db: Session,
    *,
    case_id: int,
    action: str,
    actor: User | None,
    version: int,
    reason: str | None = None,
) -> Case:
    """상태를 바꾸는 유일한 곳. 이동과 권한 규칙은 API 설계서 2.4의 표 하나로 넣는다.

    commit 은 하지 않는다. 지금은 건을 바꾸지 않고 그대로 돌려준다.
    """
    not_ready("채은", "change_status")
    case = db.get(Case, case_id)
    if case is None:
        raise ApiError("not_found")
    return case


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
