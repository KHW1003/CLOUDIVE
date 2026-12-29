"""비용 API (담당 목산)."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from app.common.db import DbSession
from app.common.security import CurrentUser
from app.costs import service
from app.costs.schemas import CompareOut, DailyOut

router = APIRouter(tags=["비용"])

# 아주 옛날 날짜에서 7일 전을 계산하다 멈추지 않게 한다
Day = Annotated[date | None, Query(ge=date(2000, 1, 1))]


@router.get("/costs/daily")
def read_daily(
    user: CurrentUser, db: DbSession, day: Annotated[Day, Query(alias="date")] = None
) -> DailyOut:
    """하루 비용을 전날, 7일 전과 함께. 비우면 기준일이다."""
    return service.read_daily(db, user, day)


@router.get("/costs/compare")
def read_compare(
    user: CurrentUser,
    db: DbSession,
    a_from: Day = None,
    a_to: Day = None,
    b_from: Day = None,
    b_to: Day = None,
) -> CompareOut:
    """두 기간의 비용과 차이. 비우면 이번 달과 지난달의 같은 날까지다."""
    return service.read_compare(db, user, a_from, a_to, b_from, b_to)
