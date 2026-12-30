from collections.abc import Sequence
from datetime import date

from sqlalchemy import Row, func, select
from sqlalchemy.orm import Session, joinedload

from app.ai.models import Investigation
from app.cases.models import Case
from app.cases.schemas import CaseFilter
from app.common.codes import CaseKind, CaseStatus, Grade, RunStatus
from app.costs.models import CostDaily
from app.detection.models import DetectionResult, DetectionRun
from app.detection.repository import FINISHED
from app.requests.models import Request
from app.requests.repository import WAITING_REPLY


def find_cases(
    db: Session, where: CaseFilter, offset: int, limit: int
) -> tuple[Sequence[Row], int]:
    """조건에 맞는 (건, 최근 7일 비용, 증가율, 마지막 조사 상태)와 전체 수."""
    conditions = _conditions(where)
    investigation = (
        select(Investigation.status)
        .where(Investigation.case_id == Case.id)
        .order_by(Investigation.id.desc())
        .limit(1)
        .scalar_subquery()
    )
    orders = {
        # 경고 먼저, 같은 등급이면 증가액이 큰 순서 (F-04-01)
        "grade": (Case.grade != Grade.WARNING, Case.increase_amount.desc()),
        "oldest": (Case.found_date,),
    }
    rows = db.execute(
        select(Case, DetectionResult.recent_cost, DetectionResult.increase_rate, investigation)
        .join(DetectionResult, DetectionResult.id == Case.result_id)
        .where(*conditions)
        # 값이 같은 건이 쪽을 넘길 때 빠지거나 겹치지 않게 id 로 순서를 정한다
        .order_by(*orders[where.sort], Case.id)
        .offset(offset)
        .limit(limit)
        .options(joinedload(Case.team))
    ).all()
    return rows, db.scalar(select(func.count()).select_from(Case).where(*conditions))


def count_open(db: Session) -> Sequence[Row]:
    keys = (Case.status, Case.kind, Case.grade)
    return db.execute(
        select(*keys, func.count().label("count"))
        .where(Case.status.not_in(FINISHED))
        .group_by(*keys)
        # 경고, 주의, 안 쓰는 곳 순서로 그린다
        .order_by(Case.grade.desc(), Case.kind.desc(), Case.status)
    ).all()


def count_unopened_warnings(db: Session) -> tuple[int, int]:
    """작성자가 아직 열지 않은 경고의 수와, 그 가운데 "확인 전"인 수 (RQ-ALERT-07)."""
    row = db.execute(
        select(func.count(), func.count().filter(Case.status == CaseStatus.NEW)).where(
            Case.grade == Grade.WARNING,
            Case.warning_opened_at.is_(None),
            Case.status.not_in(FINISHED),
        )
    ).one()
    return row[0], row[1]


def count_waiting_reply(db: Session, base_date: date, team_id: int | None = None) -> Row:
    """회신을 기다리는 요청서의 수. 기한 당일은 아직 지난 것이 아니다."""
    query = (
        select(
            func.count().filter(Case.status == CaseStatus.DELIVERED).label("delivered"),
            func.count().filter(Case.status == CaseStatus.IN_PROGRESS).label("in_progress"),
            func.count().filter(Request.due_date < base_date).label("overdue"),
        )
        .select_from(Request)
        .join(Case, Case.id == Request.case_id)
        .where(Request.ended_status.is_(None), Case.status.in_(WAITING_REPLY))
    )
    if team_id is not None:
        query = query.where(Request.team_id == team_id)
    return db.execute(query).one()


def lock_case(db: Session, case_id: int) -> Case | None:
    """동시에 여는 두 요청이 차례로 처리되게 이 건을 잠그고 최신 값을 읽는다."""
    return db.scalar(
        select(Case)
        .where(Case.id == case_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def find_last_investigation(db: Session, case_id: int) -> Investigation | None:
    return db.scalar(
        select(Investigation)
        .where(Investigation.case_id == case_id)
        .order_by(Investigation.id.desc())
        .limit(1)
    )


def find_days(db: Session, case: Case, start: date, end: date) -> dict[date, Row]:
    """이 건의 프로젝트와 서비스가 날마다 쓴 (비용, 리소스 수). 기록이 없는 날은 없다."""
    rows = db.execute(
        select(
            CostDaily.usage_date,
            func.sum(CostDaily.total_cost).label("cost"),
            func.sum(CostDaily.resource_count).label("resources"),
        )
        .where(
            CostDaily.project_id == case.project_id,
            CostDaily.service == case.service,
            CostDaily.usage_date.between(start, end),
        )
        .group_by(CostDaily.usage_date)
    )
    return {row.usage_date: row for row in rows}


def find_expected(db: Session, case: Case, start: date, end: date) -> dict[date, Row]:
    """날마다 탐지가 예상한 7일 비용의 범위."""
    rows = db.execute(
        select(DetectionRun.base_date, DetectionResult.expected_low, DetectionResult.expected_high)
        .join(DetectionResult, DetectionResult.run_id == DetectionRun.id)
        .where(
            DetectionRun.status == RunStatus.DONE,
            DetectionRun.base_date.between(start, end),
            DetectionResult.kind == CaseKind.INCREASE,
            DetectionResult.project_id == case.project_id,
            DetectionResult.service == case.service,
        )
    )
    return {row.base_date: row for row in rows}


def _conditions(where: CaseFilter) -> list:
    conditions = []
    if where.state != "all":
        is_finished = Case.status.in_(FINISHED)
        conditions.append(is_finished if where.state == "closed" else ~is_finished)
    for column, value in (
        (Case.status, where.status),
        (Case.grade, where.grade),
        (Case.kind, where.kind),
        (Case.team_id, where.team_id),
        (Case.found_date, where.found_date),
    ):
        if value is not None:
            conditions.append(column == value)
    # DB 는 빈 글자(NUL)를 받지 않는다
    if text := where.q.replace("\0", "").strip():
        # % 와 _ 도 글자 그대로 찾는다
        conditions.append(Case.project_id.icontains(text, autoescape=True))
    return conditions
