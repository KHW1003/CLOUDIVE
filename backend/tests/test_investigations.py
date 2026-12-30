"""원인 조사 (F-05-02, F-05-03, F-20-06). 진짜 LLM 은 부르지 않는다. 값은 모두 지어낸 것이다."""

import json
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.ai import client as llm_client
from app.ai import service
from app.ai.client import LlmError, Reply
from app.ai.models import Investigation, InvestigationEvidence, LlmCall
from app.ai.prompts import InvestigationAnswer
from app.cases.models import Case
from app.clock.models import AppState
from app.common.codes import Role
from app.common.config import get_config
from app.costs.models import BillingRaw, CostDaily
from app.data.models import LoadRun
from app.detection.models import DetectionResult, DetectionRun

DAY = date(2026, 11, 20)
ANSWER = {
    "cause_code": "new_resource",
    "summary": "새 리소스가 추가되었습니다.",
    "evidence": [
        {"query_name": "resource_count", "sentence": "리소스가 12개에서 19개로 늘었습니다."},
        {"query_name": "trend", "sentence": "최근 7일 비용이 140입니다."},
    ],
    "other_causes": [
        {
            "cause_code": "pricier_sku",
            "reason": "늘어난 비용의 100.0%가 같은 sku이고 단가는 1입니다.",
        }
    ],
    "check_points": ["새 배포가 있었는지 확인해 주십시오."],
}


@pytest.fixture
def ai(client, db, connection, monkeypatch):
    """가짜 LLM 을 켠다. 차례로 돌려줄 답을 넣고, 보낸 글을 모은다. 비우면 예시 답을 쓴다."""
    monkeypatch.setattr(service, "get_engine", lambda: connection)
    # 테스트는 DB 연결 하나를 함께 쓴다
    monkeypatch.setattr(service, "WORKERS", 1)
    monkeypatch.setattr(get_config(), "llm_enabled", True)
    monkeypatch.setattr(get_config(), "llm_model", llm_client.FAKE)

    def use(*answers: dict | Exception) -> list[str]:
        sent, left = [], list(answers)

        def send(prompt, output_model, timeout) -> Reply:
            sent.append(prompt)
            answer = left.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return Reply(json.dumps(answer, ensure_ascii=False))

        monkeypatch.setattr(llm_client, "send", send)
        return sent

    return use


@pytest.fixture
def add(client, db):
    """쓰는 법: add("pay-core"). 최근 7일에 리소스가 12개에서 19개로 늘어난 건."""
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="raw", mart_hash="mart")
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add_all([load, run])
    db.flush()

    def make(project: str = "pay-core", *, costs: bool = True, **values) -> int:
        place = {"project_id": project, "service": "Compute"}
        for back in range(35) if costs else ():
            is_recent = back < 7
            shared = {
                "load_run_id": load.id,
                "usage_date": DAY - timedelta(days=back),
                "account_id": "acct-secret",
                "tag_team": "pay",
            }
            cost, count = (20, 19) if is_recent else (10, 12)
            db.add(CostDaily(**shared, **place, total_cost=cost, resource_count=count))
            db.add(
                BillingRaw(
                    **shared,
                    **place,
                    line_item_id=f"{project}-{back}",
                    sku="vm",
                    usage_amount=cost,
                    cost=cost,
                    resource_id="res-secret",
                )
            )
        key = {"kind": "increase", **place}
        result = DetectionResult(
            run_id=run.id, result_code="normal", recent_cost=140, is_over=True, **key
        )
        db.add(result)
        db.flush()
        base = {
            "grade": "warning",
            "status": "checked",
            "found_date": DAY,
            "warned_date": DAY,
            "increase_amount": 70,
        }
        case = Case(run_id=run.id, result_id=result.id, **key, **base | values)
        db.add(case)
        db.commit()
        return case.id

    return make


def start(client, case_id: int):
    return client.post(f"/api/cases/{case_id}/investigations")


def latest(client, case_id: int) -> dict:
    response = client.get(f"/api/cases/{case_id}/investigations/latest")
    assert response.status_code == 200
    return response.json()


