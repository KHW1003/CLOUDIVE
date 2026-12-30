"""알림 목록과 읽음 (F-03-01 ~ 03). 값은 모두 지어낸 것이다."""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.auth.models import Team, User
from app.cases.models import Case
from app.common.codes import NoticeKind, Role
from app.detection.models import DetectionResult, DetectionRun
from app.notices.models import Notification
from app.requests.models import Request

DAY = date(2026, 11, 20)
NOW = datetime.now(UTC)
LIST, COUNT = "/api/notifications", "/api/notifications/unread-count"


@pytest.fixture
def user_id(client, db):
    return lambda role: db.scalar(select(User.id).where(User.role == role))


@pytest.fixture
def add(db, user_id):
    """쓰는 법: add(Role.WRITER, "warning", case_id=1). ago 는 몇 분 전에 보이기 시작했는지."""

    def make(role: Role, kind: str = "system_failed", *, ago: int = 1, **values) -> int:
        notice = Notification(
            user_id=user_id(role),
            kind=kind,
            message=f"{kind} 문구",
            dedupe_key=f"{kind}:{len(db.scalars(select(Notification)).all())}",
            base_date=DAY,
            visible_at=NOW - timedelta(minutes=ago),
            **values,
        )
        db.add(notice)
        db.commit()
        return notice.id

    return make


@pytest.fixture
def case_id(client, db) -> int:
    run = DetectionRun(base_date=DAY, kind="daily", status="done", model_name="stat", settings_id=1)
    db.add(run)
    db.flush()
    key = {"kind": "increase", "project_id": "pay-core", "service": "Compute"}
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
    db.commit()
    return case.id


@pytest.fixture
def add_request(db, user_id, case_id):
    def make(number: int, created_at: datetime) -> int:
        request = Request(
            case_id=case_id,
            request_no=number,
            title="비용 증가 확인 요청",
            author_id=user_id(Role.WRITER),
            team_id=db.scalar(select(Team.id).where(Team.code == "pay")),
            base_date=DAY,
            recent_cost=1284,
            increase_amount=482,
            due_days=7,
            created_at=created_at,
        )
        db.add(request)
        db.commit()
        return request.id

    return make


def ids(client) -> list[int]:
    return [item["id"] for item in client.get(LIST).json()["items"]]


@pytest.mark.parametrize("role", list(Role))
def test_everyone_sees_only_their_own(add, login, db, role) -> None:
    notices = {one: add(one) for one in Role}
    others = [notices[one] for one in Role if one != role]
    client = login(role)
    assert ids(client) == [notices[role]]
    assert client.get(COUNT).json() == {"count": 1}
    for other in others:
        response = client.post(f"{LIST}/{other}/read")
        assert (response.status_code, response.json()["code"]) == (404, "not_found")
    assert client.post(f"{LIST}/read-all").status_code == 204
    db.expire_all()
    assert all(db.get_one(Notification, other).read_at is None for other in others)


def test_needs_login(client) -> None:
    for call in (client.get(LIST), client.get(COUNT), client.post(f"{LIST}/read-all")):
        assert call.status_code == 401


def test_row(add, login, case_id) -> None:
    notice_id = add(Role.WRITER, "warning", case_id=case_id)
    assert login(Role.WRITER).get(LIST).json() == {
        "items": [
            {
                "id": notice_id,
                "kind": "warning",
                "text": "warning 문구",
                "about": "pay-core Compute",
                "base_date": "2026-11-20",
                "is_read": False,
                "link": f"/cases/{case_id}",
            }
        ],
        "total": 1,
        "page": 1,
        "size": 20,
    }


def test_unread_first_then_newest(add, login) -> None:
    old_read = add(Role.WRITER, ago=30, read_at=NOW)
    old = add(Role.WRITER, ago=20)
    # 먼저 넣었어도 나중에 보이기 시작한 것이 최신이다
    new_read = add(Role.WRITER, ago=5, read_at=NOW)
    new = add(Role.WRITER, ago=10)
    writer = login(Role.WRITER)
    assert ids(writer) == [new, old, new_read, old_read]
    page = writer.get(LIST, params={"page": 2, "size": 3}).json()
    assert ([item["id"] for item in page["items"]], page["total"]) == ([old_read], 4)


