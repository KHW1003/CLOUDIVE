"""건 API (담당 세환, 일부 해원과 목산). 남은 것: API 설계서 3.3의 나머지"""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.cases import service
from app.cases.schemas import CaseFilter, CasesOut
from app.common.codes import Role
from app.common.db import DbSession
from app.common.schemas import Paging
from app.common.security import require_role

router = APIRouter(tags=["건"])


@router.get("/cases", dependencies=[Depends(require_role(Role.WRITER, Role.APPROVER, Role.ADMIN))])
def read_cases(db: DbSession, where: Annotated[CaseFilter, Depends()], paging: Paging) -> CasesOut:
    """건 목록. 경고 먼저, 같은 등급이면 증가액이 큰 것부터."""
    return service.read_cases(db, where, paging)
