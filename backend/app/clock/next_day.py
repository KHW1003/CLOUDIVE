"""다음 날로 넘기기와 처음 상태로 되돌리기 (담당 해원).

다른 폴더가 service.py 의 get_base_date 를 쓰므로, 다른 폴더를 부르는 일은 여기에 따로 둔다.
"""

import logging
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.ai.service import investigate_warnings
from app.clock import repository
from app.clock.models import AppState
from app.clock.repository import find_app_state
from app.clock.schemas import NextDayOut
from app.common.codes import DataKind, NoticeKind
from app.common.errors import ApiError
from app.detection.models import DetectionRun
from app.detection.service import add_failed_run, detect, update_cases
from app.notices.repository import find_new_cautions, find_new_warnings
from app.notices.service import notify, send_case_alerts

logger = logging.getLogger(__name__)


def run_next_day(
    db: Session, seen_base_date: date | None = None, *, is_auto: bool = False
) -> NextDayOut:
    """다음 날로 넘기고 탐지한다. 순서는 API 설계서 5.2 (F-20-02).

    하나라도 실패하면 모두 되돌린다. 실패했다는 기록만 스스로 저장한다.
    """
    state = _lock_state(db)
    if seen_base_date not in (None, state.base_date):
        raise ApiError(
            "already_handled", "기준일이 이미 바뀌었습니다. 화면을 새로 고침해 주십시오."
        )
    if state.base_date >= state.last_date:
        raise ApiError("last_date")
    day = state.base_date + timedelta(days=1)
    try:
        run_id = detect(db, day)
        update_cases(db, run_id)
        send_case_alerts(db, run_id, is_auto=is_auto)
        # 2단계의 send_reminders 는 만든 다음 여기에서 부른다
        state.base_date = day
        db.flush()
        return NextDayOut(
            base_date=day,
            new_warnings=len(find_new_warnings(db, day)),
            new_cautions=len(find_new_cautions(db, day)),
            used_fallback=db.get_one(DetectionRun, run_id).used_fallback,
        )
    except Exception as error:
        db.rollback()
        # 오류의 문장에는 원본 값이 들어 있을 수 있어 종류만 남긴다
        reason = type(error).__name__
        logger.error("탐지 실패: %s", reason)
        add_failed_run(db, day, reason)
        notify(db, kind=NoticeKind.SYSTEM_FAILED, base_date=day)
        db.commit()
        raise ApiError("detection_failed") from None


def finish_next_day(base_date: date) -> None:
    """기준일을 저장한 뒤에 이어서 하는 일. 실패해도 기준일과 건은 그대로다."""
    # 2단계의 make_briefing, make_monthly_summary 는 만든 다음 여기에서 부른다
    try:
        investigate_warnings(base_date)
    except Exception as error:
        logger.error("자동 조사 실패: %s", type(error).__name__)


def reset_to_start(db: Session) -> None:
    """처음 상태로 되돌린다 (F-11-03). 지우는 것은 DB 설계서 6.2."""
    state = _lock_state(db)
    if state.data_kind != DataKind.SYNTHETIC:
        raise ApiError("forbidden", "가상 데이터에서만 되돌릴 수 있습니다.")
    repository.clear_progress(db, state.start_date)
    state.base_date = state.start_date


def _lock_state(db: Session) -> AppState:
    if not repository.try_lock(db):
        raise ApiError("busy")
    state = find_app_state(db)
    if state is None:
        raise ApiError("not_found", "아직 적재한 데이터가 없습니다.")
    # 잠그기 전에 읽어 둔 값이 있으면 그사이 바뀌었을 수 있다
    db.refresh(state)
    return state
