"""표를 바꾸는 이력을 DB 에 적용한다. 주소는 환경변수 DATABASE_URL 에서 읽는다."""

from alembic import context

from app.common.db import get_engine
from app.models import Base


def run(connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


# 테스트는 자기 연결을 넘겨준다
given = context.config.attributes.get("connection")
if given is not None:
    run(given)
else:
    with get_engine().connect() as connection:
        run(connection)
