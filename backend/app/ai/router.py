"""AI 조사와 기록 API (담당 세환). 만들 것: 초안, /llm-calls, /llm-usage"""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends

from app.ai import service
from app.ai.schemas import InvestigationOut
from app.auth.models import User
from app.cases.models import Case
from app.common.codes import Role
from app.common.db import DbSession
from app.common.errors import ApiError
from app.common.security import require_role

router = APIRouter(tags=["AI 조사와 기록"])

Writer = Annotated[User, Depends(require_role(Role.WRITER))]


@router.post("/cases/{case_id}/investigations", status_code=202)
def start_investigation(
    case_id: int, user: Writer, db: DbSession, tasks: BackgroundTasks
) -> InvestigationOut:
    """원인 조사를 시작한다. 바로 답하고 뒤에서 조사한다 (F-05-02)."""
    investigation_id = service.start_investigation(db, case_id, user)
    db.commit()
    started = service.read_investigation(db, case_id)
    tasks.add_task(service.run_investigation, investigation_id)
    return started


@router.get(
    "/cases/{case_id}/investigations/latest",
    dependencies=[Depends(require_role(Role.WRITER, Role.APPROVER, Role.ADMIN))],
)
def read_investigation(case_id: int, db: DbSession) -> InvestigationOut:
    """마지막 조사의 상태와 결과. 조사 중이면 화면이 3초마다 부른다."""
    if db.get(Case, case_id) is None:
        raise ApiError("not_found")
    return service.read_investigation(db, case_id)
