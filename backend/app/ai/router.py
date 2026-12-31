"""AI 조사와 기록 API (담당 세환)"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query

from app.ai import calls, drafts, service
from app.ai.schemas import InvestigationOut, LlmCallDetailOut, LlmCallOut, LlmUsageOut
from app.auth.models import User
from app.cases.models import Case
from app.common.codes import LlmPurpose, Role
from app.common.db import DbSession
from app.common.errors import ApiError
from app.common.schemas import Page, Paging
from app.common.security import require_role
from app.requests.schemas import RequestOut, VersionIn
from app.requests.service import read_request

router = APIRouter(tags=["AI 조사와 기록"])

Writer = Annotated[User, Depends(require_role(Role.WRITER))]
ONLY_ADMIN = [Depends(require_role(Role.ADMIN))]
# 아주 옛날이나 먼 날짜에서 하루를 더하다 멈추지 않게 한다
Day = Annotated[date | None, Query(alias="date", ge=date(2000, 1, 1), le=date(2100, 1, 1))]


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


@router.post("/requests/{request_id}/draft")
def write_draft(request_id: int, body: VersionIn, user: Writer, db: DbSession) -> RequestOut:
    """AI 초안을 받아 첫 글로 남긴다. 끝날 때까지 최대 1분 기다린다 (F-06-01)."""
    question = drafts.prepare(db, request_id, user, body.version)
    # LLM 을 기다리는 동안 DB 연결을 잡고 있지 않는다
    db.commit()
    answer = drafts.ask(question)
    request = drafts.save(db, request_id, user, body.version, answer)
    db.commit()
    return read_request(db, request, user)


@router.get("/llm-calls", dependencies=ONLY_ADMIN)
def read_calls(
    db: DbSession,
    paging: Paging,
    day: Day = None,
    purpose: LlmPurpose | None = None,
    ok: bool | None = None,
) -> Page[LlmCallOut]:
    """AI 호출 기록. 날짜는 기준일이 아니라 실제로 부른 날(한국 시각)이다 (F-12-01)."""
    return calls.read_calls(db, paging, day, purpose, ok)


@router.get("/llm-calls/{call_id}", dependencies=ONLY_ADMIN)
def read_call(call_id: int, db: DbSession) -> LlmCallDetailOut:
    """보낸 글과 받은 글 (F-12-01)."""
    return calls.read_call(db, call_id)


@router.get("/llm-usage", dependencies=ONLY_ADMIN)
def read_usage(db: DbSession) -> LlmUsageOut:
    """오늘까지 14일의 날짜별 호출 수, 토큰, 비용 (F-12-02)."""
    return calls.read_usage(db)
