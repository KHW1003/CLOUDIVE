"""모든 API 가 같은 모양의 오류를 돌려준다 (API 설계서 2.2)."""

import logging
from collections.abc import Sequence

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

logger = logging.getLogger(__name__)

ERRORS: dict[str, tuple[int, str]] = {
    "login_failed": (401, "이메일 또는 비밀번호가 맞지 않습니다."),
    "login_required": (401, "로그인 시간이 지났습니다. 다시 로그인해 주십시오."),
    "login_locked": (429, "5분 뒤에 다시 시도해 주십시오."),
    "forbidden": (403, "이 화면을 볼 권한이 없습니다."),
    "own_request": (403, "직접 쓴 요청서는 승인할 수 없습니다."),
    "not_found": (404, "삭제되었거나 없는 항목입니다."),
    "already_handled": (409, "이미 처리된 요청서입니다."),
    "last_date": (409, "데이터의 마지막 날입니다."),
    "busy": (409, "이미 실행하고 있습니다. 잠시 기다려 주십시오."),
    "invalid_input": (422, "입력한 값을 확인해 주십시오."),
    "detection_failed": (500, "탐지에 실패해 기준일을 넘기지 않았습니다."),
    "server_error": (500, "잠시 문제가 생겼습니다. 다시 시도해 주십시오."),
    "llm_failed": (503, "AI 응답을 받지 못했습니다. 다시 시도해 주십시오."),
    "llm_disabled": (503, "AI를 사용하지 않는 상태입니다."),
}

FIELD_MESSAGES = {
    "missing": "꼭 입력해야 합니다.",
    "string_too_short": "{min_length}자 이상 입력해 주십시오.",
    "string_too_long": "{max_length}자까지 입력할 수 있습니다.",
    "greater_than": "{gt}보다 커야 합니다.",
    "greater_than_equal": "{ge} 이상이어야 합니다.",
    "less_than": "{lt}보다 작아야 합니다.",
    "less_than_equal": "{le} 이하여야 합니다.",
}


class FieldProblem(BaseModel):
    field: str
    message: str


class Problem(BaseModel):
    status: int
    code: str
    detail: str
    fields: list[FieldProblem] = []


class ApiError(Exception):
    """업무 규칙에 걸렸을 때 쓴다. 예: raise ApiError("not_found")"""

    def __init__(
        self, code: str, detail: str | None = None, fields: Sequence[FieldProblem] = ()
    ) -> None:
        self.status, default = ERRORS[code]
        self.code = code
        self.detail = detail or default
        self.fields = list(fields)
        super().__init__(code)


def problem_response(error: ApiError, status: int | None = None) -> JSONResponse:
    body = Problem(
        status=status or error.status, code=error.code, detail=error.detail, fields=error.fields
    )
    return JSONResponse(
        body.model_dump(), status_code=body.status, media_type="application/problem+json"
    )


def _field_problem(error: dict) -> FieldProblem:
    # 첫 칸은 body, query 같은 위치라서 뺀다
    field = ".".join(str(part) for part in error["loc"][1:]) or str(error["loc"][0])
    message = FIELD_MESSAGES.get(error["type"], "값을 확인해 주십시오.")
    return FieldProblem(field=field, message=message.format(**error.get("ctx", {})))


def add_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def on_api_error(_: Request, error: ApiError) -> JSONResponse:
        return problem_response(error)

    @app.exception_handler(RequestValidationError)
    async def on_invalid(_: Request, error: RequestValidationError) -> JSONResponse:
        fields = [_field_problem(item) for item in error.errors()]
        return problem_response(ApiError("invalid_input", fields=fields))

    @app.exception_handler(HTTPException)
    async def on_http(_: Request, error: HTTPException) -> JSONResponse:
        code = {401: "login_required", 403: "forbidden", 404: "not_found"}.get(error.status_code)
        return problem_response(ApiError(code or "server_error"), status=error.status_code)

    @app.exception_handler(Exception)
    async def on_crash(request: Request, error: Exception) -> JSONResponse:
        logger.error("%s %s: %s", request.method, request.url.path, type(error).__name__)
        return problem_response(ApiError("server_error"))
