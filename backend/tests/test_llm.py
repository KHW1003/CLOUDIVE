"""AI 호출 (RQ-AI-03, 04, NR-SEC-04). 진짜 LLM 은 부르지 않는다. 값은 모두 지어낸 것이다."""

import json
from collections.abc import Callable
from datetime import date
from decimal import Decimal

import pytest
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Connection, delete, select
from sqlalchemy.orm import Session

from app.ai import client, service
from app.ai.client import LlmError, Reply
from app.ai.models import LlmCall
from app.ai.rules import find_unknown_numbers
from app.ai.service import LlmDisabled, LlmFailed, LlmResult, call_llm
from app.cli import seed_dev
from app.clock.models import AppState
from app.common.codes import LlmPurpose
from app.common.config import get_config
from app.common.db import get_engine
from app.costs.models import BillingRaw, CostDaily
from app.data.models import LoadRun

PROMPT = "stage-live 의 리소스가 12개에서 19개로 늘었습니다. sku 는 vm-standard-4 입니다."
GOOD = json.dumps({"text": "vm-standard-4 리소스가 12개에서 19개로 늘었습니다."})
WRONG = json.dumps({"text": "리소스가 25개로 늘었습니다."})


class Answer(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{"text": "예시 답입니다."}]})

    text: str


@pytest.fixture
def llm(db: Session, connection: Connection, monkeypatch: pytest.MonkeyPatch) -> Session:
    """가상 데이터가 있고 가짜 LLM 을 켠 상태. 기록도 테스트가 끝나면 되돌린다."""
    seed_dev(db)
    db.flush()
    monkeypatch.setattr(service, "get_engine", lambda: connection)
    monkeypatch.setattr(get_config(), "llm_enabled", True)
    monkeypatch.setattr(get_config(), "llm_model", client.FAKE)
    return db


@pytest.fixture
def reply(monkeypatch: pytest.MonkeyPatch) -> Callable[..., list[str]]:
    """차례로 돌려줄 답을 정한다. 오류를 넣으면 그 오류를 낸다. 보낸 글을 모아 돌려준다."""

    def use(*answers: str | Exception) -> list[str]:
        sent: list[str] = []
        left = list(answers)

        def send(prompt: str, output_model: type[BaseModel], timeout: float) -> Reply:
            sent.append(prompt)
            answer = left.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return Reply(answer, input_tokens=40, output_tokens=10, cost=Decimal("0.001"))

        monkeypatch.setattr(client, "send", send)
        return sent

    return use


def call(prompt: str = PROMPT, **values) -> LlmResult[Answer]:
    return call_llm(
        purpose=LlmPurpose.INVESTIGATE,
        prompt=prompt,
        allowed_numbers=[Decimal(12), Decimal(19)],
        output_model=Answer,
        **values,
    )


def calls(db: Session) -> list[LlmCall]:
    return list(db.scalars(select(LlmCall).order_by(LlmCall.id)))


def test_success_is_recorded(llm, reply) -> None:
    reply(GOOD)
    result = call(case_id=7)
    row = calls(llm)[0]
    assert (result.call_id, result.output.text) == (row.id, json.loads(GOOD)["text"])
    assert (row.purpose, row.status, row.case_id) == ("investigate", "success", 7)
    assert (row.model_name, row.prompt_version) == ("fake", "1")
    assert (row.input, row.output, row.error_message) == (PROMPT, GOOD, None)
    assert (row.input_tokens, row.output_tokens, row.cost) == (40, 10, Decimal("0.001"))


def test_fake_answers_with_the_example(llm) -> None:
    assert call().output.text == "예시 답입니다."
    assert calls(llm)[0].input_tokens is None


@pytest.mark.parametrize(
    ("answers", "statuses", "is_ok"),
    [
        ((WRONG, GOOD), ["wrong_number", "success"], True),
        ((WRONG, WRONG, GOOD), ["wrong_number", "wrong_number"], False),
        ((LlmError("잠시 바쁩니다"), GOOD), ["failed", "success"], True),
        ((LlmError("바쁨"), LlmError("바쁨"), GOOD), ["failed", "failed"], False),
        (("모양이 다른 답", GOOD), ["failed", "success"], True),
        ((LlmError("바쁨"), WRONG, GOOD), ["failed", "wrong_number"], False),
    ],
)
def test_tries_once_more(llm, reply, answers, statuses, is_ok) -> None:
    """두 번까지만 부르고, 부를 때마다 한 줄씩 남긴다."""
    reply(*answers)
    if is_ok:
        call()
    else:
        with pytest.raises(LlmFailed):
            call()
    assert [row.status for row in calls(llm)] == statuses


def test_wrong_number_is_named_and_asked_again(llm, reply) -> None:
    sent = reply(WRONG, GOOD)
    call()
    assert calls(llm)[0].error_message == "계산한 값에 없는 숫자: 25"
    assert sent[0] == PROMPT
    assert sent[1].startswith(PROMPT) and sent[1] != PROMPT


def test_stops_after_a_minute(llm, reply, monkeypatch) -> None:
    """늦게 온 답은 맞아도 쓰지 않고, 시간이 없으면 다시 부르지 않는다."""
    now = iter([0, 0, 61, 61])
    monkeypatch.setattr(service.time, "monotonic", lambda: next(now))
    sent = reply(GOOD, GOOD)
    with pytest.raises(LlmFailed):
        call()
    assert len(sent) == 1
    assert (calls(llm)[0].status, calls(llm)[0].duration_ms) == ("timeout", 61000)