def test_not_yet_visible(add, login, db) -> None:
    """자동 탐지의 알림은 알림 시각 전에는 보이지도, 읽음이 되지도 않는다 (F-20-04)."""
    later = add(Role.WRITER, ago=-60)
    writer = login(Role.WRITER)
    assert ids(writer) == []
    assert writer.get(COUNT).json() == {"count": 0}
    assert writer.post(f"{LIST}/{later}/read").status_code == 404
    writer.post(f"{LIST}/read-all")
    db.expire_all()
    assert db.get_one(Notification, later).read_at is None


def test_read_once(add, login, db) -> None:
    first, second = add(Role.WRITER), add(Role.WRITER)
    writer = login(Role.WRITER)
    assert writer.post(f"{LIST}/{first}/read").status_code == 204
    # 저장까지 끝냈으므로 되돌려도 남는다
    db.rollback()
    read_at = db.get_one(Notification, first).read_at
    assert read_at is not None
    assert writer.get(COUNT).json() == {"count": 1}
    writer.post(f"{LIST}/{first}/read")
    writer.post(f"{LIST}/read-all")
    db.rollback()
    # 이미 읽은 시각은 바꾸지 않는다
    assert db.get_one(Notification, first).read_at == read_at
    assert db.get_one(Notification, second).read_at is not None
    assert writer.get(COUNT).json() == {"count": 0}


@pytest.mark.parametrize(
    ("role", "kind", "link"),
    [
        ("writer", "warning", "/cases/{case}"),
        ("approver", "reminder", "/cases/{case}"),
        ("writer", "team_set", "/cases/{case}"),
        # 묶어 알리기를 껐을 때의 주의
        ("writer", "caution_group", "/cases/{case}"),
        ("admin", "team_needed", "/tags?id={case}"),
        ("approver", "approval_needed", "/approvals?id={request}"),
        ("writer", "rejected", "/requests/{request}"),
        ("writer", "edited", "/requests/{request}"),
        ("writer", "replied", "/requests/{request}"),
        ("writer", "delivered", "/requests/{request}"),
        ("receiver", "delivered", "/inbox?id={request}"),
        ("approver", "canceled", "/requests/{request}"),
        ("receiver", "canceled", "/inbox?id={request}"),
        ("writer", "overdue", "/requests/{request}"),
        ("receiver", "overdue", "/inbox?id={request}"),
    ],
)
def test_link(add, add_request, login, case_id, role, kind, link) -> None:
    request_id = add_request(1, NOW - timedelta(hours=1))
    add(Role(role), kind, case_id=case_id)
    item = login(Role(role)).get(LIST).json()["items"][0]
    assert item["link"] == link.format(case=case_id, request=request_id)


def test_every_kind_has_a_link(add, add_request, login, case_id) -> None:
    """종류를 더하고 가는 곳을 빠뜨리지 않게 한다."""
    add_request(1, NOW - timedelta(hours=1))
    for kind in NoticeKind:
        add(Role.WRITER, kind, case_id=case_id)
    links = [item["link"] for item in login(Role.WRITER).get(LIST).json()["items"]]
    assert len(links) == len(NoticeKind)
    assert not any("None" in link for link in links)


def test_notices_without_a_case(add, login) -> None:
    add(Role.WRITER, "caution_group", ago=1)
    add(Role.WRITER, "system_failed", ago=2)
    group, failed = login(Role.WRITER).get(LIST).json()["items"]
    assert (group["about"], group["link"]) == (
        None,
        "/cases?state=all&grade=caution&found_date=2026-11-20",
    )
    assert (failed["about"], failed["link"]) == (None, "/data")


def test_old_notice_goes_to_its_own_request(add, add_request, login, case_id) -> None:
    """새 요청서를 쓴 뒤에도 옛 알림은 그때의 요청서로 간다."""
    old = add_request(1, NOW - timedelta(hours=3))
    new = add_request(2, NOW - timedelta(hours=1))
    add(Role.WRITER, "replied", case_id=case_id, created_at=NOW - timedelta(hours=2), ago=120)
    add(Role.WRITER, "delivered", case_id=case_id, created_at=NOW, ago=1)
    links = [item["link"] for item in login(Role.WRITER).get(LIST).json()["items"]]
    assert links == [f"/requests/{new}", f"/requests/{old}"]
