"""로그인과 권한 확인. 모든 API 가 여기를 거친다 (API 설계서 2.3)."""

import hashlib
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Cookie, Depends, FastAPI, Request, Response

from app.auth import repository
from app.auth.models import User
from app.common.codes import Role
from app.common.config import Config
from app.common.db import DbSession
from app.common.errors import ApiError, problem_response

logger = logging.getLogger(__name__)

SESSION_COOKIE = "session"
SESSION_HOURS = 8


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_user(
    db: DbSession,
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE, include_in_schema=False)] = None,
) -> User:
    user = (
        repository.find_user_by_token(db, hash_token(token), datetime.now(UTC)) if token else None
    )
    if user is None:
        raise ApiError("login_required")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_role(*roles: Role) -> Callable[[User], User]:
    """쓰는 법: user: Annotated[User, Depends(require_role(Role.ADMIN))]"""

    def check(user: CurrentUser) -> User:
        if user.role not in roles:
            raise ApiError("forbidden")
        return user

    return check


def add_origin_check(app: FastAPI, config: Config) -> None:
    """값을 바꾸는 요청은 우리 서비스 주소에서 온 것만 받는다."""

    @app.middleware("http")
    async def check_origin(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            if config.app_origin:
                allowed = origin == config.app_origin.rstrip("/")
            else:
                # 개발할 때는 같은 주소인지만 본다. 테스트 도구는 origin 을 보내지 않는다
                allowed = origin is None or urlsplit(origin).netloc == request.headers.get("host")
            if not allowed:
                logger.warning("다른 주소에서 온 요청을 막음: %s", request.url.path)
                return problem_response(ApiError("forbidden"))
        return await call_next(request)