def test_result(add, ai, login) -> None:
    case_id, sent = add(), ai(ANSWER)
    writer = login(Role.WRITER)
    started = start(writer, case_id)
    assert (started.status_code, started.json()["status"]) == (202, "running")

    body = latest(writer, case_id)
    assert body.pop("finished_at") is not None
    first, second = body.pop("evidence")
    assert body == {
        "status": "done",
        "cause_code": "new_resource",
        "summary": ANSWER["summary"],
        "other_causes": ANSWER["other_causes"],
        "check_points": ANSWER["check_points"],
        "base_date": "2026-11-20",
    }
    # 숫자와 표는 AI 가 아니라 코드가 만든 것이다
    assert (first["order_no"], first["value"]) == (1, "12개, 19개")
    assert first["table"]["columns"] == ["날짜", "리소스 수", "앞 4주에 없던 리소스 수"]
    assert first["table"]["rows"][-1] == ["2026-11-20", 19, 0]
    assert (second["order_no"], second["value"]) == (2, "70, 140")

    detail = writer.get(f"/api/cases/{case_id}").json()
    assert detail["investigation"]["evidence"] == [first, second]
    assert detail["status"] == "checked"
    assert "secret" not in sent[0]


def test_call_is_recorded_with_user(add, ai, login, db) -> None:
    case_id = add()
    ai(ANSWER)
    writer = login(Role.WRITER)
    start(writer, case_id)
    call = db.scalar(select(LlmCall))
    row = db.scalar(select(Investigation))
    user_id = writer.get("/api/me").json()["user"]["id"]
    assert (call.purpose, call.case_id, call.called_by) == ("investigate", case_id, user_id)
    assert (row.llm_call_id, row.requested_by) == (call.id, user_id)


@pytest.mark.parametrize(
    ("change", "summary"),
    [
        ({"cause_code": None}, ANSWER["summary"]),
        # 근거가 없으면 원인을 말해도 저장하지 않는다
        ({"evidence": []}, None),
        ({"evidence": [{"query_name": "tag_status", "sentence": "태그가 없습니다."}]}, None),
    ],
)
def test_held(add, ai, login, db, monkeypatch, change, summary) -> None:
    case_id = add()
    found = service.read_evidence
    monkeypatch.setattr(
        service,
        "read_evidence",
        lambda *args: [one for one in found(*args) if one.query_name != "tag_status"],
    )
    ai(ANSWER | change)
    writer = login(Role.WRITER)
    start(writer, case_id)
    body = latest(writer, case_id)
    assert (body["status"], body["cause_code"], body["evidence"]) == ("held", None, [])
    assert (body["summary"], body["check_points"]) == (summary, ANSWER["check_points"])
    assert db.scalars(select(InvestigationEvidence)).all() == []


def test_repeated_answers_are_cleaned(add, ai, login) -> None:
    case_id = add()
    same = [{"query_name": "trend", "sentence": "비용이 늘었습니다."}] * 2
    chosen = [{"cause_code": "new_resource", "reason": "고른 원인입니다."}]
    ai(ANSWER | {"evidence": same, "other_causes": chosen + ANSWER["other_causes"] * 2})
    writer = login(Role.WRITER)
    start(writer, case_id)
    body = latest(writer, case_id)
    assert len(body["evidence"]) == 1
    assert body["other_causes"] == ANSWER["other_causes"]


def test_wrong_numbers_are_not_saved(add, ai, login) -> None:
    """두 번 다 계산하지 않은 숫자를 쓰면 실패다 (RQ-AI-03)."""
    case_id = add()
    wrong = ANSWER | {"summary": "리소스가 25개 늘었습니다."}
    ai(wrong, wrong)
    writer = login(Role.WRITER)
    start(writer, case_id)
    body = latest(writer, case_id)
    assert (body["status"], body["summary"], body["evidence"]) == ("failed", None, [])
    # 실패하면 다시 조사할 수 있다
    ai(ANSWER)
    assert start(writer, case_id).status_code == 202
    assert latest(writer, case_id)["status"] == "done"


def test_unexpected_error_is_a_failure(add, ai, login, monkeypatch) -> None:
    case_id = add()
    ai()

    def crash(*args):
        raise ValueError("비용 1284")

    monkeypatch.setattr(service, "read_evidence", crash)
    writer = login(Role.WRITER)
    start(writer, case_id)
    assert latest(writer, case_id)["status"] == "failed"


