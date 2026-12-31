"""요청서 초안 쓰기 (F-06-01, RQ-AI-02). 원인과 요청할 일만 쓰고 나머지 칸은 코드가 채운다."""

from dataclasses import dataclass, replace
from decimal import Decimal

from sqlalchemy.orm import Session

from app.ai.evidence import NO_TAG, OTHERS_PRICE, Evidence, read_evidence
from app.ai.prompts import DraftAnswer, build_draft
from app.ai.service import LlmDisabled, LlmFailed, LlmResult, call_llm, is_available
from app.auth.models import Team, User
from app.cases.models import Case
from app.cases.repository import find_last_investigation
from app.common.codes import CaseStatus, LlmPurpose
from app.common.errors import ApiError
from app.requests.models import Request, RequestVersion
from app.requests.repository import find_last_version
from app.requests.service import change_status, find_open_request

# 다른 프로젝트나 팀의 비용이 들지 않은 조회
OWN_QUERIES = ("trend", "sku_change", "resource_count")


@dataclass(frozen=True)
class Question:
    case_id: int
    user_id: int
    prompt: str
    numbers: list[Decimal]


def prepare(db: Session, request_id: int, user: User, version: int) -> Question:
    """보낼 글을 만든다. 처음 열어 아직 글이 없는 요청서에만 쓴다."""
    request = find_open_request(db, request_id, user)
    case = db.get_one(Case, request.case_id)
    is_blank = find_last_version(db, request_id) is None
    if case.version != version or case.status != CaseStatus.DRAFTING or not is_blank:
        raise ApiError("already_handled")
    if not is_available(db):
        raise LlmDisabled

    team = db.get_one(Team, request.team_id).name
    found = _own_evidence(read_evidence(db, case, request.base_date), team)
    last = find_last_investigation(db, case.id)
    prompt, numbers = build_draft(request, case, team, found, last)
    return Question(case.id, user.id, prompt, numbers)


def ask(question: Question) -> LlmResult[DraftAnswer]:
    try:
        return call_llm(
            purpose=LlmPurpose.REQUEST_DRAFT,
            prompt=question.prompt,
            allowed_numbers=question.numbers,
            output_model=DraftAnswer,
            case_id=question.case_id,
            user_id=question.user_id,
        )
    except LlmFailed:
        raise LlmFailed("초안을 쓰지 못했습니다. 직접 써 주십시오.") from None


def save(
    db: Session, request_id: int, user: User, version: int, answer: LlmResult[DraftAnswer]
) -> Request:
    """초안을 첫 글로 남긴다. 기다리는 동안 사람이 먼저 저장했으면 초안을 버린다."""
    request = find_open_request(db, request_id, user)
    change_status(db, case_id=request.case_id, action="save", actor=user, version=version)
    db.add(
        RequestVersion(
            request_id=request_id,
            version_no=1,
            written_by="ai",
            cause_text=answer.output.cause_text,
            action_text=answer.output.action_text,
            llm_call_id=answer.call_id,
        )
    )
    return request


def _own_evidence(found: list[Evidence], team: str) -> list[Evidence]:
    """받는 팀이 봐도 되는 조회 결과만 남긴다 (RQ-AUTH-02).

    여러 팀이 함께 쓰는 곳이면 sku 나 날짜별 비용에도 다른 팀의 것이 섞여 있어 모두 뺀다.
    """
    teams = {row[0] for one in found if one.query_name == "tag_status" for row in one.table["rows"]}
    if teams - {team, NO_TAG}:
        return []
    own = []
    for one in found:
        if one.query_name not in OWN_QUERIES:
            continue
        kept = [n for n, column in enumerate(one.table["columns"]) if column != OTHERS_PRICE]
        table = {
            "columns": [one.table["columns"][n] for n in kept],
            "rows": [[row[n] for n in kept] for row in one.table["rows"]],
        }
        own.append(replace(one, table=table))
    return own
