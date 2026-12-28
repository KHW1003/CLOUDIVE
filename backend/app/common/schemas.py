"""API 가 주고받는 값의 공통 모양 (API 설계서 2.1)."""

from decimal import Decimal
from typing import Annotated

from fastapi import Depends, Query
from pydantic import BaseModel, ConfigDict, PlainSerializer

CostNumber = Annotated[
    Decimal, PlainSerializer(lambda value: round(float(value), 2), return_type=float)
]
RateNumber = Annotated[
    Decimal, PlainSerializer(lambda value: round(float(value), 4), return_type=float)
]


class ApiModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class NamedRef(ApiModel):
    """이름과 번호만 필요한 곳. 예: 팀, 작성자"""

    id: int
    name: str


class Page[Item](ApiModel):
    items: list[Item]
    total: int
    page: int
    size: int


class PageParams(BaseModel):
    page: int
    size: int

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.size


def page_params(
    page: Annotated[int, Query(ge=1)] = 1, size: Annotated[int, Query(ge=1, le=100)] = 20
) -> PageParams:
    return PageParams(page=page, size=size)


Paging = Annotated[PageParams, Depends(page_params)]
