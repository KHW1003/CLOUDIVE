"""알림 (RQ-ALERT-02, 05, 08). 값은 모두 지어낸 것이다."""

from collections import Counter
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.cases.models import Case
from app.cli import seed_dev
from app.common.codes import NoticeKind
from app.detection.models import DetectionResult, DetectionRun
from app.notices.models import Notification
from app.notices.service import KST, notify, send_case_alerts
from app.requests.models import Request
from app.settings.models import SettingsVersion
from app.settings.service import get_settings

DAY = date(2026, 11, 20)


@pytest.fixture
def run(db: Session) -> DetectionRun:
    """seed-dev 의 계정 네 개에 다른 팀의 받는 계정을 하나 더한다."""
    seed_dev(db)
    other = Team(code="chat", name="채팅팀")
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add_all([other, run])
    db.flush()
    db.add(
        User(
            email="other@example.com",
            password_hash="-",
            name="정다른",
            role="receiver",
            team_id=other.id,
        )
    )
    db.flush()
    return run


@pytest.fixture
def make_case(db: Session, run: DetectionRun) -> Callable[..., Case]:
    def make(project: str = "pay-api", rate: str | None = "0.6005", **values) -> Case:
        key = {"kind": "increase", "project_id": project, "service": "Compute"}
        result = DetectionResult(
            run_id=run.id,
            result_code="normal" if rate else "new_cost",
            recent_cost=1284,
            increase_rate=rate,
            is_over=True,
            **key,
        )
        db.add(result)
        db.flush()
        base = {"grade": "warning", "found_date": DAY, "warned_date": DAY, "increase_amount": 482}
        case = Case(run_id=run.id, result_id=result.id, **key, **base | values)
        db.add(case)
        db.flush()
        return case

    return make


@pytest.fixture
def case(db: Session, make_case: Callable[..., Case]) -> Case:
    """결제팀이 받는 요청서가 있는 건."""
    case = make_case()
    db.add(
        Request(
            case_id=case.id,
            request_no=1,
            title="pay-api Compute 비용 증가 확인 요청",
            author_id=db.scalar(select(User.id).where(User.role == "writer")),
            team_id=db.scalar(select(Team.id).where(Team.code == "pay")),
            base_date=DAY,
            recent_cost=1284,
            increase_amount=482,
            due_days=7,
        )
    )
    db.flush()
    return case


def sent(db: Session) -> dict[str, str]:
    """받은 사람의 이름과 문구."""
    rows = db.execute(select(User.name, Notification.message).join(User))
    return {name: message for name, message in rows}


@pytest.mark.parametrize(
    ("kind", "expected"),
    [
        ("warning", {"김작성": "pay-api의 Compute 비용이 지난 4주 평균보다 60.1% 늘었습니다."}),
        (
            "reminder",
            {"김작성": "아직 확인하지 않은 경고가 있습니다. pay-api의 Compute를 확인해 주십시오."},
        ),
        ("team_needed", {"최관리": "확인 부서를 지정해야 하는 비용이 있습니다."}),
        ("team_set", {"김작성": "pay-api의 Compute 확인 부서가 정해졌습니다."}),
        ("approval_needed", {"박승인": "김작성 님이 요청서 승인을 요청했습니다."}),
        ("rejected", {"김작성": "요청서가 반려되었습니다. 이유를 확인해 주십시오."}),
        (
            "edited",
            {"김작성": "승인자가 요청서의 문구를 고쳤습니다. 내용을 확인해 주십시오."},
        ),
        (
            "delivered",
            {
                "이담당": "결제팀에 새 조치 요청서가 도착했습니다. 11월 27일까지 회신해 주십시오.",
                "김작성": "요청서가 승인되어 결제팀에 전달되었습니다.",
            },
        ),
        ("replied", {"김작성": "결제팀에서 회신했습니다. 내용을 확인해 주십시오."}),
        (
            "canceled",
            dict.fromkeys(("이담당", "박승인"), "요청서가 취소되었습니다. 이유를 확인해 주십시오."),
        ),
        ("overdue", dict.fromkeys(("이담당", "김작성"), "회신 기한이 지난 요청서가 있습니다.")),
    ],
)
def test_only_the_right_people(db: Session, case: Case, kind: str, expected: dict) -> None:
    """표에 없는 사람과 다른 팀(정다른)은 받지 않는다."""
    added = notify(db, kind=NoticeKind(kind), base_date=DAY, case_id=case.id)
    assert (added, sent(db)) == (len(expected), expected)


