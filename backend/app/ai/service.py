"""AI 호출과 조사 (담당 세환)."""

import logging
import time
from collections.abc import Collection
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.ai import client, repository
from app.ai.evidence import Evidence, read_evidence
from app.ai.models import Investigation, InvestigationEvidence, LlmCall
from app.ai.prompts import InvestigationAnswer, build_investigation
from app.ai.rules import find_unknown_numbers
from app.ai.schemas import EvidenceOut, InvestigationOut
from app.auth.models import User
from app.cases.models import Case
from app.cases.repository import find_last_investigation, lock_case
from app.clock.repository import find_app_state
from app.clock.service import get_base_date
from app.common.codes import DataKind, LlmPurpose, Role
from app.common.config import get_config
from app.common.db import get_engine
from app.common.errors import ApiError
from app.common.stub import not_ready
from app.notices.repository import find_new_warnings
from app.requests.rules import BEFORE_DELIVERY

logger = logging.getLogger(__name__)

TIME_LIMIT = 60
MAX_TRIES = 2
# 프롬프트를 고치면 여기 번호도 올린다. 호출 기록에 남는다 (RQ-AI-04)
PROMPT_VERSIONS = {
    LlmPurpose.INVESTIGATE: "1",
    LlmPurpose.REQUEST_DRAFT: "1",
    LlmPurpose.BRIEFING: "1",
    LlmPurpose.MONTHLY: "1",
}
# 하루에 저절로 조사하는 건의 수와, 함께 돌리는 수 (RQ-AI-13)
AUTO_LIMIT = 10
WORKERS = 5
# 조사하다 서버가 꺼지면 "조사 중"으로 남는다. 이만큼 지나면 실패로 본다 (API 설계서 5.2)
STUCK_AFTER = timedelta(minutes=2)
ASK_EVENTS = "비용이 늘기 시작한 날에 새 배포나 행사가 있었는지 확인해 주십시오."
ONLY_GIVEN_NUMBERS = "\n\n앞의 답에 주어지지 않은 숫자가 있었습니다. 위에 있는 숫자만 쓰십시오."


class LlmFailed(ApiError):
    """실패했거나 1분을 넘겼다. 문구는 쓰임마다 기능 명세서를 따른다."""

    def __init__(self, detail: str | None = None) -> None:
        super().__init__("llm_failed", detail)


class LlmDisabled(ApiError):
    def __init__(self) -> None:
        super().__init__("llm_disabled")


@dataclass(frozen=True)
class LlmResult[Output: BaseModel]:
    call_id: int
    output: Output


def is_available(db: Session) -> bool:
    """제공 데이터는 합계라도 보내지 않는다. 강사님의 답(분석서 D-1)이 오면 고친다."""
    state = find_app_state(db)
    return client.is_ready() and state is not None and state.data_kind == DataKind.SYNTHETIC


def call_llm[Output: BaseModel](
    *,
    purpose: LlmPurpose,
    prompt: str,
    allowed_numbers: Collection[Decimal],
    output_model: type[Output],
    case_id: int | None = None,
    user_id: int | None = None,
) -> LlmResult[Output]:
    """LLM 을 부르는 유일한 곳. 부를 때마다 기록을 따로 저장한다.

    prompt 에는 집계한 값만 넣는다. 원본 줄과 두 민감 ID 는 넣지 않는다.
    allowed_numbers 에는 prompt 에 적은 모양 그대로 넣는다. 60.1% 라고 적었으면 60.1 이다.
    output_model 에는 가짜 LLM 이 답으로 쓸 예시(examples)를 적어 둔다.
    """
    if not client.is_ready():
        raise LlmDisabled
    with Session(get_engine()) as db:
        if not is_available(db):
            raise LlmDisabled
        has_id = repository.has_sensitive_id(db, prompt)

    call = {
        "purpose": purpose,
        "case_id": case_id,
        "called_by": user_id,
        "model_name": get_config().llm_model,
        "prompt_version": PROMPT_VERSIONS[purpose],
    }
    if has_id:
        # 민감 ID 가 든 글은 기록에도 남기지 않는다
        logger.error("LLM 에 보낼 글에 민감 ID 가 있어 보내지 않음: %s", purpose)
        _save(**call, input="(민감 ID가 있어 보내지 않았습니다)", status="failed", duration_ms=0)
        raise LlmFailed

    deadline = time.monotonic() + TIME_LIMIT
    for _ in range(MAX_TRIES):
        output, result = _try_once(prompt, allowed_numbers, output_model, deadline)
        call_id = _save(**call, input=prompt, **result)
        if output is not None:
            return LlmResult(call_id=call_id, output=output)
        if time.monotonic() >= deadline:
            break
        if result["status"] == "wrong_number":
            prompt += ONLY_GIVEN_NUMBERS
    raise LlmFailed


