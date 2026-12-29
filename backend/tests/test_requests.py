"""상태와 이력 (담당 채은)."""

from datetime import date

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import User
from app.cases.models import Case
from app.cli import seed_dev
from app.common.codes import EventType
from app.detection.models import DetectionResult, DetectionRun
from app.requests.models import CaseEvent
from app.requests.service import add_event

DAY = date(2026, 11, 20)


@pytest.fixture
def case(db: Session) -> Case:
    seed_dev(db)
    key = {"kind": "increase", "project_id": "결제", "service": "Compute"}
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()
    result = DetectionResult(
        run_id=run.id, result_code="normal", recent_cost=1284, is_over=True, **key
    )
    db.add(result)
    db.flush()
    case = Case(
        run_id=run.id,
        result_id=result.id,
        grade="warning",
        found_date=DAY,
        increase_amount=482,
        **key,
    )
    db.add(case)
    db.flush()
    return case


def test_add_event_by_service(db: Session, case: Case) -> None:
    add_event(db, case_id=case.id, event_type=EventType.FOUND, base_date=DAY)

    event = db.scalars(select(CaseEvent)).one()
    assert (event.case_id, event.event_type, event.base_date) == (case.id, "found", DAY)
    # 서비스가 한 일은 사람을 비운다
    assert (event.actor_id, event.reason) == (None, None)


def test_add_event_by_person(db: Session, case: Case) -> None:
    admin = db.scalars(select(User).where(User.role == "admin")).one()
    add_event(
        db,
        case_id=case.id,
        event_type=EventType.TEAM_SET,
        base_date=DAY,
        actor=admin,
        reason="결제팀이 쓰는 프로젝트",
    )

    event = db.scalars(select(CaseEvent)).one()
    assert (event.event_type, event.actor_id) == ("team_set", admin.id)
    assert event.reason == "결제팀이 쓰는 프로젝트"
