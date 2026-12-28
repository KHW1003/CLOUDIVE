from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, joinedload

from app.auth.models import User, UserSession


def find_user_by_token(db: Session, token_hash: str, now: datetime) -> User | None:
    return db.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(UserSession.token_hash == token_hash, UserSession.expires_at > now)
        .options(joinedload(User.team))
    )


def find_first_user(db: Session, role: str) -> User | None:
    return db.scalar(select(User).where(User.role == role).order_by(User.id).limit(1))


def add_session(db: Session, user_id: int, token_hash: str, expires_at: datetime) -> None:
    db.add(UserSession(user_id=user_id, token_hash=token_hash, expires_at=expires_at))
    db.flush()


def delete_session(db: Session, token_hash: str) -> None:
    db.execute(delete(UserSession).where(UserSession.token_hash == token_hash))
