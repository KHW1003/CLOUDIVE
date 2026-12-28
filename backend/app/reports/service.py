"""월간 보고서 (담당 목산)."""

from datetime import date

from app.common.stub import not_ready


def make_monthly_summary(month: date) -> None:
    """그 달의 AI 요약을 새로 쓴다. 실패하면 이전 요약을 그대로 둔다 (F-20-08, 2단계)."""
    not_ready("목산", "make_monthly_summary")
