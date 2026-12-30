"""건과 홈 API (담당 세환, 일부 해원과 목산). 남은 것: API 설계서 3.3의 나머지"""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth.models import User
from app.cases import home, service
from app.cases.schemas import CaseFilter, CaseOut, CasesOut, HomeOut
from app.common.codes import Role
from app.common.db import DbSession
from app.common.schemas import Paging
from app.common.security import CurrentUser, require_role

router = APIRouter(tags=["건"])

Writer = Annotated[User, Depends(require_role(Role.WRITER))]
NotReceiver = Annotated[User, Depends(require_role(Role.WRITER, Role.APPROVER, Role.ADMIN))]


@router.get("/home")
def read_home(user: CurrentUser, db: DbSession) -> HomeOut:
    """역할에 맞는 할 일과 먼저 볼 비용. 받는 팀에게는 우리 팀의 최근 7일 비용."""
    return home.read_home(db, user)


@router.get("/cases", dependencies=[Depends(require_role(Role.WRITER, Role.APPROVER, Role.ADMIN))])
def read_cases(db: DbSession, where: Annotated[CaseFilter, Depends()], paging: Paging) -> CasesOut:
    """건 목록. 경고 먼저, 같은 등급이면 증가액이 큰 것부터."""
    return service.read_cases(db, where, paging)


@router.get("/cases/{case_id}")
def read_case(case_id: int, user: NotReceiver, db: DbSession) -> CaseOut:
    """건 상세. 읽기만 하고 상태는 바꾸지 않는다."""
    return service.read_case(db, case_id, user)


@router.post("/cases/{case_id}/open")
def open_case(case_id: int, user: Writer, db: DbSession) -> CaseOut:
    """작성자가 처음 연 것을 남긴다. 여러 번 불러도 된다 (F-05-01)"""
    service.open_case(db, case_id, user)
    db.commit()
    return service.read_case(db, case_id, user)
