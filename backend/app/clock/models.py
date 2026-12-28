"""지금 기준일 (담당 해원). 줄이 하나만 있는 표다."""

from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.common.codes import DataKind
from app.common.db import Base, one_of


class AppState(Base):
    __tablename__ = "app_state"
    __table_args__ = (
        CheckConstraint("id = 1", name="single_row"),
        one_of("data_kind", DataKind),
        CheckConstraint("base_date BETWEEN start_date AND last_date", name="base_date"),
    )

    id: Mapped[int] = mapped_column(
        BigInteger, primary_key=True, autoincrement=False, server_default="1", sort_order=-1
    )
    data_kind: Mapped[str]
    start_date: Mapped[date]
    base_date: Mapped[date]
    last_date: Mapped[date]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
