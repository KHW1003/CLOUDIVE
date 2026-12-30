"""상위 20건을 사람이 판정하는 화면 (docs/08 2장). 해원의 PC 에서만 연다.

화면에는 서비스 이름과 비율만 넣는다. 프로젝트, 계정, 리소스의 이름과 실제 금액은 넣지 않는다.
"""

import json
import random
import secrets
from pathlib import Path

import numpy as np

from app.detection.windows import Costs, Windows, week_level
from app.scoring.answers import write_json
from app.scoring.scores import growth_share

SHOWN_DAYS = 91
# 같은 조합에서 최근 7일이 겹치면 같은 건으로 본다
SAME_DAYS = 6
TEMPLATE = Path(__file__).with_name("judging.html")


def merge(tops: dict[str, Windows]) -> list[tuple[int, int, list[str]]]:
    """모델마다 고른 건을 모아 겹치는 것을 하나로 합친다. 줄, 칸, 고른 모델을 돌려준다."""
    items: list[tuple[int, int, list[str]]] = []
    for name, windows in tops.items():
        for row, day in zip(windows.rows.tolist(), windows.days.tolist(), strict=True):
            for other_row, other_day, names in items:
                if row == other_row and abs(day - other_day) <= SAME_DAYS:
                    if name not in names:
                        names.append(name)
                    break
            else:
                items.append((row, day, [name]))
    return items


def make_page(costs: Costs, windows: Windows, tops: dict[str, Windows], folder: Path) -> int:
    """판정 화면과, 번호마다 고른 모델을 적은 파일을 따로 저장하고 건수를 돌려준다."""
    items = merge(tops)
    random.SystemRandom().shuffle(items)
    share = growth_share(costs, windows)
    cases, key = [], {}
    for number, (row, day, names) in enumerate(items, start=1):
        one = Windows(np.array([row]), np.array([day]))
        level = week_level(costs, one)[0]
        start = max(day - SHOWN_DAYS + 1, int(costs.first[row]))
        bars = costs.values[row, start : day + 1] * 700 / level
        cases.append(
            {
                "number": str(number),
                "service": costs.pairs[row][1],
                "start": costs.date_of(start).isoformat(),
                "bars": [round(float(bar)) for bar in bars],
                "rate": round(float(costs.recent(one)[0] / level - 1) * 100),
                "share": round(
                    float(share[(windows.rows == row) & (windows.days == day)][0]) * 100
                ),
            }
        )
        key[str(number)] = names
    # 서비스 이름에 태그 모양이 있어도 화면의 코드로 읽히지 않게 한다
    data = json.dumps(cases, ensure_ascii=False).replace("<", "\\u003c")
    folder.mkdir(parents=True, exist_ok=True)
    # 화면을 다시 만들면 번호가 달라진다. 앞의 화면에서 한 판정이 섞이지 않게 표시를 남긴다
    mark = secrets.token_hex(8)
    page = TEMPLATE.read_text(encoding="utf-8").replace("/*CASES*/[]", data)
    (folder / "judging.html").write_text(page.replace("PAGE_MARK", mark), encoding="utf-8")
    write_json(folder / "key.json", {"page": mark, "models": key})
    return len(cases)
