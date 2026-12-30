from datetime import date

from app.common.schemas import ApiModel


class NextDayIn(ApiModel):
    # 화면이 보고 있던 기준일. 두 번 눌러도 이틀이 넘어가지 않게 한다
    base_date: date


class NextDayOut(ApiModel):
    base_date: date
    new_warnings: int
    new_cautions: int
    # 모델이 안 돼서 통계 기준을 썼다
    used_fallback: bool
