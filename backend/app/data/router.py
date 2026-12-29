"""데이터 관리 API (담당 목산)."""

from fastapi import APIRouter, Depends

from app.common.codes import Role
from app.common.db import DbSession
from app.common.security import require_role
from app.data import service
from app.data.schemas import StatusOut

router = APIRouter(tags=["데이터 관리"])


@router.get("/data/status", dependencies=[Depends(require_role(Role.ADMIN))])
def read_status(db: DbSession) -> StatusOut:
    """적재 결과와 품질 점검, 두 파일의 합계, 마지막 탐지 (F-11-01)."""
    return service.read_status(db)
