"""가상 데이터와 적재 (담당 목산)."""

from sqlalchemy.orm import Session

from app.common.stub import not_ready


def make_sample() -> None:
    """가상 데이터 파일을 만든다 (F-20-01)."""
    not_ready("목산", "make_sample")


def load_data(db: Session) -> None:
    """점검하고 적재한다 (F-20-01). 화면과 기록에는 줄 수만 남기고 값은 남기지 않는다."""
    not_ready("목산", "load_data")
