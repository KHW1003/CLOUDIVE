"""공용 설정 (담당 해원). 고치지 않고 새 줄을 넣는다. 마지막 줄이 지금 설정이다."""

from sqlalchemy import CheckConstraint
from sqlalchemy.orm import Mapped

from app.common.db import Base, CreatedAt, Money, Rate, link, one_of


class SettingsVersion(Base):
    __tablename__ = "settings_versions"
    # 범위는 요구사항 명세서 9.3
    __table_args__ = (
        CheckConstraint("caution_rate BETWEEN 0.10 AND 3.00", name="caution_rate"),
        CheckConstraint(
            "warning_rate > caution_rate AND warning_rate <= 5.00", name="warning_rate"
        ),
        CheckConstraint("caution_share BETWEEN 0 AND 1", name="caution_share"),
        CheckConstraint("warning_share BETWEEN caution_share AND 1", name="warning_share"),
        CheckConstraint("cost_limit >= 0", name="cost_limit"),
        CheckConstraint("notify_hour BETWEEN 0 AND 23", name="notify_hour"),
        CheckConstraint("due_days BETWEEN 1 AND 30", name="due_days"),
        CheckConstraint("remind_days BETWEEN 1 AND 7", name="remind_days"),
        one_of("change_kind", ("initial", "edit", "reset")),
    )

    caution_rate: Mapped[Rate]
    warning_rate: Mapped[Rate]
    caution_share: Mapped[Rate]
    warning_share: Mapped[Rate]
    cost_limit: Mapped[Money | None]
    group_cautions: Mapped[bool]
    notify_hour: Mapped[int]
    due_days: Mapped[int]
    remind_days: Mapped[int]
    change_kind: Mapped[str]
    changed_by: Mapped[int | None] = link("users.id")
    created_at: Mapped[CreatedAt]
