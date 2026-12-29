"""모델 테스트에 쓰는 비용. 이름과 값은 모두 지어낸 것이다."""

import csv
from datetime import date, timedelta
from pathlib import Path

import numpy as np

from app.detection.windows import Costs

START = date(2026, 1, 1)
DAYS = 150
SERVICES = ["Compute", "Storage", "Database"]
TEAMS = ["pay", "search", "chat", "data"]


def make_daily(projects: int = 4, days: int = DAYS) -> dict[tuple[str, str], dict[date, float]]:
    """평일과 주말이 다르고 월말에 늘어나는 조합들. 마지막 조합은 사흘에 한 번만 쓴다."""
    rng = np.random.default_rng(7)
    dates = [START + timedelta(days=n) for n in range(days)]
    daily = {}
    for number in range(projects):
        for service in SERVICES:
            level = rng.uniform(20, 400)
            daily[f"proj-{number}", service] = {
                day: round(
                    level
                    * (0.7 if day.weekday() >= 5 else 1.0)
                    * (1.3 if day.day >= 28 else 1.0)
                    * rng.normal(1, 0.05),
                    4,
                )
                for day in dates
            }
    last = f"proj-{projects - 1}", SERVICES[-1]
    daily[last] = {day: cost for n, (day, cost) in enumerate(daily[last].items()) if n % 3 == 0}
    return daily


def add_jump(daily: dict, pair: tuple[str, str], start: int, days: int, times: float) -> None:
    for n in range(start, start + days):
        day = START + timedelta(days=n)
        daily[pair][day] = daily[pair].get(day, 0) * times


def make_costs(**size: int) -> Costs:
    return Costs.build(make_daily(**size))


def write_rows(path: Path, rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, rows[0])
        writer.writeheader()
        writer.writerows(rows)


def write_mart(path: Path, daily: dict) -> None:
    write_rows(
        path,
        [
            {
                "usage_date": day.isoformat(),
                "account_id": "acct-fake",
                "project_id": project_id,
                "service": service,
                "total_cost": cost,
            }
            for (project_id, service), costs in daily.items()
            for day, cost in costs.items()
        ],
    )


def make_line_rows(projects: int = 8, resources: int = 40) -> list[dict]:
    """프로젝트마다 주로 쓰는 팀이 있고 Database 는 다른 팀이 쓴다. 넷에 하나는 태그가 없다."""
    rng = np.random.default_rng(3)
    rows = []
    for project in range(projects):
        for number in range(resources):
            service = SERVICES[number % 3]
            team = TEAMS[(project + (service == "Database")) % len(TEAMS)]
            is_tagged = rng.random() > 0.25
            rows.append(
                {
                    "line_item_id": f"line-{project}-{number}",
                    "usage_date": START.isoformat(),
                    "account_id": "acct-fake",
                    "project_id": f"proj-{project}",
                    "service": service,
                    "sku": f"{service}-{number % 2}",
                    "region": ["seoul", "tokyo"][number % 2],
                    "usage_amount": 1,
                    "cost": round(rng.uniform(1, 90), 2),
                    "resource_id": f"res-{project}-{number}",
                    "tag_team": team if is_tagged else "",
                    "tag_env": ["prod", "dev"][number % 2] if is_tagged else "",
                }
            )
    return rows
