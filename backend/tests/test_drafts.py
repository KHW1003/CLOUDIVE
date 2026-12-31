"""요청서 초안 (F-06-01, RQ-AI-02). 진짜 LLM 은 부르지 않는다. 값은 모두 지어낸 것이다."""

import json
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.ai import client as llm_client
from app.ai import service
from app.ai.client import LlmError, Reply
from app.ai.models import Investigation, LlmCall
from app.auth.models import Team, User
from app.cases.models import Case
from app.clock.models import AppState
from app.common.codes import Role
from app.common.config import get_config
from app.costs.models import BillingRaw, CostDaily
from app.data.models import LoadRun
from app.detection.models import DetectionResult, DetectionRun
from app.requests.models import Request, RequestVersion

DAY = date(2026, 11, 20)
ANSWER = {
    "cause_text": "최근 7일 비용이 140으로 평소 한 주 70보다 100.0% 늘었습니다.",
    "action_text": "리소스가 12개에서 19개로 늘어난 이유를 확인해 주십시오.",
}
FAILED = "초안을 쓰지 못했습니다. 직접 써 주십시오."


@pytest.fixture
def ai(client, connection, monkeypatch):
    """가짜 LLM 을 켠다. 차례로 돌려줄 답을 넣고, 보낸 글을 모은다."""
    monkeypatch.setattr(service, "get_engine", lambda: connection)
    monkeypatch.setattr(get_config(), "llm_enabled", True)
    monkeypatch.setattr(get_config(), "llm_model", llm_client.FAKE)

    def use(*answers) -> list[str]:
        sent, left = [], list(answers)

        def send(prompt, output_model, timeout) -> Reply:
            sent.append(prompt)
            answer = left.pop(0)
            if callable(answer):
                answer = answer()
            if isinstance(answer, Exception):
                raise answer
            return Reply(json.dumps(answer, ensure_ascii=False))

        monkeypatch.setattr(llm_client, "send", send)
        return sent

    return use


@pytest.fixture
def case(client, db) -> Case:
    """최근 7일에 비용이 두 배, 리소스가 12개에서 19개가 된 건. 확인 부서는 받는 팀 계정의 팀."""
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="raw", mart_hash="mart")
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add_all([load, run])
    db.flush()
    for project in ("pay-core", "other-secret"):
        place = {"project_id": project, "service": "Compute"}
        for back in range(35):
            is_recent = back < 7
            cost, count = (20, 19) if is_recent else (10, 12)
            if project == "other-secret":
                cost = 333 if is_recent else 777
            shared = {
                "load_run_id": load.id,
                "usage_date": DAY - timedelta(days=back),
                "account_id": "acct-secret",
                "tag_team": "pay",
                **place,
            }
            db.add(CostDaily(**shared, total_cost=cost, resource_count=count))
            db.add(
                BillingRaw(
                    **shared,
                    line_item_id=f"{project}-{back}",
                    sku="vm",
                    usage_amount=20 if is_recent else 10,
                    cost=cost,
                    resource_id="res-secret",
                )
            )
    key = {"kind": "increase", "project_id": "pay-core", "service": "Compute"}
    result = DetectionResult(
        run_id=run.id,
        result_code="normal",
        recent_cost=140,
        baseline_cost=70,
        increase_amount=70,
        increase_rate=1,
        is_over=True,
        **key,
    )
    db.add(result)
    db.flush()
    team_id = db.scalar(select(User.team_id).where(User.role == Role.RECEIVER))
    case = Case(
        run_id=run.id,
        result_id=result.id,
        grade="warning",
        status="checked",
        found_date=DAY,
        increase_amount=70,
        team_id=team_id,
        **key,
    )
    db.add(case)
    db.commit()
    return case


@pytest.fixture
def sheet(case, login) -> dict:
    """방금 쓰기 시작한 빈 요청서."""
    writer = login(Role.WRITER)
    path = f"/api/cases/{case.id}/requests"
    request_id = writer.post(path, json={"version": case.version}).json()["request_id"]
    return writer.get(f"/api/requests/{request_id}").json()


def draft(client, sheet: dict, version: int | None = None):
    path = f"/api/requests/{sheet['id']}/draft"
    return client.post(path, json={"version": version or sheet["version"]})


def texts(db) -> list[tuple[str, str]]:
    rows = db.scalars(select(RequestVersion).order_by(RequestVersion.id))
    return [(row.written_by, row.cause_text) for row in rows]


