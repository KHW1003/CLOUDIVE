"""DB 연결과 모든 표의 바탕. 저장을 끝내는 commit 은 router 에서만 한다."""

from collections.abc import Iterator
from datetime import datetime
from decimal import Decimal
from functools import lru_cache
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    Engine,
    ForeignKey,
    Identity,
    MetaData,
    Numeric,
    Text,
    create_engine,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from app.common.config import get_config

NAMING = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s",
    "pk": "pk_%(table_name)s",
}

# 비용과 사용량, 비율 (DB 설계서 2장)
Money = Annotated[Decimal, mapped_column(Numeric(20, 6))]
Rate = Annotated[Decimal, mapped_column(Numeric(9, 4))]
CreatedAt = Annotated[datetime, mapped_column(server_default=func.now())]


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)
    type_annotation_map = {
        str: Text,
        datetime: DateTime(timezone=True),
        dict[str, Any]: JSONB,
        list[Any]: JSONB,
    }

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True, sort_order=-1)


def link(target: str, **options: Any) -> Any:
    """다른 표를 가리키는 컬럼. 예: team_id = link("teams.id")"""
    return mapped_column(BigInteger, ForeignKey(target), **options)


def one_of(column: str, values: Any) -> CheckConstraint:
    """정해진 값만 들어가게 DB 가 검사한다."""
    allowed = ", ".join(f"'{value}'" for value in values)
    return CheckConstraint(f"{column} IN ({allowed})", name=column)


@lru_cache
def get_engine() -> Engine:
    # hide_parameters: 오류 기록에 원본 값이 남지 않게 한다
    return create_engine(
        get_config().database_url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )


def get_db() -> Iterator[Session]:
    with Session(get_engine()) as db:
        yield db


DbSession = Annotated[Session, Depends(get_db)]
