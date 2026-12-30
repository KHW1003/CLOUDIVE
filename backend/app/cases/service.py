"""건 목록과 상세 (담당 세환). F-04, F-05"""

from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from statistics import median_low

from sqlalchemy.orm import Session

from app.auth.models import User
from app.cases import repository
from app.cases.models import Case
from app.cases.schemas import (
    CaseCriteria,
    CaseDay,
    CaseFilter,
    CaseItem,
    CaseNumbers,
    CaseOut,
    CaseShare,
    CasesOut,
    InvestigationOut,
    InvestigationStatus,
    OpenCount,
    ResourceCount,
)
from app.common.codes import CaseKind, CaseStatus, Grade, Role
from app.common.config import get_config
from app.common.errors import ApiError
from app.common.schemas import NamedRef, PageParams
from app.detection.models import DetectionResult, DetectionRun
from app.detection.repository import FINISHED
from app.detection.rules import NEEDED_DAYS, RECENT_DAYS
from app.requests.repository import find_current_request, find_shares
from app.requests.rules import allowed_actions
from app.requests.service import change_status
from app.settings.models import SettingsVersion

# 같은 요일의 평소보다 이만큼 넘게 쓰면 늘어난 날로 본다
JUMP = Decimal("1.3")
# 요청서의 버튼은 요청서 화면에 있다. 원인 조사(investigate)는 그 API 를 만들 때 더한다
CASE_ACTIONS = ("open", "write_request", "dismiss", "set_team")


def read_cases(db: Session, where: CaseFilter, paging: PageParams) -> CasesOut:
    rows, total = repository.find_cases(db, where, paging.offset, paging.size)
    return CasesOut(
        items=[
            CaseItem(
                id=case.id,
                version=case.version,
                kind=case.kind,
                grade=case.grade,
                status=case.status,
                project_id=case.project_id,
                service=case.service,
                team=NamedRef.model_validate(case.team) if case.team else None,
                recent_cost=recent_cost,
                increase_amount=case.increase_amount,
                increase_rate=increase_rate,
                is_declining=case.is_declining,
                investigation_status=investigation or _not_yet(),
                found_date=case.found_date,
            )
            for case, recent_cost, increase_rate, investigation in rows
        ],
        total=total,
        page=paging.page,
        size=paging.size,
        open_counts=[OpenCount.model_validate(row) for row in repository.count_open(db)],
    )


def read_case(db: Session, case_id: int, user: User) -> CaseOut:
    case = db.get(Case, case_id)
    if case is None:
        raise ApiError("not_found")
    result = db.get_one(DetectionResult, case.result_id)
    run = db.get_one(DetectionRun, case.run_id)
    investigation = repository.find_last_investigation(db, case_id)
    request = find_current_request(db, case_id)
    trend, since, resources = _read_trend(db, case, run.base_date)
    return CaseOut(
        id=case.id,
        version=case.version,
        kind=case.kind,
        grade=case.grade,
        status=case.status,
        project_id=case.project_id,
        service=case.service,
        sku=case.sku,
        team=NamedRef.model_validate(case.team) if case.team else None,
        team_source=case.team_source,
        found_date=case.found_date,
        is_declining=case.is_declining,
        numbers=CaseNumbers(
            result_code=result.result_code,
            recent_cost=result.recent_cost,
            baseline_cost=result.baseline_cost,
            # 안 쓰는 곳은 묶인 리소스의 비용이라 건에 있는 값을 쓴다 (DB 설계서 4.3)
            increase_amount=case.increase_amount,
            increase_rate=result.increase_rate,
            share=result.share,
            expected_cost=result.expected_cost,
            expected_low=result.expected_low,
            expected_high=result.expected_high,
            usage_ratio=result.usage_ratio,
            cost_ratio=result.cost_ratio,
        ),
        criteria=_criteria_of(case, db.get_one(SettingsVersion, run.settings_id)),
        trend=trend,
        increased_since=since,
        resource_count=resources,
        shares=[
            CaseShare(
                team=NamedRef(id=share.team_id, name=name) if share.team_id else None,
                increase_amount=share.increase_amount,
            )
            for share, name in find_shares(db, case_id)
        ],
        investigation=InvestigationOut(
            status=investigation.status if investigation else _not_yet()
        ),
        current_request_id=request.id if request else None,
        allowed_actions=_actions_for(case, user),
    )


