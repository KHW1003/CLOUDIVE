from datetime import date

from pydantic import Field

from app.common.codes import DataKind, Role, Theme
from app.common.schemas import ApiModel, NamedRef


class UserOut(ApiModel):
    id: int
    name: str
    role: Role
    team: NamedRef | None
    theme: Theme


class AppOut(ApiModel):
    """위쪽 표시에 쓰는 값. 아직 적재한 데이터가 없으면 data_kind 와 base_date 가 null 이다."""

    data_kind: DataKind | None
    base_date: date | None
    is_last_date: bool
    llm_enabled: bool


class MeOut(ApiModel):
    user: UserOut
    app: AppOut


class LoginIn(ApiModel):
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=200)


class TeamsOut(ApiModel):
    items: list[NamedRef]
    total: int


class DevLoginIn(ApiModel):
    role: Role
