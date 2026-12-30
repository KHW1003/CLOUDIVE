"""알림 API 가 주는 값 (API 설계서 3.2, 4.9)."""

from datetime import date

from app.common.codes import NoticeKind
from app.common.schemas import ApiModel


class NoticeOut(ApiModel):
    id: int
    kind: NoticeKind
    text: str
    # 무엇에 대한 알림인지. 건 하나에 대한 것이 아니면 null
    about: str | None
    base_date: date
    is_read: bool
    # 누르면 가는 화면의 주소
    link: str


class UnreadOut(ApiModel):
    count: int
