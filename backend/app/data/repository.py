from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.cases.models import Case
from app.common.codes import RunStatus
from app.costs.models import BillingRaw, CostDaily
from app.data.models import LoadRun, QualityCheck
from app.detection.models import DetectionRun


def find_last_load(db: Session, status: RunStatus) -> LoadRun | None:
    return db.scalar(
        select(LoadRun).where(LoadRun.status == status).order_by(LoadRun.id.desc()).limit(1)
    )


def find_checks(db: Session, load_run_id: int) -> list[QualityCheck]:
    return list(
        db.scalars(
            select(QualityCheck)
            .where(QualityCheck.load_run_id == load_run_id)
            .order_by(QualityCheck.id)
        )
    )


def find_totals(db: Session, end: date) -> tuple[Decimal, Decimal, date | None]:
    """end 까지의 원본 합계, 일별 합계, 첫 날짜."""
    raw = db.scalar(select(func.sum(BillingRaw.cost)).where(BillingRaw.usage_date <= end))
    mart, first = db.execute(
        select(func.sum(CostDaily.total_cost), func.min(CostDaily.usage_date)).where(
            CostDaily.usage_date <= end
        )
    ).one()
    return raw or Decimal(0), mart or Decimal(0), first


def find_last_detection(db: Session) -> DetectionRun | None:
    return db.scalar(select(DetectionRun).order_by(DetectionRun.id.desc()).limit(1))


def count_found(db: Session, day: date) -> tuple[int, int, int]:
    """그날 새로 찾은 건, 그 가운데 확인 부서가 미정인 건, 전에 찾았는데 그날 경고가 된 건."""
    row = db.execute(
        select(
            func.count().filter(Case.found_date == day),
            func.count().filter(Case.found_date == day, Case.team_id.is_(None)),
            func.count().filter(Case.found_date < day, Case.warned_date == day),
        )
    ).one()
    return row[0], row[1], row[2]
