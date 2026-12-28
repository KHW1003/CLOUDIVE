"""계정 API (담당 채은). 남은 것: POST /auth/login, GET /teams"""

from typing import Annotated

from fastapi import APIRouter, Cookie, Response

from app.auth import repository, service
from app.auth.schemas import AppOut, DevLoginIn, MeOut, UserOut
from app.clock.repository import find_app_state
from app.common.config import get_config
from app.common.db import DbSession
from app.common.errors import ApiError
from app.common.security import SESSION_COOKIE, SESSION_HOURS, CurrentUser

# 로그인하지 않아도 부를 수 있는 API 는 public_router 에만 넣는다
public_router = APIRouter(tags=["계정"])
router = APIRouter(tags=["계정"])
dev_router = APIRouter(prefix="/dev", tags=["개발용"])


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_HOURS * 3600,
        httponly=True,
        secure=get_config().is_prod,
        samesite="lax",
    )


@router.get("/me")
def read_me(user: CurrentUser, db: DbSession) -> MeOut:
    state = find_app_state(db)
    return MeOut(
        user=UserOut.model_validate(user),
        app=AppOut(
            data_kind=state.data_kind if state else None,
            base_date=state.base_date if state else None,
            is_last_date=state is not None and state.base_date == state.last_date,
            llm_enabled=get_config().llm_enabled,
        ),
    )


@router.post("/auth/logout", status_code=204)
def logout(
    response: Response,
    db: DbSession,
    token: Annotated[str, Cookie(alias=SESSION_COOKIE, include_in_schema=False)],
) -> None:
    service.end_session(db, token)
    db.commit()
    response.delete_cookie(SESSION_COOKIE)


@dev_router.post("/login", status_code=204)
def dev_login(body: DevLoginIn, response: Response, db: DbSession) -> None:
    """역할만 골라 들어가는 임시 로그인. 배포한 서버에는 이 주소가 없다."""
    user = repository.find_first_user(db, body.role)
    if user is None:
        raise ApiError("not_found", "개발용 계정이 없습니다. seed-dev 명령을 먼저 실행해 주십시오.")
    set_session_cookie(response, service.start_session(db, user))
    db.commit()
