"""기준일 API (담당 해원)."""

from fastapi import APIRouter, BackgroundTasks, Depends, Response
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.clock import next_day
from app.clock.schemas import NextDayIn, NextDayOut
from app.common.codes import Role
from app.common.db import DbSession
from app.common.schemas import ApiModel
from app.common.security import require_role

public_router = APIRouter(tags=["상태 확인"])
router = APIRouter(tags=["기준일"])


class HealthOut(ApiModel):
    server: str = "ok"
    database: str


@public_router.get("/health")
def check_health(response: Response, db: DbSession) -> HealthOut:
    """배포한 서버와 DB 가 살아 있는지 본다."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        response.status_code = 503
        return HealthOut(database="error")
    return HealthOut(database="ok")


@router.post("/base-date/next", dependencies=[Depends(require_role(Role.ADMIN))])
def move_next_day(body: NextDayIn, db: DbSession, tasks: BackgroundTasks) -> NextDayOut:
    """다음 날로 넘기고 탐지한다. 실패한 탐지의 "다시 실행"도 이것을 부른다 (F-11-02, F-11-04)."""
    result = next_day.run_next_day(db, body.base_date)
    db.commit()
    tasks.add_task(next_day.finish_next_day, result.base_date)
    return result


@router.post("/base-date/reset", status_code=204, dependencies=[Depends(require_role(Role.ADMIN))])
def reset_to_start(db: DbSession) -> None:
    """건, 요청서, 알림과 시작일부터의 탐지 결과, 월간 요약을 지운다 (F-11-03)."""
    next_day.reset_to_start(db)
    db.commit()
