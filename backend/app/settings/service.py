"""공용 설정 (담당 해원)."""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.common.schemas import ApiModel
from app.settings import repository


class Settings(ApiModel):
    id: int
    caution_rate: Decimal
    warning_rate: Decimal
    caution_share: Decimal
    warning_share: Decimal
    cost_limit: Decimal | None
    group_cautions: bool
    notify_hour: int
    due_days: int
    remind_days: int


def get_settings(db: Session) -> Settings:
    """지금 공용 설정. id 는 detection_runs.settings_id 에 넣는다."""
    return Settings.model_validate(repository.find_latest(db))
