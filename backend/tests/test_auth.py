"""로그인과 팀 목록 (담당 채은)."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.auth.service import hasher
from app.common.codes import Role

EMAIL = "writer@example.com"
PASSWORD = "for-test-only"


@pytest.fixture
def user(client: TestClient, db: Session) -> User:
    user = db.scalars(select(User).where(User.email == EMAIL)).one()
    user.password_hash = hasher.hash(PASSWORD)
    db.commit()
    return user


def try_login(client: TestClient, password: str = PASSWORD, email: str = EMAIL) -> Response:
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_login_with_password(client: TestClient, user: User) -> None:
    # 이메일의 대문자와 앞뒤 빈칸은 봐준다
    response = try_login(client, email=" Writer@Example.com ")
    assert response.status_code == 204
    assert "httponly" in response.headers["set-cookie"].lower()
    assert client.get("/api/me").json()["user"]["id"] == user.id


@pytest.mark.parametrize(
    ("email", "password"), [(EMAIL, "wrong"), ("nobody@example.com", PASSWORD)]
)
def test_wrong_login_gives_same_answer(
    client: TestClient, user: User, email: str, password: str
) -> None:
    response = try_login(client, password, email)
    assert (response.status_code, response.json()["code"]) == (401, "login_failed")
    assert client.get("/api/me").status_code == 401


def test_lock_after_five_fails(client: TestClient, user: User, db: Session) -> None:
    codes = [try_login(client, "wrong").json()["code"] for _ in range(5)]
    assert codes == ["login_failed"] * 4 + ["login_locked"]
    # 잠긴 동안에는 맞는 비밀번호도 막는다
    assert try_login(client).status_code == 429

    user.locked_until = datetime.now(UTC) - timedelta(seconds=1)
    db.commit()
    # 5분이 지나면 처음부터 다시 센다
    assert try_login(client, "wrong").json()["code"] == "login_failed"
    assert user.failed_count == 1
    assert try_login(client).status_code == 204
    assert (user.failed_count, user.locked_until) == (0, None)


def test_success_resets_count(client: TestClient, user: User) -> None:
    for _ in range(4):
        try_login(client, "wrong")
    assert try_login(client).status_code == 204
    assert user.failed_count == 0


def test_empty_login_is_rejected(client: TestClient) -> None:
    response = client.post("/api/auth/login", json={"email": "", "password": ""})
    assert response.status_code == 422
    assert [item["field"] for item in response.json()["fields"]] == ["email", "password"]


@pytest.mark.parametrize("role", list(Role))
def test_teams(login, db: Session, role: Role) -> None:
    db.add(Team(code="chat", name="가채팅팀"))
    db.commit()
    body = login(role).get("/api/teams").json()
    assert [team["name"] for team in body["items"]] == ["가채팅팀", "결제팀"]
    assert body["total"] == 2
    assert set(body["items"][0]) == {"id", "name"}
