"""탐지 (담당 해원). 계산은 rules.py, 모델은 chosen.py 에 있다."""

from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.cases.models import Case
from app.clock.repository import find_app_state
from app.common.codes import CaseKind, EventType, Grade, NoticeKind, RunStatus
from app.common.errors import ApiError
from app.detection import chosen, repository, rules
from app.detection.models import DetectionResult, DetectionRun
from app.notices.service import notify
from app.requests.service import add_event
from app.settings.service import get_settings

BACKFILL_DAYS = 35


def detect(db: Session, base_date: date, kind: str = "daily") -> int:
    """그날의 모든 조합을 계산해 저장하고 detection_runs 의 번호를 돌려준다 (F-20-02).

    이미 끝낸 날이면 다시 계산하지 않고 그 번호를 돌려준다.
    """
    done = repository.find_done_run(db, base_date)
    if done is not None:
        return done.id
    run = DetectionRun(
        base_date=base_date,
        kind=kind,
        status=RunStatus.RUNNING,
        model_name=chosen.model_name(),
        settings_id=get_settings(db).id,
    )
    db.add(run)
    db.flush()

    start = base_date - timedelta(days=rules.NEEDED_DAYS - 1)
    days = [start + timedelta(days=n) for n in range(rules.NEEDED_DAYS)]
    first_days = repository.find_first_days(db, base_date)
    short_data = min(first_days.values(), default=base_date) > start
    judged, run.error_message = chosen.judge_day(db, base_date, first_days)
    run.used_fallback = run.error_message is not None
    if run.used_fallback and kind == "daily":
        notify(db, kind=NoticeKind.SYSTEM_FAILED, base_date=base_date)
    numbers = {
        pair: rules.measure(
            [costs.get(day, Decimal(0)) for day in days],
            short_data=short_data,
            short_pair=first_days[pair] > start,
            **(judged[pair]._asdict() if pair in judged else {}),
        )
        for pair, costs in repository.find_daily_costs(db, start, base_date).items()
    }
    rules.fill_shares(list(numbers.values()))
    db.add_all(
        DetectionResult(
            run_id=run.id,
            kind=CaseKind.INCREASE,
            project_id=project_id,
            service=service,
            **asdict(row),
        )
        for (project_id, service), row in numbers.items()
    )
    run.status = RunStatus.DONE
    run.finished_at = datetime.now(UTC)
    db.flush()
    return run.id


def add_failed_run(db: Session, base_date: date, reason: str) -> None:
    """되돌린 탐지가 실패했다는 기록. reason 에는 오류의 종류만 넣는다."""
    db.add(
        DetectionRun(
            base_date=base_date,
            kind="daily",
            status=RunStatus.FAILED,
            model_name=chosen.model_name(),
            settings_id=get_settings(db).id,
            error_message=reason,
            finished_at=datetime.now(UTC),
        )
    )


def update_cases(db: Session, run_id: int) -> None:
    """탐지 결과로 건을 만들거나 숫자를 새로 고친다 (F-20-03)."""
    base_date = db.get_one(DetectionRun, run_id).base_date
    settings = get_settings(db)
    open_cases = repository.find_open_cases(db)
    closed_cases = repository.find_last_closed(db)
    for result in repository.find_results(db, run_id):
        # 기록이 부족하면 판단하지 않는다. 있던 건도 마지막 숫자를 그대로 둔다
        if result.increase_amount is None:
            continue
        pair = (result.project_id, result.service)
        grade = rules.grade_of(result, settings)
        case = open_cases.get(pair)
        if case is not None:
            _refresh(db, case, result, grade, base_date)
        elif grade is not None:
            last = closed_cases.get(pair)
            if last is None or rules.should_reopen(
                result.increase_amount, base_date, last.closed_date, last.closed_amount
            ):
                _create(db, result, grade, base_date)
    db.flush()


def _create(db: Session, result: DetectionResult, grade: Grade, base_date: date) -> None:
    shares = _find_shares(db, result, base_date)
    team_id = shares[0][0] if shares else None
    case = Case(
        kind=CaseKind.INCREASE,
        project_id=result.project_id,
        service=result.service,
        grade=grade,
        run_id=result.run_id,
        result_id=result.id,
        found_date=base_date,
        increase_amount=result.increase_amount,
        team_id=team_id,
        team_source="tag" if team_id is not None else None,
        warned_date=base_date if grade == Grade.WARNING else None,
    )
    db.add(case)
    db.flush()
    repository.replace_shares(db, case.id, shares)
    add_event(db, case_id=case.id, event_type=EventType.FOUND, base_date=base_date)


def _refresh(
    db: Session, case: Case, result: DetectionResult, grade: Grade | None, base_date: date
) -> None:
    """있던 건의 숫자만 고친다. 확인 부서는 처음 정한 대로 두고, 등급은 내리지 않는다.

    version 은 늘리지 않는다. 화면을 보던 사람이 "이미 처리된 요청서"로 막히지 않게 한다.
    """
    case.run_id = result.run_id
    case.result_id = result.id
    case.increase_amount = result.increase_amount
    case.is_declining = rules.is_lower(grade, case.grade)
    repository.replace_shares(db, case.id, _find_shares(db, result, base_date))
    if case.grade == Grade.CAUTION and grade == Grade.WARNING:
        case.grade = Grade.WARNING
        case.warned_date = base_date
        case.warning_opened_at = None
        add_event(db, case_id=case.id, event_type=EventType.GRADE_UP, base_date=base_date)


def _find_shares(
    db: Session, result: DetectionResult, base_date: date
) -> list[tuple[int | None, Decimal]]:
    costs = repository.find_team_costs(
        db,
        (result.project_id, result.service),
        start=base_date - timedelta(days=rules.NEEDED_DAYS - 1),
        recent_start=base_date - timedelta(days=rules.RECENT_DAYS - 1),
        end=base_date,
    )
    return rules.split_by_team(costs)


def backfill(db: Session) -> None:
    """시작일을 포함한 35일을 미리 탐지한다. 건과 알림은 만들지 않는다.

    시작일은 "다음 날"로 탐지하지 않는 날이라 여기에서 함께 채운다.
    """
    state = find_app_state(db)
    if state is None:
        raise ApiError("not_found", "아직 적재한 데이터가 없습니다.")
    for back in reversed(range(BACKFILL_DAYS)):
        detect(db, state.start_date - timedelta(days=back), kind="backfill")