def open_case(db: Session, case_id: int, user: User) -> None:
    """작성자가 연 것을 남긴다. 확인 전이면 확인함이 되고, 경고면 재알림이 멈춘다.

    이미 남겼으면 아무 일도 하지 않는다. commit 은 하지 않는다.
    """
    case = repository.lock_case(db, case_id)
    if case is None:
        raise ApiError("not_found")
    is_unopened = _is_unopened_warning(case)
    if case.status == CaseStatus.NEW:
        change_status(db, case_id=case_id, action="open", actor=user, version=case.version)
    if is_unopened:
        case.warning_opened_at = datetime.now(UTC)
        db.flush()


def _is_unopened_warning(case: Case) -> bool:
    """확인한 주의가 경고로 오르면 상태는 그대로여도 다시 열어야 한다 (RQ-ALERT-07)."""
    return (
        case.grade == Grade.WARNING
        and case.warning_opened_at is None
        and case.status not in FINISHED
    )


def _actions_for(case: Case, user: User) -> list[str]:
    allowed = set(allowed_actions(case.status, user.role))
    if user.role == Role.WRITER and _is_unopened_warning(case):
        allowed.add("open")
    return [action for action in CASE_ACTIONS if action in allowed]


def _not_yet() -> InvestigationStatus:
    """조사한 적이 없는 건의 조사 상태. DB 에 저장하지 않는다 (API 설계서 4.4)."""
    return "none" if get_config().llm_enabled else "disabled"


def _criteria_of(case: Case, settings: SettingsVersion) -> CaseCriteria | None:
    if case.kind == CaseKind.IDLE:
        return None
    is_warning = case.grade == Grade.WARNING
    return CaseCriteria(
        rate=settings.warning_rate if is_warning else settings.caution_rate,
        share=settings.warning_share if is_warning else settings.caution_share,
        cost_limit=settings.cost_limit,
    )


def _read_trend(
    db: Session, case: Case, end: date
) -> tuple[list[CaseDay], date | None, ResourceCount | None]:
    """35일의 비용, 늘기 시작한 날, 리소스 수의 앞뒤 값.

    end 는 이 건의 숫자를 마지막으로 고친 기준일이다. 닫은 건도 그래프와 숫자가 맞는다.
    """
    # 안 쓰는 곳은 묶인 리소스만 더해야 하는데(명세서 5.1) 묶는 일이 아직 없다
    if case.kind == CaseKind.IDLE:
        return [], None, None
    dates = [end - timedelta(days=back) for back in reversed(range(NEEDED_DAYS))]
    # 첫날의 7일 합계까지 구하려면 6일을 더 읽어야 한다
    first = dates[0] - timedelta(days=RECENT_DAYS - 1)
    days = repository.find_days(db, case, first, end)
    costs = {day: row.cost for day, row in days.items()}
    expected = repository.find_expected(db, case, dates[0], end)
    trend = [
        CaseDay(
            date=day,
            cost=costs.get(day, Decimal(0)),
            recent_cost=sum(
                (costs.get(day - timedelta(days=back), Decimal(0)) for back in range(RECENT_DAYS)),
                Decimal(0),
            ),
            expected_low=expected[day].expected_low if day in expected else None,
            expected_high=expected[day].expected_high if day in expected else None,
        )
        for day in dates
    ]
    counts = {day: row.resources for day, row in days.items() if row.resources is not None}
    # 앞의 값은 비교값과 같은 앞 28일의 가운데 값이다
    before = [counts[day] for day in dates[:-RECENT_DAYS] if day in counts]
    has_count = bool(before) and end in counts
    return (
        trend,
        find_since(costs, dates),
        ResourceCount(before=median_low(before), after=counts[end]) if has_count else None,
    )


def find_since(costs: Mapping[date, Decimal], dates: Sequence[date]) -> date | None:
    """늘기 시작한 날. 같은 요일의 평소(앞 28일)보다 30% 넘게 쓴 날이 최근 7일에 없으면 None.

    찾은 날의 앞날들도 이어서 넘었으면 그 첫날로 거슬러 올라간다.
    """
    past = dates[:-RECENT_DAYS]

    def is_high(day: date) -> bool:
        same = [costs.get(one, Decimal(0)) for one in past if one.weekday() == day.weekday()]
        return costs.get(day, Decimal(0)) * len(same) > sum(same, Decimal(0)) * JUMP

    at = next((n for n in range(len(past), len(dates)) if is_high(dates[n])), None)
    if at is None:
        return None
    while at > 0 and is_high(dates[at - 1]):
        at -= 1
    return dates[at]
