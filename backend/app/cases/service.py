"""건 목록과 상세 (담당 세환). F-04, F-05"""

from sqlalchemy.orm import Session

from app.cases import repository
from app.cases.schemas import CaseFilter, CaseItem, CasesOut, OpenCount
from app.common.config import get_config
from app.common.schemas import NamedRef, PageParams


def read_cases(db: Session, where: CaseFilter, paging: PageParams) -> CasesOut:
    rows, total = repository.find_cases(db, where, paging.offset, paging.size)
    not_yet = "none" if get_config().llm_enabled else "disabled"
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
                investigation_status=investigation or not_yet,
                found_date=case.found_date,
            )
            for case, recent_cost, increase_rate, investigation in rows
        ],
        total=total,
        page=paging.page,
        size=paging.size,
        open_counts=[OpenCount.model_validate(row) for row in repository.count_open(db)],
    )