def _save(**values: object) -> int:
    """앞의 일이 취소돼도 남도록 따로 저장한다."""
    with Session(get_engine()) as db:
        call = LlmCall(**values)
        db.add(call)
        db.commit()
        return call.id


def _try_once[Output: BaseModel](
    prompt: str,
    allowed_numbers: Collection[Decimal],
    output_model: type[Output],
    deadline: float,
) -> tuple[Output | None, dict[str, object]]:
    """한 번 부르고 (쓸 수 있는 답, 기록할 값)을 돌려준다. 쓸 수 없으면 답이 None 이다."""
    started = time.monotonic()
    output, reply, error = None, None, None
    try:
        reply = client.send(prompt, output_model, deadline - started)
        output = output_model.model_validate_json(reply.text)
        status = "success"
    except TimeoutError:
        status = "timeout"
    except ValidationError:
        status, error = "failed", "답이 정해진 모양이 아닙니다"
    except Exception as problem:
        # 다른 오류의 문장에는 열쇠나 보낸 글이 들어 있을 수 있어 종류만 남긴다
        is_safe = isinstance(problem, client.LlmError)
        status, error = "failed", str(problem) if is_safe else type(problem).__name__
    finished = time.monotonic()
    if finished > deadline:
        output, status = None, "timeout"
    elif output is not None:
        unknown = find_unknown_numbers(output.model_dump(mode="json"), prompt, allowed_numbers)
        if unknown:
            output, status = None, "wrong_number"
            error = f"계산한 값에 없는 숫자: {', '.join(unknown)}"
    return output, {
        "status": status,
        "error_message": error,
        "output": reply and reply.text,
        "input_tokens": reply and reply.input_tokens,
        "output_tokens": reply and reply.output_tokens,
        "cost": reply and reply.cost,
        "duration_ms": round((finished - started) * 1000),
    }


def read_investigation(db: Session, case_id: int) -> InvestigationOut:
    """마지막 조사의 상태와 결과 (F-05-02, F-05-03)."""
    row = find_last_investigation(db, case_id)
    if row is None:
        return InvestigationOut(status="none" if is_available(db) else "disabled")
    return InvestigationOut(
        status="failed" if _is_stuck(row) else row.status,
        cause_code=row.cause_code,
        summary=row.summary,
        evidence=[
            EvidenceOut(
                order_no=one.order_no,
                value=one.value,
                sentence=one.sentence,
                query_name=one.query_name,
                table=one.query_result,
            )
            for one in repository.find_evidence(db, row.id)
        ],
        other_causes=row.other_causes or [],
        check_points=row.check_points or [],
        base_date=row.base_date,
        finished_at=row.finished_at,
    )


def can_investigate(db: Session, case: Case, user: User) -> bool:
    """작성자는 전달되기 전까지 언제든 조사할 수 있다 (기능 명세서 7장)."""
    return (
        user.role == Role.WRITER
        and case.status in BEFORE_DELIVERY
        and is_available(db)
        and not _is_running(db, case.id)
    )


def start_investigation(db: Session, case_id: int, user: User) -> int:
    """조사를 "조사 중"으로 남기고 번호를 돌려준다. commit 한 뒤 run_investigation 을 부른다."""
    # 버튼을 두 번 눌러도 하나만 시작하게 건을 잠근다
    case = lock_case(db, case_id)
    if case is None:
        raise ApiError("not_found")
    if case.status not in BEFORE_DELIVERY:
        raise ApiError("already_handled", "요청서를 전달한 뒤에는 조사할 수 없습니다.")
    if not is_available(db):
        raise LlmDisabled
    if _is_running(db, case_id):
        raise ApiError("busy")
    return _add_investigation(db, case_id, get_base_date(db), user.id)