def test_only_one_at_a_time(add, ai, login, db) -> None:
    case_id = add()
    writer = login(Role.WRITER)
    row = Investigation(case_id=case_id, status="running", base_date=DAY)
    db.add(row)
    db.commit()
    assert start(writer, case_id).json()["code"] == "busy"
    actions = writer.get(f"/api/cases/{case_id}").json()["allowed_actions"]
    assert "investigate" not in actions
    # 서버가 꺼져 멈춘 조사는 2분이 지나면 실패로 본다
    row.started_at = datetime.now(UTC) - timedelta(minutes=2, seconds=1)
    db.commit()
    assert latest(writer, case_id)["status"] == "failed"
    ai(ANSWER)
    assert start(writer, case_id).status_code == 202


@pytest.mark.parametrize(
    ("role", "status", "code"),
    [
        (Role.APPROVER, "checked", "forbidden"),
        (Role.RECEIVER, "checked", "forbidden"),
        (Role.ADMIN, "checked", "forbidden"),
        (Role.WRITER, "delivered", "already_handled"),
        (Role.WRITER, "closed", "already_handled"),
    ],
)
def test_who_and_when(add, ai, login, db, role, status, code) -> None:
    case_id = add(status=status)
    ai()
    user = login(role)
    assert start(user, case_id).json()["code"] == code
    assert db.scalars(select(Investigation)).all() == []
    detail = user.get(f"/api/cases/{case_id}")
    if role != Role.RECEIVER:
        assert "investigate" not in detail.json()["allowed_actions"]
    can_read = user.get(f"/api/cases/{case_id}/investigations/latest").status_code == 200
    assert can_read == (role != Role.RECEIVER)


def test_missing_case(ai, login) -> None:
    writer = login(Role.WRITER)
    assert start(writer, 999).status_code == 404
    assert writer.get("/api/cases/999/investigations/latest").status_code == 404


@pytest.mark.parametrize("reason", ["off", "provided"])
def test_disabled(add, ai, login, db, monkeypatch, reason) -> None:
    """AI 를 껐거나 제공 데이터면 부르지 않는다."""
    case_id, sent = add(), ai(ANSWER)
    if reason == "off":
        monkeypatch.setattr(get_config(), "llm_enabled", False)
    else:
        db.get_one(AppState, 1).data_kind = "provided"
        db.commit()
    writer = login(Role.WRITER)
    assert start(writer, case_id).json()["code"] == "llm_disabled"
    assert latest(writer, case_id)["status"] == "disabled"
    listed = writer.get("/api/cases").json()["items"][0]
    assert listed["investigation_status"] == "disabled"
    service.investigate_warnings(DAY)
    assert sent == []
    assert db.scalars(select(Investigation)).all() == []


def test_auto_investigates_biggest_warnings(add, ai, db, monkeypatch) -> None:
    monkeypatch.setattr(service, "AUTO_LIMIT", 2)
    small = add("small", increase_amount=10)
    big = add("big", increase_amount=90)
    middle = add("middle", increase_amount=50)
    add("caution", grade="caution", warned_date=None, increase_amount=99)
    add("old", warned_date=DAY - timedelta(days=1), increase_amount=99)
    # 첫 건은 두 번 다 실패해도 다음 건을 조사한다
    ai(LlmError("오류"), LlmError("오류"), ANSWER)
    service.investigate_warnings(DAY)
    rows = {row.case_id: row for row in db.scalars(select(Investigation))}
    assert {case_id: row.status for case_id, row in rows.items()} == {
        big: "failed",
        middle: "done",
    }
    assert rows[middle].requested_by is None
    # 다시 불러도 이날 조사한 건은 건너뛰고, 열 건을 넘겨 더 하지 않는다
    service.investigate_warnings(DAY)
    assert len(db.scalars(select(Investigation)).all()) == 2
    assert small not in rows


def test_reset_while_waiting(add, ai, db) -> None:
    """기다리는 사이 건이 지워졌으면 조용히 끝난다."""
    ai(ANSWER)
    service.run_investigation(999)
    assert db.scalars(select(LlmCall)).all() == []


def test_example_answer_works(add, ai, login) -> None:
    """가짜 LLM 의 예시 답으로도 끝까지 간다."""
    case_id = add()
    writer = login(Role.WRITER)
    start(writer, case_id)
    body = latest(writer, case_id)
    assert (body["status"], len(body["evidence"])) == ("done", 2)
    InvestigationAnswer.model_validate(InvestigationAnswer.model_json_schema()["examples"][0])