def test_timeout_is_recorded(llm, reply) -> None:
    reply(TimeoutError(), GOOD)
    call()
    assert [row.status for row in calls(llm)] == ["timeout", "success"]


@pytest.mark.parametrize("off", ["switch", "provided", "no_data", "prod", "unknown_model"])
def test_disabled_sends_nothing(llm, reply, monkeypatch, off) -> None:
    """켜 두었어도 제공 데이터면 보내지 않는다 (분석서 D-1)."""
    if off == "switch":
        monkeypatch.setattr(get_config(), "llm_enabled", False)
    elif off == "prod":
        monkeypatch.setattr(get_config(), "app_env", "prod")
    elif off == "unknown_model":
        monkeypatch.setattr(get_config(), "llm_model", "other")
    elif off == "provided":
        llm.get_one(AppState, 1).data_kind = "provided"
    else:
        llm.execute(delete(AppState))
    llm.flush()
    sent = reply(GOOD)
    with pytest.raises(LlmDisabled):
        call()
    assert (sent, calls(llm)) == ([], [])


@pytest.mark.parametrize("secret", ["demo-acct-01", "demo-res-77", "demo-acct-mart"])
def test_sensitive_id_is_neither_sent_nor_kept(llm, reply, secret, caplog) -> None:
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="a", mart_hash="b")
    llm.add(load)
    llm.flush()
    same = {
        "load_run_id": load.id,
        "usage_date": date(2026, 11, 20),
        "project_id": "stage-live",
        "service": "Compute",
    }
    llm.add_all(
        [
            BillingRaw(
                line_item_id="1",
                account_id="demo-acct-01",
                resource_id="demo-res-77",
                cost=1,
                **same,
            ),
            # 빈 값은 모든 글에 들어 있는 것으로 보면 안 된다
            BillingRaw(line_item_id="2", account_id="", resource_id=None, cost=1, **same),
            CostDaily(account_id="demo-acct-mart", total_cost=1, **same),
        ]
    )
    llm.flush()
    sent = reply(GOOD, GOOD)
    call()
    with pytest.raises(LlmFailed):
        call(f"{PROMPT} ({secret})")
    assert sent == [PROMPT]
    row = calls(llm)[1]
    assert (row.status, secret in row.input) == ("failed", False)
    assert secret not in caplog.text


def test_unknown_error_leaves_only_its_kind(llm, reply) -> None:
    reply(RuntimeError("열쇠 sk-비밀"), RuntimeError("열쇠 sk-비밀"))
    with pytest.raises(LlmFailed):
        call()
    assert {row.error_message for row in calls(llm)} == {"RuntimeError"}


def test_record_stays_when_the_work_is_canceled(connection, reply, monkeypatch) -> None:
    """앞의 일을 되돌려도 기록은 남는다. 진짜로 저장하므로 끝나면 지운다."""
    monkeypatch.setattr(get_config(), "llm_enabled", True)
    monkeypatch.setattr(get_config(), "llm_model", client.FAKE)
    day = date(2026, 11, 20)
    with Session(get_engine()) as setup:
        setup.add(AppState(data_kind="synthetic", start_date=day, base_date=day, last_date=day))
        setup.commit()
        try:
            reply(GOOD)
            with Session(get_engine()) as work:
                work.add(LoadRun(data_kind="synthetic", status="done", raw_hash="", mart_hash=""))
                work.flush()
                call()
                work.rollback()
            assert [row.status for row in calls(setup)] == ["success"]
            assert setup.scalars(select(LoadRun)).all() == []
        finally:
            setup.execute(delete(LlmCall))
            setup.execute(delete(AppState))
            setup.commit()


def test_every_purpose_has_a_version() -> None:
    assert set(service.PROMPT_VERSIONS) == set(LlmPurpose)


@pytest.mark.parametrize(
    ("text", "unknown"),
    [
        ("비용이 1,284에서 60.1% 늘었습니다.", []),
        ("비용이 1284.0입니다.", []),
        ("▼60.1%, -1,284", []),
        ("비용이 1,285입니다.", ["1,285"]),
        ("비용이 60.2% 늘었습니다.", ["60.2"]),
        ("60만큼 늘고 12만 늘었습니다.", ["60", "12만"]),
        ("12만큼 늘었습니다.", []),
        ("vm-standard-4 를 2026-11-20 부터 썼습니다.", []),
        ("vm-standard-8 을 2026-11-21 부터 썼습니다.", ["8", "2026", "11", "21"]),
        ("숫자가 없습니다.", []),
    ],
)
def test_numbers_in_text(text: str, unknown: list[str]) -> None:
    prompt = "vm-standard-4, 2026-11-20, 비용 1,284, 증가율 60.1%, 리소스 12개"
    allowed = [Decimal(1284), Decimal("60.1"), Decimal(12)]
    assert find_unknown_numbers(text, prompt, allowed) == unknown


def test_numbers_are_found_everywhere() -> None:
    """목록 안의 글과 숫자 칸도 본다. 보낸 글에 있어도 허용한 숫자가 아니면 찾는다."""
    output = {"points": ["3번 확인"], "nested": {"count": 7}, "is_sure": True, "none": None}
    assert find_unknown_numbers(output, "3 과 7", []) == ["3", "7"]