def run_investigation(investigation_id: int) -> None:
    """화면에 답한 뒤에 도는 일. LLM 을 기다리는 동안 DB 연결을 잡고 있지 않는다."""
    try:
        with Session(get_engine()) as db:
            row = db.get(Investigation, investigation_id)
            # 그새 처음 상태로 되돌렸으면 할 일이 없다
            if row is None:
                return
            # 차례를 기다린 시간은 빼고 센다
            row.started_at = datetime.now(UTC)
            db.commit()
            case_id, user_id = row.case_id, row.requested_by
            case = db.get_one(Case, case_id)
            found = read_evidence(db, case, row.base_date)
            prompt, numbers = build_investigation(case, found)
        result = call_llm(
            purpose=LlmPurpose.INVESTIGATE,
            prompt=prompt,
            allowed_numbers=numbers,
            output_model=InvestigationAnswer,
            case_id=case_id,
            user_id=user_id,
        )
        with Session(get_engine()) as db:
            _save_answer(db, investigation_id, result, found)
            db.commit()
    except Exception as error:
        # 오류의 문장에는 비용이 들어 있을 수 있어 종류만 남긴다
        logger.error("원인 조사 실패: %s", type(error).__name__)
        with Session(get_engine()) as db:
            if row := db.get(Investigation, investigation_id):
                row.status = "failed"
                row.finished_at = datetime.now(UTC)
                db.commit()


def _save_answer(
    db: Session,
    investigation_id: int,
    result: LlmResult[InvestigationAnswer],
    found: list[Evidence],
) -> None:
    row = db.get(Investigation, investigation_id)
    if row is None:
        return
    answer, by_name = result.output, {one.query_name: one for one in found}
    # 같은 조회를 두 번 대거나, 기록이 없어 하지 못한 조회를 대면 근거로 치지 않는다
    sentences = {
        one.query_name: one.sentence for one in answer.evidence if one.query_name in by_name
    }
    # 근거 없는 원인은 저장하지 않고 판단을 보류한다 (RQ-AI-01, RQ-AI-14)
    is_held = answer.cause_code is None or not sentences
    others = {one.cause_code: one.reason for one in answer.other_causes}
    others.pop(answer.cause_code, None)

    row.status = "held" if is_held else "done"
    row.cause_code = None if is_held else answer.cause_code
    # 근거가 없어 보류하면 원인을 말한 글도 버린다
    row.summary = answer.summary if answer.cause_code is None or not is_held else None
    row.check_points = answer.check_points
    row.other_causes = [{"cause_code": code, "reason": reason} for code, reason in others.items()]
    row.llm_call_id = result.call_id
    row.finished_at = datetime.now(UTC)
    if is_held:
        return
    db.add_all(
        InvestigationEvidence(
            investigation_id=row.id,
            order_no=order_no,
            value=by_name[name].value,
            sentence=sentence,
            query_name=name,
            query_params=by_name[name].params,
            query_result=by_name[name].table,
        )
        for order_no, (name, sentence) in enumerate(sentences.items(), start=1)
    )


def investigate_warnings(base_date: date) -> None:
    """새 경고를 자동으로 조사한다 (F-20-06). 한 건이 실패해도 나머지는 계속한다."""
    with Session(get_engine()) as db:
        if not is_available(db):
            return
        # 영향이 큰 것부터. 이날 이미 조사한 건은 다시 하지 않는다
        case_ids = find_new_warnings(db, base_date)[:AUTO_LIMIT]
        waiting = []
        for case_id in case_ids:
            lock_case(db, case_id)
            last = find_last_investigation(db, case_id)
            if last is None or last.base_date != base_date:
                waiting.append(_add_investigation(db, case_id, base_date, None))
        db.commit()
    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(run_investigation, waiting))


def _add_investigation(db: Session, case_id: int, base_date: date, user_id: int | None) -> int:
    row = Investigation(
        case_id=case_id, status="running", base_date=base_date, requested_by=user_id
    )
    db.add(row)
    db.flush()
    return row.id


def _is_running(db: Session, case_id: int) -> bool:
    last = find_last_investigation(db, case_id)
    return last is not None and last.status == "running" and not _is_stuck(last)


def _is_stuck(row: Investigation) -> bool:
    return row.status == "running" and row.started_at < datetime.now(UTC) - STUCK_AFTER


def make_briefing(base_date: date) -> None:
    """오늘의 브리핑 3건 (F-20-07, 2단계)."""
    not_ready("세환", "make_briefing")
