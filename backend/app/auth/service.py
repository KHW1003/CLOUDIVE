import secrets
from datetime import UTC, datetime, timedelta

from argon2 import PasswordHasher
from sqlalchemy.orm import Session

from app.auth import repository
from app.auth.models import User
from app.common.security import SESSION_HOURS, hash_token

hasher = PasswordHasher()


def start_session(db: Session, user: User) -> str:
    """로그인 상태를 만들고 쿠키에 넣을 값을 돌려준다. DB 에는 바꾼 값만 저장한다."""
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(UTC) + timedelta(hours=SESSION_HOURS)
    repository.add_session(db, user.id, hash_token(token), expires_at)
    return token


def end_session(db: Session, token: str) -> None:
    repository.delete_session(db, hash_token(token))
