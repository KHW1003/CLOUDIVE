"""월간 보고서 API (담당 목산). 만들 것: /reports/{month}, /reports/{month}/summary"""

from fastapi import APIRouter

router = APIRouter(tags=["월간 보고서"])
