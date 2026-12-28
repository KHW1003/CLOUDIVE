"""알림 표 (담당 세환)."""

from datetime import date, datetime

from sqlalchemy import Index, UniqueConstraint
from sqlalchemy.orm import Mapped

from app.common.codes import NoticeKind
from app.common.db import Base, CreatedAt, link, one_of


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        # 같은 알림은 한 번만 간다 (RQ-ALERT-02, 08)
        UniqueConstraint("user_id", "dedupe_key"),
        one_of("kind", NoticeKind),
        Index(None, "user_id", "read_at"),
    )

    user_id: Mapped[int] = link("users.id")
    kind: Mapped[str]
    case_id: Mapped[int | None] = link("cases.id")
    message: Mapped[str]
    dedupe_key: Mapped[str]
    base_date: Mapped[date]
    visible_at: Mapped[datetime]
    read_at: Mapped[datetime | None]
    created_at: Mapped[CreatedAt]
