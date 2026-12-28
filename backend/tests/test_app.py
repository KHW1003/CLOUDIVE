"""모든 API 에 공통인 약속 (API 설계서 2장)."""

from decimal import Decimal
from typing import Annotated

import pytest
from fastapi import Depends, Query
from fastapi.testclient import TestClient
from pydantic import TypeAdapter
from sqlalchemy.orm import Session

from app.common.codes import Role
from app.common.config import Config
from app.common.db import get_db
from app.common.schemas import CostNumber, RateNumber
from app.common.security import require_role
from app.main import create_app

# 로그인하지 않아도 되는 주소. 늘리려면 팀이 함께 정한다
PUBLIC_PATHS = {"/api/health", "/api/auth/login", "/api/dev/login"}


def test_health(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.json() == {"server": "ok", "database": "ok"}


def test_every_api_needs_login(client: TestClient) -> None:
    paths = client.app.openapi()["paths"]
    assert "/api/me" in paths
    for path, methods in paths.items():
        if path in PUBLIC_PATHS:
            continue
        for method in methods:
            url = path.replace("{month}", "2026-11")
            url = "/".join("1" if part.startswith("{") else part for part in url.split("/"))
            response = client.request(method, url)
            assert response.status_code == 401, f"{method} {path}"
            assert response.json()["code"] == "login_required"


def test_sensitive_ids_are_not_in_any_api(client: TestClient) -> None:
    schema = str(client.app.openapi())
    assert "account_id" not in schema
    assert "resource_id" not in schema


@pytest.mark.parametrize("role", list(Role))
def test_login_and_logout(login, role: Role) -> None:
    client = login(role)
    me = client.get("/api/me").json()
    assert me["user"]["role"] == role
    assert (me["user"]["team"] is not None) == (role == Role.RECEIVER)
    assert me["app"] == {
        "data_kind": "synthetic",
        "base_date": "2026-11-20",
        "is_last_date": False,
        "llm_enabled": False,
    }
    old = client.cookies["session"]
    assert client.post("/api/auth/logout").status_code == 204
    # 예전 쿠키를 다시 보내도 들어갈 수 없다
    client.cookies.set("session", old)
    assert client.get("/api/me").status_code == 401


def test_cookie_is_hidden_from_scripts(client: TestClient) -> None:
    cookie = client.post("/api/dev/login", json={"role": "writer"}).headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=lax" in cookie


def test_require_role(login) -> None:
    client = login(Role.WRITER)

    @client.app.get("/admin-only", dependencies=[Depends(require_role(Role.ADMIN))])
    def admin_only() -> None: ...

    response = client.get("/admin-only")
    assert (response.status_code, response.json()["code"]) == (403, "forbidden")


def test_error_shape(client: TestClient) -> None:
    @client.app.get("/days")
    def days(due_days: Annotated[int, Query(ge=1, le=30)]) -> None: ...

    @client.app.get("/crash")
    def crash() -> None:
        raise ValueError("secret-value")

    client = TestClient(client.app, raise_server_exceptions=False)
    assert client.get("/days?due_days=31").json() == {
        "status": 422,
        "code": "invalid_input",
        "detail": "입력한 값을 확인해 주십시오.",
        "fields": [{"field": "due_days", "message": "30 이하여야 합니다."}],
    }
    missing = client.get("/api/nothing")
    assert (missing.status_code, missing.json()["code"]) == (404, "not_found")
    crashed = client.get("/crash")
    assert (crashed.status_code, crashed.json()["code"]) == (500, "server_error")
    assert "secret-value" not in crashed.text


def test_numbers_are_sent_as_numbers() -> None:
    cost, rate = TypeAdapter(CostNumber), TypeAdapter(RateNumber)
    assert cost.dump_python(Decimal("1284.126000"), mode="json") == 1284.13
    assert rate.dump_python(Decimal("0.6010"), mode="json") == 0.601


def test_requests_from_other_sites_are_blocked(client: TestClient) -> None:
    body = {"role": "writer"}
    other = client.post("/api/dev/login", json=body, headers={"origin": "https://bad.example"})
    same = client.post("/api/dev/login", json=body, headers={"origin": "http://testserver"})
    assert (other.status_code, same.status_code) == (403, 204)


def test_production_server(db: Session) -> None:
    app = create_app(Config(app_env="prod", app_origin="https://cost.example"))
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, headers={"origin": "https://cost.example"})
    assert client.post("/api/dev/login", json={"role": "admin"}).status_code == 404
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404
    assert client.get("/api/health").status_code == 200
    # 주소를 알 수 없는 변경 요청도 막는다
    assert TestClient(app).post("/api/auth/logout").status_code == 403


def test_production_needs_origin() -> None:
    with pytest.raises(ValueError, match="APP_ORIGIN"):
        Config(app_env="prod", app_origin=None)
