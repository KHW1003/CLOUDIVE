"""기준일 (담당 해원)."""

from datetime import date

from sqlalchemy.orm import Session

from app.clock.repository import find_app_state
from app.common.errors import ApiError
from app.common.stub import not_ready


def get_base_date(db: Session) -> date:
    """지금 기준일. 비용을 읽는 조회는 이 날짜보다 뒤를 보면 안 된다 (F-00-07)."""
    state = find_app_state(db)
    if state is None:
        raise ApiError("not_found", "아직 적재한 데이터가 없습니다.")
    return state.base_date


def send_reminders(db: Session, base_date: date) -> None:
    """경고 재알림과 처리 기한 알림 (F-20-05, 2단계)."""
    not_ready("해원", "send_reminders")


def run_next_day(db: Session, seen_base_date: date | None = None) -> None:
    """다음 날로 넘기고 탐지한다. 순서는 API 설계서 5.2 (F-20-02)."""
    not_ready("해원", "run_next_day")
