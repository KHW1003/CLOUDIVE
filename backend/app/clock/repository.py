from sqlalchemy.orm import Session

from app.clock.models import AppState


def find_app_state(db: Session) -> AppState | None:
    return db.get(AppState, 1)