def test_failure_goes_to_admin(db: Session, run: DetectionRun) -> None:
    notify(db, kind=NoticeKind.SYSTEM_FAILED, base_date=DAY)
    assert list(sent(db)) == ["최관리"]


def test_new_cost_has_no_rate(db: Session, make_case: Callable[..., Case]) -> None:
    notify(db, kind=NoticeKind.WARNING, base_date=DAY, case_id=make_case(rate=None).id)
    assert sent(db) == {"김작성": "pay-api의 Compute에 새 비용이 생겼습니다."}


def test_same_notice_goes_once(db: Session, case: Case) -> None:
    rejected = {"kind": NoticeKind.REJECTED, "base_date": DAY, "case_id": case.id}
    assert [notify(db, **rejected), notify(db, **rejected)] == [1, 0]
    # 고쳐서 다시 올린 뒤 또 반려하면 새 알림이다
    case.version += 1
    db.flush()
    assert notify(db, **rejected) == 1


def test_reminder_moves_to_approver(db: Session, case: Case) -> None:
    def remind(offset: int) -> int:
        day = DAY + timedelta(days=offset)
        return notify(db, kind=NoticeKind.REMINDER, base_date=day, case_id=case.id)

    assert [remind(1), remind(1)] == [1, 0]
    assert list(sent(db)) == ["김작성"]
    assert [remind(2), remind(2), remind(3)] == [1, 0, 0]
    assert set(sent(db)) == {"김작성", "박승인"}


def add_nine(make_case: Callable[..., Case]) -> None:
    """경고 2건과 주의 7건. 주의 하나는 안 쓰는 곳이다."""
    make_case("warn-1")
    # 어제 주의였다가 오늘 경고로 올라간 건도 다시 알린다
    make_case("warn-2", found_date=DAY - timedelta(days=1))
    for n in range(7):
        make_case(f"caution-{n}", grade="caution", warned_date=None)
    # 어제 알린 것은 다시 알리지 않는다
    make_case("old-1", found_date=DAY - timedelta(days=1), warned_date=DAY - timedelta(days=1))
    make_case("old-2", found_date=DAY - timedelta(days=1), grade="caution", warned_date=None)


def test_two_warnings_and_seven_cautions(
    db: Session, run: DetectionRun, make_case: Callable[..., Case]
) -> None:
    add_nine(make_case)
    send_case_alerts(db, run.id)
    send_case_alerts(db, run.id)
    rows = db.scalars(select(Notification).order_by(Notification.id)).all()
    assert [row.kind for row in rows] == ["warning", "warning", "caution_group"]
    assert (rows[2].message, rows[2].case_id) == ("확인할 주의가 7건 있습니다.", None)
    assert all(row.visible_at <= datetime.now(UTC) for row in rows)


def test_cautions_one_by_one(
    db: Session, run: DetectionRun, make_case: Callable[..., Case]
) -> None:
    values = get_settings(db).model_dump(exclude={"id"}) | {"group_cautions": False}
    db.add(SettingsVersion(**values, change_kind="edit"))
    add_nine(make_case)
    send_case_alerts(db, run.id)
    kinds = Counter(db.scalars(select(Notification.kind)))
    assert kinds == {"warning": 2, "caution_group": 7}


def test_nothing_found_sends_nothing(db: Session, run: DetectionRun) -> None:
    send_case_alerts(db, run.id)
    assert sent(db) == {}


def test_auto_run_waits_for_notify_hour(
    db: Session, run: DetectionRun, make_case: Callable[..., Case]
) -> None:
    make_case()
    send_case_alerts(db, run.id, is_auto=True)
    shown = db.scalars(select(Notification.visible_at)).one().astimezone(KST)
    assert (shown.date(), shown.hour, shown.minute) == (datetime.now(KST).date(), 9, 0)
