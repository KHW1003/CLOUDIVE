"""원인 조사에 쓰는 다섯 가지 조회 (RQ-AI-01). 값은 모두 지어낸 것이다."""

import json
from datetime import date, timedelta
from itertools import count

import pytest
from sqlalchemy import select

from app.ai.evidence import Evidence, read_evidence
from app.auth.models import Team
from app.cases.models import Case
from app.cli import seed_dev
from app.costs.models import BillingRaw, CostDaily
from app.data.models import LoadRun

DAY = date(2026, 11, 20)
CASE = Case(project_id="pay-core", service="Compute")
RECENT, PAST = range(7), range(7, 35)


def ago(days: int) -> date:
    return DAY - timedelta(days=days)


@pytest.fixture
def load_id(db) -> int:
    seed_dev(db)
    load = LoadRun(data_kind="synthetic", status="done", raw_hash="raw", mart_hash="mart")
    db.add_all([load, Team(code="chat", name="채팅팀")])
    db.flush()
    return load.id


@pytest.fixture
def spend(db, load_id):
    """쓰는 법: spend(RECENT, 20, tag="pay"). 며칠 전들에 하루 얼마를 썼는지."""

    def run(days, cost, *, project="pay-core", service="Compute", tag="pay", resources=None):
        db.add_all(
            CostDaily(
                load_run_id=load_id,
                usage_date=ago(back),
                account_id="acct-secret",
                project_id=project,
                service=service,
                tag_team=tag,
                total_cost=cost,
                resource_count=resources,
            )
            for back in days
        )
        db.flush()

    return run


@pytest.fixture
def bill(db, load_id):
    """쓰는 법: bill(RECENT, sku="big", usage=10, cost=20, resource="r1")."""
    number = count()

    def run(days, *, sku="small", usage=10, cost=10, resource="res-secret-1", project="pay-core"):
        db.add_all(
            BillingRaw(
                load_run_id=load_id,
                line_item_id=f"line-{next(number)}",
                usage_date=ago(back),
                account_id="acct-secret",
                project_id=project,
                service="Compute",
                sku=sku,
                usage_amount=usage,
                cost=cost,
                resource_id=resource,
            )
            for back in days
        )
        db.flush()

    return run


def read(db, name: str) -> Evidence | None:
    return next((one for one in read_evidence(db, CASE, DAY) if one.query_name == name), None)


def rows(db, name: str) -> list[list]:
    return read(db, name).table["rows"]


def test_nothing_without_records(db, load_id) -> None:
    assert read_evidence(db, CASE, DAY) == []


def test_trend(db, spend) -> None:
    spend(PAST, 100)
    spend(RECENT, 150.4)
    # 기준일 뒤, 견주는 기간의 앞, 다른 서비스는 보지 않는다
    spend([-1, 35], 9999)
    spend(RECENT, 9999, service="Storage")
    found = read(db, "trend")
    assert found.value == "700, 1,053"
    assert found.params == {
        "project_id": "pay-core",
        "service": "Compute",
        "from": str(ago(34)),
        "to": str(DAY),
    }
    assert found.table["rows"] == [
        [str(ago(back)), 100 if back >= 7 else 150] for back in reversed(range(14))
    ]


def test_pricier_sku(db, bill) -> None:
    """사용량은 그대로인데 비싼 sku 로 옮겨 갔다."""
    bill(PAST, sku="small", usage=10, cost=10)
    bill(RECENT, sku="big", usage=10, cost=30)
    assert read(db, "sku_change").value == "100.0%"
    assert rows(db, "sku_change") == [
        ["big", 0, 70, 0, 210, None, 3, None],
        ["small", 70, 0, 70, 0, 1, None, None],
    ]


def test_sku_share_and_order(db, bill) -> None:
    bill(range(35), sku="same")
    bill(PAST, sku="a", cost=10)
    bill(RECENT, sku="a", cost=20)
    bill(RECENT, sku=None, cost=30, usage=None)
    bill([-1, 35], sku="a", cost=9999)
    found = read(db, "sku_change")
    # 늘어난 280 가운데 210
    assert found.value == "75.0%"
    assert [row[0] for row in found.table["rows"]] == ["sku 없음", "a", "same"]
    # 사용량을 모르면 0이 아니라 비워 둔다
    assert found.table["rows"][0] == ["sku 없음", None, None, 0, 210, None, None, None]


def test_idle_shows_high_unit_price(db, bill) -> None:
    """쓰지 않는데 비용이 나가면 단가가 같은 sku 를 쓰는 다른 프로젝트보다 훨씬 높다."""
    bill(range(35), usage="0.5", cost=10)
    bill(range(35), usage=10, cost=10, project="other")
    found = read(db, "sku_change")
    assert found.value == "0.0%"
    assert found.table["rows"][0][-2:] == [20, 1]


