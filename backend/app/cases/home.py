"""홈: 역할마다의 할 일, 먼저 볼 비용, 받는 팀의 비용 (담당 세환). F-02

여러 폴더의 값을 모으는 일이라 service.py 와 따로 둔다.
"""

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.auth.models import User
from app.cases import repository
from app.cases.models import Case
from app.cases.schemas import (
    BriefingItem,
    CaseFilter,
    HomeOut,
    HomeTodo,
    TeamCost,
    TeamDay,
    TeamPlace,
)
from app.clock.service import get_base_date
from app.common.codes import CaseKind, CaseStatus, Role, RunStatus
from app.common.schemas import NamedRef
from app.costs.repository import find_costs, find_team_days
from app.data.repository import find_last_detection
from app.detection.models import DetectionResult, DetectionRun
from app.detection.repository import find_first_days, find_open_cases
from app.detection.rules import NEEDED_DAYS, RECENT_DAYS, to_increase, to_rate

BRIEFING_SIZE = 3
# 그래프에 그리는 날 수 (API 설계서 4.2)
CASE_DAYS = 14
TEAM_DAYS = 28


def read_home(db: Session, user: User) -> HomeOut:
    base_date = get_base_date(db)
    is_receiver = user.role == Role.RECEIVER
    return HomeOut(
        todos=_read_todos(db, user, base_date),
        # 받는 팀은 건을 볼 수 없다
        briefing=None if is_receiver else _read_briefing(db),
        team_cost=_read_team_cost(db, user.team_id, base_date) if is_receiver else None,
    )


def _read_todos(db: Session, user: User, base_date: date) -> list[HomeTodo]:
    """이 역할이 할 일. 없는 일도 0으로 보낸다."""
    if user.role == Role.RECEIVER:
        waiting = repository.count_waiting_reply(db, base_date, user.team_id)
        rows = [
            ("new_request", waiting.delivered, "/inbox"),
            ("in_progress", waiting.in_progress, "/inbox"),
            ("overdue", waiting.overdue, "/inbox"),
        ]
        return [HomeTodo(code=code, count=count, link=link) for code, count, link in rows]

    open_counts = repository.count_open(db)

    def count(*statuses: CaseStatus) -> int:
        return sum(row.count for row in open_counts if row.status in statuses)

    match user.role:
        case Role.WRITER:
            unopened, unopened_new = repository.count_unopened_warnings(db)
            # 확인한 주의가 경고로 오르면 상태가 "확인 전"이 아니다. 걸러서 빠뜨리지 않게 한다
            status = "&status=new" if unopened == unopened_new else ""
            rows = [
                ("unopened_warning", unopened, f"/cases?grade=warning{status}"),
                ("rejected", count(CaseStatus.REJECTED), "/requests?status=rejected"),
                ("edited", count(CaseStatus.AUTHOR_CHECK), "/requests?status=author_check"),
                (
                    "replied",
                    count(CaseStatus.DONE_REPLY, CaseStatus.UNABLE_REPLY),
                    "/requests?status=done_reply",
                ),
                (
                    "overdue",
                    repository.count_waiting_reply(db, base_date).overdue,
                    "/requests?status=delivered",
                ),
            ]
        case Role.APPROVER:
            rows = [("approval_wait", count(CaseStatus.APPROVAL_WAIT), "/approvals")]
        case _:
            last = find_last_detection(db)
            has_failed = last is not None and last.status == RunStatus.FAILED
            rows = [
                ("team_wait", count(CaseStatus.TEAM_WAIT), "/tags"),
                ("detection_failed", int(has_failed), "/data"),
            ]
    return [HomeTodo(code=code, count=number, link=link) for code, number, link in rows]


