"""AI 호출 기록 보기 (S-12). 읽기만 한다. 기록은 service.py 의 call_llm 이 남긴다.

여기의 날짜는 기준일이 아니라 실제로 부른 날(한국 시각)이다.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.ai import repository
from app.ai.models import LlmCall
from app.ai.schemas import LlmCallDetailOut, LlmCallOut, LlmUsageDay, LlmUsageOut
from app.common.codes import LlmPurpose
from app.common.errors import ApiError
from app.common.schemas import Page, PageParams

ZONE = "Asia/Seoul"
USAGE_DAYS = 14


def read_calls(
    db: Session, paging: PageParams, day: date | None, purpose: LlmPurpose | None, ok: bool | None
) -> Page[LlmCallOut]:
    rows, total = repository.find_calls(
        db,
        since=_start_of(day) if day else None,
        until=_start_of(day + timedelta(days=1)) if day else None,
        purpose=purpose,
        ok=ok,
        offset=paging.offset,
        limit=paging.size,
    )
    items = [LlmCallOut(**_summary(row)) for row in rows]
    return Page(items=items, total=total, page=paging.page, size=paging.size)


def read_call(db: Session, call_id: int) -> LlmCallDetailOut:
    row = db.get(LlmCall, call_id)
    if row is None:
        raise ApiError("not_found")
    return LlmCallDetailOut(
        **_summary(row),
        status=row.status,
        input=row.input,
        output=row.output,
        error_message=row.error_message,
    )


def read_usage(db: Session) -> LlmUsageOut:
    today = datetime.now(ZoneInfo(ZONE)).date()
    days = [today - timedelta(days=back) for back in reversed(range(USAGE_DAYS))]
    found = repository.sum_calls(db, _start_of(days[0]), ZONE)
    return LlmUsageOut(
        items=[
            LlmUsageDay(date=day, **_totals(found[day]))
            if day in found
            else LlmUsageDay(date=day, calls=0, failed=0, tokens=0, cost=0)
            for day in days
        ]
    )


def _start_of(day: date) -> datetime:
    return datetime.combine(day, time(), ZoneInfo(ZONE))


def _totals(row) -> dict:
    return {name: getattr(row, name) for name in ("calls", "failed", "tokens", "cost")}


def _summary(row: LlmCall) -> dict:
    used = [count for count in (row.input_tokens, row.output_tokens) if count is not None]
    return {
        "id": row.id,
        "called_at": row.created_at,
        "purpose": row.purpose,
        "model": row.model_name,
        "prompt_version": row.prompt_version,
        "seconds": row.duration_ms / 1000,
        "ok": row.status == "success",
        "tokens": sum(used) if used else None,
        "cost": row.cost,
    }
