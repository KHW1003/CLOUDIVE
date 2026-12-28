"""알림 (담당 세환)."""

from datetime import date, datetime

from sqlalchemy.orm import Session

from app.common.codes import NoticeKind
from app.common.stub import not_ready


def notify(
    db: Session,
    *,
    kind: NoticeKind,
    base_date: date,
    case_id: int | None = None,
    count: int | None = None,
    visible_at: datetime | None = None,
) -> int:
    """받을 사람을 kind 로 찾아 알림을 넣고, 새로 넣은 수를 돌려준다."""
    not_ready("세환", "notify")
    return 0


def send_case_alerts(db: Session, run_id: int) -> None:
    """탐지가 끝난 뒤 경고와 주의를 알린다 (F-20-04)."""
    not_ready("세환", "send_case_alerts")
