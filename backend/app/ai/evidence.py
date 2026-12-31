"""원인 조사에 쓰는 다섯 가지 조회 (RQ-AI-01). 읽기만 한다.

숫자는 모두 여기에서 만들고 LLM 은 글만 쓴다. 두 민감 ID 는 세기만 하고 돌려주지 않는다.
견주는 기간은 탐지와 같다: 최근 7일과, 그 앞 28일의 한 주 평균.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from statistics import median_low
from typing import Any

from sqlalchemy import Row
from sqlalchemy.orm import Session

from app.ai import repository
from app.auth.repository import find_teams
from app.cases.models import Case
from app.cases.repository import find_days
from app.costs.repository import find_costs
from app.detection.repository import find_team_costs
from app.detection.rules import NEEDED_DAYS, PAST_DAYS, RECENT_DAYS, to_increase

# 날짜별 표에 넣는 날 수와, 그 밖의 표에 넣는 가장 많은 줄 수
TABLE_DAYS = 14
MAX_ROWS = 6
NO_TAG, NO_SKU = "태그 없음", "sku 없음"
OTHERS_PRICE = "다른 프로젝트의 단가"

Cell = str | int | float | None


@dataclass(frozen=True)
class Evidence:
    """조회 하나의 결과. 저장할 때 table 은 query_result, params 는 query_params 에 넣는다."""

    query_name: str
    # 크게 보여 줄 숫자
    value: str
    params: dict[str, str]
    table: dict[str, Any]


@dataclass(frozen=True)
class Span:
    end: date

    @property
    def start(self) -> date:
        return self.end - timedelta(days=NEEDED_DAYS - 1)

    @property
    def recent_start(self) -> date:
        return self.end - timedelta(days=RECENT_DAYS - 1)


def read_evidence(db: Session, case: Case, end: date) -> list[Evidence]:
    """다섯 조회의 결과. 기록이 없어 답할 수 없는 조회는 빠진다. end 뒤는 읽지 않는다."""
    span = Span(end)
    params = {
        "project_id": case.project_id,
        "service": case.service,
        "from": span.start.isoformat(),
        "to": end.isoformat(),
    }
    found = {
        "trend": _trend(db, case, span),
        "sku_change": _sku_change(db, case, span),
        "resource_count": _resource_count(db, case, span),
        "project_move": _project_move(db, case, span),
        "tag_status": _tag_status(db, case, span),
    }
    return [
        Evidence(name, value, params, {"columns": columns, "rows": rows})
        for name, (value, columns, rows) in found.items()
        if rows
    ]


Result = tuple[str, list[str], list[list[Cell]]]


def _trend(db: Session, case: Case, span: Span) -> Result:
    """기간별 추이. 숫자는 평소 한 주와 최근 7일의 비용."""
    costs = {day: row.cost for day, row in find_days(db, case, span.start, span.end).items()}
    recent = sum((cost for day, cost in costs.items() if day >= span.recent_start), Decimal(0))
    past = sum(costs.values(), Decimal(0)) - recent
    days = [span.end - timedelta(days=back) for back in reversed(range(TABLE_DAYS))]
    rows = [[day.isoformat(), round_to(costs.get(day, Decimal(0)))] for day in days]
    return (
        f"{round_to(_weekly(past)):,}, {round_to(recent):,}",
        ["날짜", "하루 비용"],
        rows if costs else [],
    )


def _sku_change(db: Session, case: Case, span: Span) -> Result:
    """sku 별 변화. 숫자는 늘어난 비용 가운데 가장 많이 늘어난 sku 의 몫.

    사용량은 sku 마다 단위가 달라 같은 sku 끼리만 견준다. 단가가 다른 프로젝트보다 훨씬 높으면
    쓰지 않는데 비용만 나가는 것이다.
    """
    skus = repository.find_sku_costs(db, case, span.start, span.recent_start, span.end)
    others = repository.find_sku_prices_elsewhere(
        db, case, [row.sku for row in skus if row.sku], span.recent_start, span.end
    )
    changes = {row.sku: to_increase(row.recent_cost, row.past_cost) for row in skus}
    grown = [change for change in changes.values() if change > 0]
    share = max(grown) / sum(grown) * 100 if grown else Decimal(0)
    rows = [
        [
            row.sku or NO_SKU,
            *(round_to(usage, 1) for usage in _usages(row)),
            round_to(_weekly(row.past_cost)),
            round_to(row.recent_cost),
            _price(row.past_cost, row.past_usage),
            _price(row.recent_cost, row.recent_usage),
            _price(*others.get(row.sku, (None, None))),
        ]
        for row in sorted(skus, key=lambda row: (-abs(changes[row.sku]), row.sku or ""))
    ]
    columns = [
        "sku",
        "평소 한 주 사용량",
        "최근 7일 사용량",
        "평소 한 주 비용",
        "최근 7일 비용",
        "평소 단가",
        "최근 단가",
        OTHERS_PRICE,
    ]
    return f"{round_to(share, 1)}%", columns, rows[:MAX_ROWS]


def _usages(row: Row) -> tuple[Decimal | None, Decimal | None]:
    """평소 한 주와 최근 7일의 사용량. 한쪽만 기록이 없으면 그때는 쓰지 않은 것이다."""
    past, recent = _weekly(row.past_usage), row.recent_usage
    if past is None and recent is None:
        return None, None
    return past or Decimal(0), recent or Decimal(0)


def _resource_count(db: Session, case: Case, span: Span) -> Result:
    """리소스 수 변화. 숫자는 앞 28일의 가운데 값과 마지막 날의 수. 건 상세와 같다."""
    counts = {
        day: row.resources
        for day, row in find_days(db, case, span.start, span.end).items()
        if row.resources is not None
    }
    past = [count for day, count in counts.items() if day < span.recent_start]
    if not past or span.end not in counts:
        return "", [], []
    fresh = repository.count_new_resources(db, case, span.start, span.recent_start, span.end)
    first = span.end - timedelta(days=TABLE_DAYS - 1)
    rows = [
        # 앞 28일에 있던 날은 새 리소스를 가릴 기준이 없어 0이다
        [day.isoformat(), count, fresh.get(day, 0)]
        for day, count in sorted(counts.items())
        if day >= first
    ]
    return (
        f"{median_low(past):,}개, {counts[span.end]:,}개",
        ["날짜", "리소스 수", "앞 4주에 없던 리소스 수"],
        rows,
    )


def _project_move(db: Session, case: Case, span: Span) -> Result:
    """프로젝트 간 이동. 숫자는 이 프로젝트의 변화와, 같은 서비스에서 가장 많이 줄어든 곳의 변화."""
    before = (span.start, span.recent_start - timedelta(days=1))
    costs: dict[str, list[Decimal]] = defaultdict(lambda: [Decimal(0), Decimal(0)])
    for row in find_costs(db, [(span.recent_start, span.end), before]):
        project_id, service, *amounts = row[2:]
        if service == case.service:
            for n, amount in enumerate(amounts):
                costs[project_id][n] += amount or Decimal(0)
    if case.project_id not in costs:
        return "", [], []
    changes = {name: to_increase(recent, past) for name, (recent, past) in costs.items()}
    fallen = sorted(
        (name for name in costs if name != case.project_id and round_to(changes[name]) < 0),
        key=lambda name: (changes[name], name),
    )
    names = [case.project_id, *fallen[: MAX_ROWS - 1]]
    lowest = changes[fallen[0]] if fallen else Decimal(0)
    return (
        f"{_change(changes[case.project_id])}, {_change(lowest)}",
        ["프로젝트", *COST_COLUMNS],
        [[name, *_cost_cells(*costs[name])] for name in names],
    )


def _tag_status(db: Session, case: Case, span: Span) -> Result:
    """태그 현황. 숫자는 최근 7일 비용에서 팀 태그가 없는 몫."""
    pair = (case.project_id, case.service)
    costs = find_team_costs(db, pair, span.start, span.recent_start, span.end)
    names = {team.id: team.name for team in find_teams(db)}
    total = sum((recent for recent, _ in costs.values()), Decimal(0))
    no_tag = costs.get(None, (Decimal(0), Decimal(0)))[0]
    ordered = sorted(
        costs.items(), key=lambda item: (-to_increase(*item[1]), item[0] is None, item[0] or 0)
    )
    rows = [
        [NO_TAG if team_id is None else names[team_id], *_cost_cells(*amounts)]
        for team_id, amounts in ordered
    ]
    return (
        f"{round_to(no_tag / total * 100, 1) if total > 0 else 0}%",
        ["팀", *COST_COLUMNS],
        rows[:MAX_ROWS],
    )


COST_COLUMNS = ("평소 한 주 비용", "최근 7일 비용", "늘어난 비용")


def _cost_cells(recent: Decimal, past: Decimal) -> Sequence[Cell]:
    return round_to(_weekly(past)), round_to(recent), round_to(to_increase(recent, past))


def _weekly(past: Decimal | None) -> Decimal | None:
    return None if past is None else past * RECENT_DAYS / PAST_DAYS


def _price(cost: Decimal | None, usage: Decimal | None) -> int | float | None:
    """한 단위의 값. 사용량을 모르거나 0이면 없다."""
    return round_to(cost / usage, 2) if cost is not None and usage else None


def round_to(value: Decimal | None, digits: int = 0) -> int | float | None:
    """화면과 LLM 에 똑같이 보이도록 여기에서 자릿수를 맞춘다."""
    if value is None:
        return None
    rounded = value.quantize(Decimal(1).scaleb(-digits), ROUND_HALF_UP)
    return float(rounded) if digits else int(rounded)


def _change(value: Decimal) -> str:
    amount = round_to(value)
    return f"{'▲' if amount > 0 else '▼' if amount < 0 else ''}{abs(amount):,}"
