"""탐지 (담당 해원)."""

from datetime import date

from sqlalchemy.orm import Session

from app.common.stub import not_ready


def detect(db: Session, base_date: date) -> int:
    """그날의 모든 조합을 계산해 저장하고 detection_runs 의 번호를 돌려준다 (F-20-02)."""
    not_ready("해원", "detect")
    return 0


def update_cases(db: Session, run_id: int) -> None:
    """탐지 결과로 건을 만들거나 숫자를 새로 고친다 (F-20-03)."""
    not_ready("해원", "update_cases")


def backfill(db: Session) -> None:
    """시작일 이전 35일을 미리 탐지한다. 건과 알림은 만들지 않는다."""
    not_ready("해원", "backfill")
