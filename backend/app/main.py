"""서버를 만드는 곳. 새 폴더의 router 는 FEATURES 에 더한다."""

from fastapi import APIRouter, Depends, FastAPI

from app import models  # noqa: F401  표를 모두 불러온다
from app.ai.router import router as ai
from app.auth.router import dev_router
from app.auth.router import public_router as auth_public
from app.auth.router import router as auth
from app.cases.router import router as cases
from app.clock.router import public_router as health
from app.clock.router import router as clock
from app.common.config import Config, get_config
from app.common.errors import Problem, add_error_handlers
from app.common.security import add_origin_check, current_user
from app.costs.router import router as costs
from app.data.router import router as data
from app.notices.router import router as notices
from app.reports.router import router as reports
from app.requests.router import router as requests
from app.settings.router import router as settings
from app.tags.router import router as tags

PUBLIC = (auth_public, health)
FEATURES = (auth, ai, cases, clock, costs, data, notices, reports, requests, settings, tags)


def create_app(config: Config | None = None) -> FastAPI:
    config = config or get_config()
    # /docs 는 개발할 때만 켠다
    docs = {"docs_url": None, "redoc_url": None, "openapi_url": None} if config.is_prod else {}
    app = FastAPI(title="CLOUDIVE API", version="0.1.0", **docs)
    add_error_handlers(app)
    add_origin_check(app, config)

    problems = {422: {"model": Problem}, "default": {"model": Problem}}
    public = APIRouter(prefix="/api", responses=problems)
    for router in PUBLIC:
        public.include_router(router)
    if not config.is_prod:
        public.include_router(dev_router)

    # FEATURES 의 API 는 모두 로그인이 있어야 한다. 역할은 API 마다 require_role 로 확인한다
    private = APIRouter(prefix="/api", responses=problems, dependencies=[Depends(current_user)])
    for router in FEATURES:
        private.include_router(router)

    app.include_router(public)
    app.include_router(private)
    return app