def test_unused_sku_has_no_price(db, bill) -> None:
    bill(range(35), usage=0, cost=10)
    assert rows(db, "sku_change") == [["small", 0, 0, 70, 70, None, None, None]]


def test_resource_count(db, spend, bill) -> None:
    spend(PAST, 10, resources=12)
    spend([7], 10, resources=5, tag=None)
    spend(range(3), 10, resources=19)
    bill(range(35), resource="old")
    for name in ("new-1", "new-2"):
        bill(range(2), resource=name)
        bill([0], resource=name)
    bill([0], resource=None)
    bill([0], resource="elsewhere", project="other")
    found = read(db, "resource_count")
    assert found.value == "12개, 19개"
    # 기록이 없는 날은 건너뛴다. 7일 전에는 두 줄을 더해 17개다
    assert found.table["rows"][-4:] == [
        [str(ago(7)), 17, 0],
        [str(ago(2)), 19, 0],
        [str(ago(1)), 19, 2],
        [str(ago(0)), 19, 2],
    ]


def test_replaced_resource_is_new(db, spend, bill) -> None:
    """하나를 끄고 하나를 켜면 수는 그대로지만 새 리소스다."""
    spend(range(35), 10, resources=1)
    bill(PAST, resource="old")
    # 이름이 없는 줄이 있어도 셀 수 있고, 앞 28일보다 전에 쓴 것은 새것으로 본다
    bill(PAST, resource=None)
    bill([35], resource="new")
    bill(RECENT, resource="new")
    assert read(db, "resource_count").value == "1개, 1개"
    assert rows(db, "resource_count")[-1] == [str(DAY), 1, 1]


@pytest.mark.parametrize("days", [range(1, 35), RECENT])
def test_resource_count_needs_both_sides(db, spend, days) -> None:
    spend(days, 10, resources=3)
    assert read(db, "resource_count") is None


def test_project_move(db, spend) -> None:
    spend(RECENT, 100)
    spend(PAST, 100, project="old-home")
    spend(range(35), 50, project="steady")
    spend(PAST, 1000, project="other-service", service="Storage")
    found = read(db, "project_move")
    assert found.value == "▲700, ▼700"
    assert found.table["rows"] == [["pay-core", 0, 700, 700], ["old-home", 700, 0, -700]]


def test_own_fall_is_not_a_move(db, spend) -> None:
    spend(PAST, 100)
    found = read(db, "project_move")
    assert (found.value, len(found.table["rows"])) == ("▼700, 0", 1)


def test_nothing_moved(db, spend) -> None:
    spend(range(35), 100)
    spend(RECENT, 10, project="also-grown")
    found = read(db, "project_move")
    assert (found.value, len(found.table["rows"])) == ("0, 0", 1)


def test_tag_status(db, spend) -> None:
    spend(PAST, 10)
    spend(RECENT, 30, tag="pay")
    spend(RECENT, 10, tag="chat")
    # 태그가 없는 것과 모르는 팀은 함께 센다
    spend(RECENT, 5, tag=None)
    spend(RECENT, 5, tag="who")
    found = read(db, "tag_status")
    assert found.value == "20.0%"
    assert [row[0] for row in found.table["rows"]] == ["결제팀", "채팅팀", "태그 없음"]
    assert found.table["rows"][0] == ["결제팀", 70, 210, 140]


def test_long_tables_are_cut(db, spend, bill) -> None:
    bill(RECENT)
    spend(RECENT, 10)
    for n in range(9):
        bill(RECENT, sku=f"sku-{n}", cost=n + 20)
        spend(PAST, n + 1, project=f"old-{n}")
    assert len(rows(db, "sku_change")) == len(rows(db, "project_move")) == 6
    assert rows(db, "sku_change")[0][0] == "sku-8"
    # 이 프로젝트가 먼저, 그다음은 많이 줄어든 것부터
    assert [row[0] for row in rows(db, "project_move")][:2] == ["pay-core", "old-8"]


def test_no_sensitive_id_and_only_reads(db, spend, bill) -> None:
    spend(range(35), 10, resources=2)
    bill(range(35))
    bill(RECENT, resource="res-secret-2")
    before = db.scalars(select(CostDaily.total_cost)).all()
    found = read_evidence(db, CASE, DAY)
    assert len(found) == 5
    # DB 의 jsonb 에 그대로 넣을 수 있어야 한다
    text = json.dumps([(one.value, one.params, one.table) for one in found], ensure_ascii=False)
    assert "secret" not in text
    assert not db.new and not db.dirty
    assert db.scalars(select(CostDaily.total_cost)).all() == before
