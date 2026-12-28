"""계정 표 (담당 채은)."""

from datetime import datetime

from sqlalchemy import CheckConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.common.codes import Role, Theme
from app.common.db import Base, CreatedAt, link, one_of


class Team(Base):
    __tablename__ = "teams"

    code: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        one_of("role", Role),
        one_of("theme", Theme),
        CheckConstraint("email = lower(email)", name="email_lower"),
        # 받는 팀만 소속 팀이 있다
        CheckConstraint("(role = 'receiver') = (team_id IS NOT NULL)", name="receiver_team"),
    )

    email: Mapped[str] = mapped_column(unique=True)
    password_hash: Mapped[str]
    name: Mapped[str]
    role: Mapped[str]
    team_id: Mapped[int | None] = link("teams.id")
    theme: Mapped[str] = mapped_column(server_default=Theme.SYSTEM)
    failed_count: Mapped[int] = mapped_column(server_default="0")
    locked_until: Mapped[datetime | None]
    created_at: Mapped[CreatedAt]

    team: Mapped[Team | None] = relationship()


class UserSession(Base):
    __tablename__ = "user_sessions"

    user_id: Mapped[int] = link("users.id", index=True)
    token_hash: Mapped[str] = mapped_column(unique=True)
    expires_at: Mapped[datetime]
    created_at: Mapped[CreatedAt]
