"""비용 표 (담당 목산). account_id 와 resource_id 는 이 두 표에만 있고, API 응답에 넣지 않는다."""

from datetime import date

from sqlalchemy import Index
from sqlalchemy.orm import Mapped, mapped_column

from app.common.db import Base, Money, link


class BillingRaw(Base):
    __tablename__ = "billing_raw"
    __table_args__ = (
        Index(None, "project_id", "service", "usage_date"),
        Index(None, "sku", "usage_date"),
    )

    load_run_id: Mapped[int] = link("load_runs.id")
    line_item_id: Mapped[str] = mapped_column(unique=True)
    usage_date: Mapped[date]
    invoice_month: Mapped[str | None]
    account_id: Mapped[str | None]
    project_id: Mapped[str]
    service: Mapped[str]
    sku: Mapped[str | None]
    region: Mapped[str | None]
    usage_amount: Mapped[Money | None]
    cost: Mapped[Money]
    resource_id: Mapped[str | None]
    tag_team: Mapped[str | None]
    tag_env: Mapped[str | None]


class CostDaily(Base):
    __tablename__ = "cost_daily"
    __table_args__ = (
        Index(None, "usage_date"),
        Index(None, "project_id", "service", "usage_date"),
    )

    load_run_id: Mapped[int] = link("load_runs.id")
    usage_date: Mapped[date]
    invoice_month: Mapped[str | None]
    account_id: Mapped[str | None]
    project_id: Mapped[str]
    service: Mapped[str]
    region: Mapped[str | None]
    tag_team: Mapped[str | None]
    tag_env: Mapped[str | None]
    total_usage_amount: Mapped[Money | None]
    total_cost: Mapped[Money]
    resource_count: Mapped[int | None]
    line_item_count: Mapped[int | None]
