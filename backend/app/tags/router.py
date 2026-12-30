"""태그 API (담당 목산, 태그 추천은 해원). 남은 것: /cases/{id}/tag-suggestions"""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth.models import User
from app.common.codes import Role
from app.common.db import DbSession
from app.common.security import require_role
from app.tags import service
from app.tags.schemas import ComplianceOut, TeamIn, TeamSetOut

router = APIRouter(tags=["태그"])


@router.get("/tags/compliance", dependencies=[Depends(require_role(Role.WRITER, Role.ADMIN))])
def read_compliance(db: DbSession) -> ComplianceOut:
    """기준일까지 최근 28일의 태그 준수율과, 태그 없는 비용이 큰 프로젝트."""
    return service.read_compliance(db)


@router.post("/cases/{case_id}/team")
def set_team(
    case_id: int,
    body: TeamIn,
    user: Annotated[User, Depends(require_role(Role.ADMIN))],
    db: DbSession,
) -> TeamSetOut:
    """담당 팀을 모르는 건의 팀을 정한다. 이 건에만 쓰고 원래 태그는 바꾸지 않는다."""
    result = service.set_team(db, case_id, user, body)
    db.commit()
    return result
