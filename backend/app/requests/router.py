"""요청서 API (담당 채은). 만들 것: API 설계서 3.4의 나머지와 /cases/{id}/events"""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth.models import User
from app.common.codes import Role
from app.common.db import DbSession
from app.common.security import CurrentUser, require_role
from app.requests import service
from app.requests.schemas import RequestOut, SaveIn, VersionIn, WriteOut

router = APIRouter(tags=["요청서"])

Writer = Annotated[User, Depends(require_role(Role.WRITER))]


@router.post("/cases/{case_id}/requests")
def write_request(case_id: int, body: VersionIn, user: Writer, db: DbSession) -> WriteOut:
    written = service.write_request(db, case_id, user, body.version)
    db.commit()
    return written


@router.get("/requests/{request_id}")
def read_request(request_id: int, user: CurrentUser, db: DbSession) -> RequestOut:
    return service.read_request(db, service.find_visible_request(db, request_id, user), user)


@router.post("/requests/{request_id}/versions")
def save_request(request_id: int, body: SaveIn, user: Writer, db: DbSession) -> RequestOut:
    request = service.find_open_request(db, request_id, user)
    service.save_request(db, request, user, body)
    db.commit()
    return service.read_request(db, request, user)


@router.post("/requests/{request_id}/submit")
def submit_request(request_id: int, body: VersionIn, user: Writer, db: DbSession) -> RequestOut:
    request = service.find_open_request(db, request_id, user)
    service.submit_request(db, request, user, body.version)
    db.commit()
    return service.read_request(db, request, user)
