from sqlalchemy import func, literal, select, union
from sqlalchemy.orm import Session

from app.costs.models import BillingRaw, CostDaily


def has_sensitive_id(db: Session, text: str) -> bool:
    """글 안에 DB 에 있는 account_id 나 resource_id 가 하나라도 들어 있는지."""
    ids = union(
        select(BillingRaw.account_id.label("value")),
        select(BillingRaw.resource_id),
        select(CostDaily.account_id),
    ).subquery()
    found = select(ids.c.value).where(
        ids.c.value != "", func.strpos(literal(text), ids.c.value) > 0
    )
    return db.scalar(select(found.exists()))
