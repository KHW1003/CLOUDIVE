"""월간 보고서 API (담당 목산). 남은 것: /reports/{month}/summary (2단계)"""

from typing import Annotated

from fastapi import APIRouter, Path

from app.common.db import DbSession
from app.common.security import CurrentUser
from app.reports import service
from app.reports.schemas import ReportOut

router = APIRouter(tags=["월간 보고서"])


@router.get("/reports/{month}")
def read_report(
    user: CurrentUser,
    db: DbSession,
    month: Annotated[str, Path(pattern=r"^\d{4}-\d{2}$", examples=["2026-11"])],
) -> ReportOut:
    """그 달의 비용을 지난달과 함께. 이번 달이면 기준일까지다."""
    return service.read_report(db, user, month)
