from sqlalchemy import select
from sqlalchemy.orm import Session

from app.settings.models import SettingsVersion


def find_latest(db: Session) -> SettingsVersion:
    """가장 마지막 줄이 지금 설정이다. 처음 값은 DB 이력 0001 이 넣는다."""
    return db.scalars(select(SettingsVersion).order_by(SettingsVersion.id.desc()).limit(1)).one()
