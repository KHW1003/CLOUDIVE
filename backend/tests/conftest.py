"""테스트는 이름이 _test 로 끝나는 DB 에서만 돈다. 테스트마다 바꾼 것은 모두 되돌린다."""

import os
from collections.abc import Iterator
from pathlib import Path

import pytest

TEST_DB = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://app:app@127.0.0.1:5432/cost_test"
)
os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = TEST_DB
os.environ["LLM_ENABLED"] = "false"

from alembic import command  # noqa: E402
from alembic.config import Config as AlembicConfig  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import Connection, text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.cli import seed_dev  # noqa: E402
from app.common.codes import Role  # noqa: E402
from app.common.db import get_db, get_engine  # noqa: E402
from app.main import create_app  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session")
def connection() -> Iterator[Connection]:
    engine = get_engine()
    # 다른 DB 를 실수로 비우지 않게 한다
    assert (engine.url.database or "").endswith("_test"), "DB 이름이 _test 로 끝나야 합니다."
    with engine.connect() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        conn.commit()
        alembic = AlembicConfig(BACKEND / "alembic.ini")
        alembic.attributes["connection"] = conn
        command.upgrade(alembic, "head")
        conn.commit()
        yield conn


@pytest.fixture
def db(connection: Connection) -> Iterator[Session]:
    outer = connection.begin()
    with Session(connection, join_transaction_mode="create_savepoint") as session:
        yield session
    outer.rollback()


@pytest.fixture
def client(db: Session) -> TestClient:
    seed_dev(db)
    db.commit()
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db
    return TestClient(app)


@pytest.fixture
def login(client: TestClient):
    """쓰는 법: login(Role.WRITER).get("/api/me")"""

    def run(role: Role) -> TestClient:
        assert client.post("/api/dev/login", json={"role": role}).status_code == 204
        return client

    return run