def test_draft_becomes_first_version(sheet, ai, client, db) -> None:

    def answer() -> dict:
        # LLM 을 기다리는 동안 DB 연결을 잡고 있지 않는다
        assert not db.in_transaction()
        return ANSWER

    ai(answer)
    response = draft(client, sheet)
    assert response.status_code == 200
    # 저장을 끝냈으면 되돌려도 남는다
    db.rollback()
    body = response.json()
    assert client.get(f"/api/requests/{sheet['id']}").json() == body
    [version] = body["versions"]
    assert version.pop("created_at")
    assert version == {
        "version_no": 1,
        "written_by": "ai",
        "user_name": None,
        "actual_reason": None,
        **ANSWER,
    }
    assert (body["status"], body["version"]) == ("drafting", sheet["version"] + 1)
    # 나머지 칸은 그대로다
    same = ("title", "team", "numbers", "due_days", "base_date", "other_shares")
    assert {key: body[key] for key in same} == {key: sheet[key] for key in same}

    row, call = db.scalar(select(RequestVersion)), db.scalar(select(LlmCall))
    assert (row.llm_call_id, row.user_id) == (call.id, None)
    assert (call.purpose, call.case_id, call.status) == (
        "request_draft",
        sheet["case_id"],
        "success",
    )
    assert call.called_by == sheet["author"]["id"]


def test_writer_goes_on_from_draft(sheet, ai, client, db) -> None:
    """초안 → 고친 글 → 승인 요청까지 이어지고, 두 글이 모두 남는다 (RQ-FLOW-01)."""
    ai(ANSWER)
    version = draft(client, sheet).json()["version"]
    body = {"version": version, "cause_text": "고친 원인", "action_text": "할 일", "due_days": 7}
    path = f"/api/requests/{sheet['id']}"
    version = client.post(f"{path}/versions", json=body).json()["version"]
    assert client.post(f"{path}/submit", json={"version": version}).status_code == 200
    assert texts(db) == [("ai", ANSWER["cause_text"]), ("writer", "고친 원인")]


@pytest.mark.parametrize("role", [Role.APPROVER, Role.RECEIVER, Role.ADMIN])
def test_only_writer(sheet, ai, login, role) -> None:
    sent = ai()
    assert draft(login(role), sheet).status_code == 403
    assert sent == []


def test_login_is_needed(sheet, client) -> None:
    client.cookies.clear()
    assert draft(client, sheet).status_code == 401


def test_sends_only_own_costs(sheet, ai, client) -> None:
    """민감 ID, 사람 이름, 다른 프로젝트의 비용은 보내지 않는다 (명세서 7.1, RQ-AUTH-02)."""
    sent = ai(ANSWER)
    draft(client, sheet)
    assert "secret" not in sent[0]
    assert sheet["author"]["name"] not in sent[0]
    assert "다른 프로젝트의 단가" not in sent[0]
    assert "project_move" not in sent[0]
    for text in ("pay-core", sheet["team"]["name"], '"최근 7일 비용": 140', '"증가율(%)": 100.0'):
        assert text in sent[0]


def test_no_details_of_shared_place(sheet, ai, client, db) -> None:
    """다른 팀도 쓰는 곳이면 sku 나 날짜별 비용에 그 팀의 것이 섞여 있어 보내지 않는다."""
    other = select(CostDaily).where(CostDaily.project_id == "pay-core", CostDaily.usage_date == DAY)
    db.add(Team(code="show", name="공연팀"))
    db.scalar(other).tag_team = "show"
    db.commit()
    sent = ai(ANSWER | {"action_text": "늘어난 이유를 확인해 주십시오."})
    assert draft(client, sheet).status_code == 200
    assert "sku_change" not in sent[0]
    assert '"최근 7일 비용": 140' in sent[0]


@pytest.mark.parametrize(
    ("values", "shown"),
    [
        ({}, "새 리소스 추가"),
        ({"cause_code": "moved"}, "다른 프로젝트에서 옮겨 옴"),
        ({"status": "held", "cause_code": None}, "판단 보류"),
        ({"status": "running", "cause_code": None}, "아직 조사하지 않음"),
        ({"status": "failed", "cause_code": None}, "아직 조사하지 않음"),
    ],
)
def test_uses_cause_only(sheet, case, ai, client, db, values, shown) -> None:
    """조사의 설명에는 다른 프로젝트의 비용이 있을 수 있어 원인만 보낸다 (RQ-AUTH-02)."""
    base = {
        "status": "done",
        "cause_code": "new_resource",
        "summary": "other 프로젝트의 비용이 70 줄었습니다.",
        "check_points": ["other 프로젝트에 확인해 주십시오."],
        "base_date": DAY,
    }
    db.add(Investigation(case_id=case.id, **base | values))
    db.commit()
    sent = ai(ANSWER)
    assert draft(client, sheet).status_code == 200
    assert f"[조사한 원인]\n{shown}\n" in sent[0]
    assert "other" not in sent[0]


def test_number_in_team_name(sheet, ai, client, db) -> None:
    db.get(Team, sheet["team"]["id"]).name = "개발3팀"
    db.commit()
    ai(ANSWER | {"action_text": "개발3팀에서 확인해 주십시오."})
    assert draft(client, sheet).status_code == 200


@pytest.mark.parametrize("number", ["999", "11", "60%"])
def test_wrong_number_is_not_saved(sheet, ai, client, db, number) -> None:
    wrong = ANSWER | {"action_text": f"{number}를 확인해 주십시오."}
    sent = ai(wrong, wrong)
    response = draft(client, sheet)
    assert (response.status_code, response.json()["code"]) == (503, "llm_failed")
    assert response.json()["detail"] == FAILED
    assert len(sent) == 2
    assert texts(db) == []
    assert [call.status for call in db.scalars(select(LlmCall))] == ["wrong_number"] * 2


