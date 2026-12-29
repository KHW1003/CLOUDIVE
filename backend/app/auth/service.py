import secrets
from datetime import UTC, datetime, timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from sqlalchemy.orm import Session

from app.auth import repository
from app.auth.models import User
from app.common.errors import ApiError
from app.common.security import SESSION_HOURS, hash_token

MAX_FAILS = 5
LOCK_TIME = timedelta(minutes=5)

hasher = PasswordHasher()
# 없는 이메일도 똑같이 계산해서, 걸린 시간으로 계정이 있는지 알 수 없게 한다
NO_USER_HASH = hasher.hash(secrets.token_urlsafe(32))


def check_login(db: Session, email: str, password: str) -> User:
    """이메일과 비밀번호가 맞으면 계정을 돌려준다 (RQ-AUTH-01).

    틀리면 횟수를 남기고 오류를 낸다. 오류가 나도 부르는 쪽에서 commit 해야 횟수가 남는다.
    """
    user = repository.lock_user_by_email(db, email.strip().lower())
    if user is None:
        _is_right(NO_USER_HASH, password)
        raise ApiError("login_failed")

    now = datetime.now(UTC)
    if user.locked_until is not None:
        if user.locked_until > now:
            raise ApiError("login_locked")
        # 5분이 지났으면 처음부터 다시 센다
        user.failed_count, user.locked_until = 0, None

    if _is_right(user.password_hash, password):
        user.failed_count = 0
        return user

    user.failed_count += 1
    if user.failed_count >= MAX_FAILS:
        user.locked_until = now + LOCK_TIME
        raise ApiError("login_locked")
    raise ApiError("login_failed")


def _is_right(password_hash: str, password: str) -> bool:
    try:
        return hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def start_session(db: Session, user: User) -> str:
    """로그인 상태를 만들고 쿠키에 넣을 값을 돌려준다. DB 에는 바꾼 값만 저장한다."""
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(UTC) + timedelta(hours=SESSION_HOURS)
    repository.add_session(db, user.id, hash_token(token), expires_at)
    return token


def end_session(db: Session, token: str) -> None:
    repository.delete_session(db, hash_token(token))
