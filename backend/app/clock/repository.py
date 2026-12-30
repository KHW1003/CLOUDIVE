from datetime import date

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.clock.models import AppState
from app.detection.models import DetectionResult, DetectionRun
from app.reports.models import MonthlySummary

# 기준일을 바꾸는 일끼리 겹치지 않게 하는 잠금 번호. 다른 잠금과 다르기만 하면 된다
DATE_LOCK = 1120

CASE_TABLES = (
    "cases",
    "case_team_shares",
    "tag_suggestions",
    "case_events",
    "investigations",
    "investigation_evidence",
    "briefing_items",
    "requests",
    "request_versions",
    "notifications",
)


def find_app_state(db: Session) -> AppState | None:
    return db.get(AppState, 1)


def try_lock(db: Session) -> bool:
    """이미 잠겨 있으면 기다리지 않고 False. 저장하거나 되돌리면 저절로 풀린다."""
    return db.scalar(select(func.pg_try_advisory_xact_lock(DATE_LOCK)))


def clear_progress(db: Session, start_date: date) -> None:
    """시작일 뒤에 생긴 것을 지운다 (DB 설계서 6.2). 미리 탐지한 결과는 남긴다."""
    # 번호는 1부터 다시 매기지 않는다. 남는 AI 호출 기록이 새 건을 가리키게 된다
    db.execute(text(f"TRUNCATE {', '.join(CASE_TABLES)}"))
    daily = select(DetectionRun.id).where(DetectionRun.kind == "daily")
    db.execute(delete(DetectionResult).where(DetectionResult.run_id.in_(daily)))
    db.execute(delete(DetectionRun).where(DetectionRun.kind == "daily"))
    db.execute(delete(MonthlySummary).where(MonthlySummary.month >= start_date.replace(day=1)))