@pytest.mark.parametrize(
    "answer", [LlmError("끊김"), {"cause_text": " ", "action_text": "확인"}, {"cause_text": "원인"}]
)
def test_failure_leaves_blank_sheet(sheet, ai, client, db, answer) -> None:
    """실패해도 빈칸에서 직접 써서 저장할 수 있다 (RQ-AI-05)."""
    ai(answer, answer)
    response = draft(client, sheet)
    assert (response.status_code, response.json()["detail"]) == (503, FAILED)
    assert client.get(f"/api/requests/{sheet['id']}").json() == sheet
    # 실패한 뒤에는 다시 받을 수 있다
    ai(ANSWER)
    assert draft(client, sheet).status_code == 200


def test_disabled(sheet, client, db) -> None:
    response = draft(client, sheet)
    assert (response.status_code, response.json()["code"]) == (503, "llm_disabled")
    assert texts(db) == []


def test_provided_data_is_never_sent(sheet, ai, client, db) -> None:
    """제공 데이터는 합계라도 보내지 않는다 (분석서 D-1)."""
    db.scalar(select(AppState)).data_kind = "provided"
    db.commit()
    sent = ai(ANSWER)
    assert draft(client, sheet).json()["code"] == "llm_disabled"
    assert sent == []


def test_only_for_blank_sheet(sheet, ai, client) -> None:
    sent = ai(ANSWER)
    assert draft(client, sheet, version=sheet["version"] + 1).status_code == 409
    version = draft(client, sheet).json()["version"]
    # 이미 글이 있으면 덮지 않는다
    assert draft(client, sheet, version=version).json()["code"] == "already_handled"
    assert len(sent) == 1
    assert client.post("/api/requests/999999/draft", json={"version": 1}).status_code == 404


def test_not_after_submit(sheet, client, ai, db) -> None:
    body = {"version": sheet["version"], "cause_text": "원인", "action_text": "일", "due_days": 7}
    path = f"/api/requests/{sheet['id']}"
    version = client.post(f"{path}/versions", json=body).json()["version"]
    version = client.post(f"{path}/submit", json={"version": version}).json()["version"]
    sent = ai(ANSWER)
    assert draft(client, sheet, version=version).status_code == 409
    assert sent == []


def test_not_after_dismiss(sheet, case, client, ai, db) -> None:
    """글 없이 닫힌 건에는 쓰지 않는다."""
    case.status, case.dismiss_reason = "dismissed", "planned"
    db.commit()
    sent = ai(ANSWER)
    assert draft(client, sheet).json()["code"] == "already_handled"
    assert sent == []


def test_written_by_hand_while_waiting(sheet, ai, client, db) -> None:
    """초안을 기다리는 동안 사람이 저장하면 사람의 글만 남는다."""

    def save_first() -> dict:
        body = {"version": sheet["version"], "cause_text": "직접 쓴 글"}
        rest = {"action_text": "할 일", "due_days": 7}
        saved = client.post(f"/api/requests/{sheet['id']}/versions", json=body | rest)
        assert saved.status_code == 200
        return ANSWER

    ai(save_first)
    assert draft(client, sheet).json()["code"] == "already_handled"
    assert texts(db) == [("writer", "직접 쓴 글")]


def test_two_at_once_leave_one(sheet, ai, client, db) -> None:
    """동시에 두 번 불러도 먼저 끝난 초안 하나만 남는다 (F-00-06)."""

    def ask_again() -> dict:
        assert draft(client, sheet).status_code == 200
        return ANSWER | {"cause_text": "늦은 초안"}

    ai(ask_again, ANSWER)
    assert draft(client, sheet).json()["code"] == "already_handled"
    assert texts(db) == [("ai", ANSWER["cause_text"])]


def test_no_sheet_without_team(case, client, ai, login, db) -> None:
    """확인 부서가 정해지지 않으면 초안을 쓸 요청서가 만들어지지 않는다 (RQ-AI-02)."""
    case.team_id = None
    db.commit()
    sent = ai(ANSWER)
    path = f"/api/cases/{case.id}/requests"
    response = login(Role.WRITER).post(path, json={"version": case.version})
    assert response.json() == {"request_id": None, "status": "team_wait"}
    assert db.scalar(select(Request)) is None
    assert sent == []


def test_uses_numbers_of_the_sheet(sheet, case, ai, client, db) -> None:
    """기준일이 넘어가도 요청서를 쓰기 시작한 날의 숫자로 쓴다 (명세서 8.1)."""
    db.scalar(select(AppState)).base_date = DAY + timedelta(days=3)
    case.increase_amount = 98765
    db.commit()
    sent = ai(ANSWER)
    assert draft(client, sheet).status_code == 200
    assert "2026-11-21" not in sent[0]
    assert "98765" not in sent[0]
    assert '"늘어난 비용": 70' in sent[0]
    assert db.scalar(select(Team.name).where(Team.id == sheet["team"]["id"])) in sent[0]
