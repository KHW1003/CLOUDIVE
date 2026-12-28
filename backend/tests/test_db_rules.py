"""코드에 실수가 있어도 DB 가 막는 규칙 (DB 설계서 6.1)."""

from collections.abc import Callable
from datetime import date

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Connection, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import Case
from app.cli import seed_dev
from app.clock.service import get_base_date
from app.detection.models import DetectionResult, DetectionRun
from app.models import Base
from app.requests.models import CaseEvent, Request, RequestVersion
from app.settings.models import SettingsVersion
from app.settings.service import get_settings

DAY = date(2026, 11, 20)


@pytest.fixture
def make_case(db: Session) -> Callable[..., Case]:
    seed_dev(db)
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()

    def make(**values) -> Case:
        key = {"kind": "increase", "project_id": "결제", "service": "Compute"} | {
            name: values[name]
            for name in ("kind", "project_id", "service", "sku")
            if name in values
        }
        result = DetectionResult(
            run_id=run.id, result_code="normal", recent_cost=1284, is_over=True, **key
        )
        db.add(result)
        db.flush()
        case = Case(
            **{"grade": "warning", "found_date": DAY, "increase_amount": 482} | key | values,
            run_id=run.id,
            result_id=result.id,
        )
        db.add(case)
        db.flush()
        return case

    return make


@pytest.fixture
def make_request(db: Session, make_case: Callable[..., Case]) -> Callable[..., Request]:
    def make(**values) -> Request:
        writer = db.scalar(select(User).where(User.role == "writer"))
        base = {
            "request_no": 1,
            "title": "결제 Compute 비용 증가 확인 요청",
            "author_id": writer.id,
            "team_id": db.scalar(select(Team.id)),
            "base_date": DAY,
            "recent_cost": 1284,
            "increase_amount": 482,
            "due_days": 7,
        }
        request = Request(case_id=make_case().id, **base | values)
        db.add(request)
        db.flush()
        return request

    return make


def test_models_match_migrations(connection: Connection) -> None:
    with connection.begin():
        context = MigrationContext.configure(connection)
        assert compare_metadata(context, Base.metadata) == []
        count = connection.scalar(
            text("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
        )
    assert len(Base.metadata.tables) == 23
    assert count == 24  # 표 23개와 이력 번호 표


def test_default_settings_and_base_date(db: Session) -> None:
    seed_dev(db)
    settings = get_settings(db)
    assert (float(settings.caution_rate), float(settings.warning_rate)) == (0.3, 0.5)
    assert (settings.cost_limit, settings.due_days) == (None, 7)
    assert get_base_date(db) == DAY


def test_only_one_open_case(make_case: Callable[..., Case]) -> None:
    make_case()
    with pytest.raises(IntegrityError, match="uq_cases_open"):
        make_case()


def test_new_case_after_closing(db: Session, make_case: Callable[..., Case]) -> None:
    make_case().status = "closed"
    db.flush()
    make_case()


def test_dismiss_needs_reason(db: Session, make_case: Callable[..., Case]) -> None:
    make_case().status = "dismissed"
    with pytest.raises(IntegrityError, match="dismiss_needs_reason"):
        db.flush()


def test_unknown_status_is_rejected(make_case: Callable[..., Case]) -> None:
    with pytest.raises(IntegrityError, match="ck_cases_status"):
        make_case(status="finished")


def test_same_day_detection_succeeds_once(db: Session, make_case: Callable[..., Case]) -> None:
    db.add(
        DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    )
    with pytest.raises(IntegrityError, match="uq_detection_runs_done"):
        db.flush()


def test_own_request_cannot_be_approved(db: Session, make_request: Callable[..., Request]) -> None:
    request = make_request()
    request.approver_id = request.author_id
    with pytest.raises(IntegrityError, match="not_own_approval"):
        db.flush()


def test_delivery_needs_approver(make_request: Callable[..., Request]) -> None:
    with pytest.raises(IntegrityError, match="delivery_needs_approval"):
        make_request(delivered_date=DAY)


@pytest.mark.parametrize("table", ["case_events", "request_versions"])
@pytest.mark.parametrize("change", ["UPDATE {} SET created_at = now()", "DELETE FROM {}"])
def test_history_is_locked(
    db: Session, make_request: Callable[..., Request], table: str, change: str
) -> None:
    request = make_request()
    db.add_all(
        [
            CaseEvent(case_id=request.case_id, event_type="found", base_date=DAY),
            RequestVersion(
                request_id=request.id,
                version_no=1,
                written_by="ai",
                cause_text="새 리소스가 추가되었습니다.",
                action_text="확인해 주십시오.",
            ),
        ]
    )
    db.flush()
    with pytest.raises(IntegrityError, match="cannot be changed"):
        db.execute(text(change.format(table)))


@pytest.mark.parametrize(("role", "has_team"), [("receiver", False), ("writer", True)])
def test_only_receiver_has_team(db: Session, role: str, has_team: bool) -> None:
    seed_dev(db)
    team_id = db.scalar(select(Team.id)) if has_team else None
    db.add(User(email="x@example.com", password_hash="-", name="x", role=role, team_id=team_id))
    with pytest.raises(IntegrityError, match="receiver_team"):
        db.flush()


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("caution_rate", 0.05),
        ("warning_rate", 0.30),
        ("warning_share", 0.01),
        ("cost_limit", -1),
        ("notify_hour", 24),
        ("due_days", 31),
        ("remind_days", 0),
    ],
)
def test_settings_range(db: Session, name: str, value: float) -> None:
    good = get_settings(db).model_dump(exclude={"id"})
    db.add(SettingsVersion(**good | {name: value}, change_kind="edit"))
    with pytest.raises(IntegrityError, match=f"ck_settings_versions_{name}"):
        db.flush()
