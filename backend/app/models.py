"""모든 표를 한 번에 불러온다. 새 models.py 를 만들면 여기에 더한다."""

from app.ai import models as ai
from app.auth import models as auth
from app.cases import models as cases
from app.clock import models as clock
from app.common.db import Base
from app.costs import models as costs
from app.data import models as data
from app.detection import models as detection
from app.notices import models as notices
from app.reports import models as reports
from app.requests import models as requests
from app.settings import models as settings

__all__ = [
    "Base",
    "ai",
    "auth",
    "cases",
    "clock",
    "costs",
    "data",
    "detection",
    "notices",
    "reports",
    "requests",
    "settings",
]
