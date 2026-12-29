"""태그 API (담당 목산, 태그 추천은 해원). 남은 것: /cases/{id}/tag-suggestions, /cases/{id}/team"""

from fastapi import APIRouter, Depends

from app.common.codes import Role
from app.common.db import DbSession
from app.common.security import require_role
from app.tags import service
from app.tags.schemas import ComplianceOut

router = APIRouter(tags=["태그"])


@router.get("/tags/compliance", dependencies=[Depends(require_role(Role.WRITER, Role.ADMIN))])
def read_compliance(db: DbSession) -> ComplianceOut:
    """기준일까지 최근 28일의 태그 준수율과, 태그 없는 비용이 큰 프로젝트."""
    return service.read_compliance(db)