def _read_briefing(db: Session) -> list[BriefingItem]:
    """끝나지 않은 건 가운데 먼저 볼 것 (RQ-AI-06). 순서는 건 목록과 같다."""
    rows, _ = repository.find_cases(db, CaseFilter(), offset=0, limit=BRIEFING_SIZE)
    items = []
    for rank_no, (case, recent_cost, increase_rate, _) in enumerate(rows, start=1):
        investigation = repository.find_last_investigation(db, case.id)
        items.append(
            BriefingItem(
                rank_no=rank_no,
                case_id=case.id,
                kind=case.kind,
                project_id=case.project_id,
                service=case.service,
                grade=case.grade,
                team=NamedRef.model_validate(case.team) if case.team else None,
                status=case.status,
                recent_cost=recent_cost,
                baseline_cost=db.get_one(DetectionResult, case.result_id).baseline_cost,
                increase_amount=case.increase_amount,
                increase_rate=increase_rate,
                daily=_read_days(db, case),
                cause_code=investigation.cause_code if investigation else None,
                # 이유는 make_briefing(2단계)이 만든다
                reason=None,
            )
        )
    return items


def _read_days(db: Session, case: Case) -> list[Decimal]:
    # 안 쓰는 곳은 묶인 리소스만 더해야 하는데(명세서 5.1) 묶는 일이 아직 없다
    if case.kind == CaseKind.IDLE:
        return []
    # 기록이 모자란 날에는 건의 숫자가 멈춘다. 상세처럼 마지막으로 고친 날에 맞춘다
    end = db.get_one(DetectionRun, case.run_id).base_date
    start = end - timedelta(days=CASE_DAYS - 1)
    days = repository.find_days(db, case, start, end)
    dates = (start + timedelta(days=n) for n in range(CASE_DAYS))
    return [days[day].cost if day in days else Decimal(0) for day in dates]


def _read_team_cost(db: Session, team_id: int, base_date: date) -> TeamCost:
    """우리 팀이 최근 7일에 쓴 비용. 견주는 값은 탐지와 같은 앞 28일의 한 주 평균이다."""
    start = base_date - timedelta(days=NEEDED_DAYS - 1)
    recent_start = base_date - timedelta(days=RECENT_DAYS - 1)
    spans = ((recent_start, base_date), (start, recent_start - timedelta(days=1)))
    places = [
        (project_id, service, recent or Decimal(0), past or Decimal(0))
        for owner, _, project_id, service, recent, past in find_costs(db, spans)
        if owner == team_id
    ]
    # 생긴 지 35일이 안 된 곳은 탐지처럼 견주지 않는다.
    # 우리 팀의 곳이 모두 그러면 합계도 견주지 않는다
    old = {pair for pair, day in find_first_days(db, base_date).items() if day <= start}
    has_past = any(place[:2] in old for place in places)

    def increase_rate(recent: Decimal, past: Decimal) -> Decimal | None:
        baseline = recent - to_increase(recent, past)
        return to_rate(recent / baseline - 1) if baseline > 0 else None

    # 다른 팀이 확인할 건의 등급은 알려 주지 않는다
    grades = {
        pair: case.grade for pair, case in find_open_cases(db).items() if case.team_id == team_id
    }
    recent = sum((place[2] for place in places), Decimal(0))
    past = sum((place[3] for place in places), Decimal(0))
    first = base_date - timedelta(days=TEAM_DAYS - 1)
    days = {
        day: cost
        for day, owner, _, cost in find_team_days(db, first, base_date)
        if owner == team_id
    }
    dates = (first + timedelta(days=n) for n in range(TEAM_DAYS))
    return TeamCost(
        recent_cost=recent,
        baseline_cost=recent - to_increase(recent, past) if has_past else None,
        increase_rate=increase_rate(recent, past) if has_past else None,
        daily=[TeamDay(date=day, cost=days.get(day, Decimal(0))) for day in dates],
        services=[
            TeamPlace(
                project_id=project_id,
                service=service,
                recent_cost=cost,
                increase_rate=increase_rate(cost, before) if (project_id, service) in old else None,
                grade=grades.get((project_id, service)),
            )
            for project_id, service, cost, before in sorted(
                places, key=lambda place: (-place[2], place[0], place[1])
            )
            # shortcut: 환불이 더 큰 곳은 원그래프에 그릴 수 없어 뺀다. 합계에는 들어 있다
            if cost > 0
        ],
    )
