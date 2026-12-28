"""태그 API (담당 목산, 태그 추천은 해원). 만들 것: /tags/compliance, /cases/{id}/tag-suggestions"""

from fastapi import APIRouter

router = APIRouter(tags=["태그"])
