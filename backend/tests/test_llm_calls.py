"""AI 호출 기록 보기 (F-12-01, F-12-02). 값은 모두 지어낸 것이다."""

from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest

from app.ai.models import LlmCall
from app.common.codes import Role

SEOUL = ZoneInfo("Asia/Seoul")
NOON = datetime.now(SEOUL).replace(hour=12, minute=0, second=0, microsecond=0)
TODAY = NOON.date()


@pytest.fixture
def add(client, db):
    """쓰는 법: add(ago=1, status="failed"). ago 는 며칠 전 낮 12시인지."""

    def make(*, ago: int = 0, at: datetime | None = None, **values) -> int:
        base = {
            "purpose": "investigate",
            "model_name": "fake",
            "prompt_version": "1",
            "input": "보낸 글",
            "output": "받은 글",
            "status": "success",
            "input_tokens": 40,
            "output_tokens": 10,
            "cost": Decimal("0.001234"),
            "duration_ms": 2300,
            "created_at": at or NOON - timedelta(days=ago),
        }
        call = LlmCall(**base | values)
        db.add(call)
        db.commit()
        return call.id

    return make


@pytest.mark.parametrize("role", list(Role))
def test_only_admin(add, login, role) -> None:
    call_id = add()
    user = login(role)
    expected = 200 if role == Role.ADMIN else 403
    for path in ("llm-calls", f"llm-calls/{call_id}", "llm-usage"):
        assert user.get(f"/api/{path}").status_code == expected


def test_list_and_detail(add, login) -> None:
    call_id = add()
    admin = login(Role.ADMIN)
    row = admin.get("/api/llm-calls").json()["items"][0]
    assert datetime.fromisoformat(row.pop("called_at")) == NOON
    assert row == {
        "id": call_id,
        "purpose": "investigate",
        "model": "fake",
        "prompt_version": "1",
        "seconds": 2.3,
        "ok": True,
        "tokens": 50,
        "cost": 0.001234,
    }
    detail = admin.get(f"/api/llm-calls/{call_id}").json()
    assert (detail["input"], detail["output"], detail["status"]) == (
        "보낸 글",
        "받은 글",
        "success",
    )
    assert admin.get("/api/llm-calls/999999").status_code == 404


def test_filters_and_pages(add, login) -> None:
    first = add()
    draft = add(purpose="request_draft")
    failed = [add(status=status, output=None) for status in ("failed", "timeout", "wrong_number")]
    old = add(ago=1)
    admin = login(Role.ADMIN)

    def ids(**query) -> list[int]:
        return [row["id"] for row in admin.get("/api/llm-calls", params=query).json()["items"]]

    assert ids() == [old, *reversed(failed), draft, first]
    assert ids(date=str(TODAY - timedelta(days=1))) == [old]
    assert ids(purpose="request_draft") == [draft]
    assert ids(ok=False) == list(reversed(failed))
    assert ids(ok=True, date=str(TODAY)) == [draft, first]
    page = admin.get("/api/llm-calls", params={"page": 2, "size": 4}).json()
    assert (len(page["items"]), page["total"]) == (2, 6)


@pytest.mark.parametrize("query", [{"purpose": "x"}, {"date": "9999-12-31"}, {"date": "어제"}])
def test_wrong_filters(login, query) -> None:
    assert login(Role.ADMIN).get("/api/llm-calls", params=query).status_code == 422


def test_day_is_in_seoul(add, login) -> None:
    """한국의 자정에서 날짜가 바뀐다. UTC 로는 전날 오후 3시다."""
    midnight = NOON.replace(hour=0)
    before = add(at=midnight - timedelta(seconds=1))
    after = add(at=midnight)
    admin = login(Role.ADMIN)
    found = admin.get("/api/llm-calls", params={"date": str(TODAY)}).json()["items"]
    assert [row["id"] for row in found] == [after]
    days = admin.get("/api/llm-usage").json()["items"]
    assert [day["calls"] for day in days[-2:]] == [1, 1]
    assert before != after


def test_usage_adds_up(add, login) -> None:
    add()
    add(status="failed", cost=None, input_tokens=None, output_tokens=None)
    add(ago=13)
    add(ago=14)
    admin = login(Role.ADMIN)
    days = admin.get("/api/llm-usage").json()["items"]
    assert (len(days), days[0]["date"]) == (14, str(TODAY - timedelta(days=13)))
    assert days[0]["calls"] == 1
    assert days[-1] == {
        "date": str(TODAY),
        "calls": 2,
        "failed": 1,
        "tokens": 50,
        "cost": 0.001234,
    }
    assert days[5] == {"date": days[5]["date"], "calls": 0, "failed": 0, "tokens": 0, "cost": 0}


def test_unknown_tokens_stay_empty(add, login) -> None:
    add(input_tokens=None, output_tokens=None, cost=None)
    add(input_tokens=None, output_tokens=0)
    rows = login(Role.ADMIN).get("/api/llm-calls").json()["items"]
    assert [row["tokens"] for row in rows] == [0, None]
    assert rows[1]["cost"] is None
