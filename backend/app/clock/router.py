"""기준일 API (담당 해원). 남은 것: POST /base-date/next, POST /base-date/reset"""

from fastapi import APIRouter, Response
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.common.db import DbSession
from app.common.schemas import ApiModel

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
