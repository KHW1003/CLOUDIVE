"""STAGE DUCK 을 운영하는 가상 회사의 비용 180일 (명세서 4.4). 값은 모두 지어낸 것이다.

제공 데이터의 평균, 분포, 비율은 참고하지 않았다. 금액은 공개된 클라우드 요금의 상식으로 정했다.
같은 SEED 면 언제 어디서 만들어도 똑같은 파일이 나온다.
"""

import csv
import hashlib
import json
from collections import defaultdict
from dataclasses import asdict, dataclass, replace
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from random import Random

SEED = 20261229
DAYS = 180
# 시연을 시작하는 날. 마지막 4주의 첫날이다. 아래 사건의 start 는 이날이 0 이다
START = date(2026, 11, 20)
FIRST = START - timedelta(days=DAYS - 28)
LAST = START + timedelta(days=27)

RAW_FILE = "billing_raw.csv"
MART_FILE = "cost_mart_daily.csv"
ANSWER_FILE = "answers.json"

SHARED = (
    "usage_date",
    "invoice_month",
    "account_id",
    "project_id",
    "service",
    "region",
    "tag_team",
    "tag_env",
)
RAW_COLUMNS = (*SHARED, "line_item_id", "sku", "resource_id", "usage_amount", "cost")
MART_COLUMNS = (*SHARED, "total_usage_amount", "total_cost", "resource_count", "line_item_count")

# sku: (하루 사용량, 단가). 서버와 DB 는 시간, 저장과 전송은 GB 이다
SKUS = {
    "vm-standard-4": (24, 280),
    "vm-highmem-8": (24, 620),
    "vm-gpu-1": (24, 2100),
    "db-standard-4": (24, 520),
    "db-highmem-8": (24, 1080),
    "ssd-disk": (2400, 5),
    "object-standard": (42000, 1),
    "egress": (260, 120),
}
# 월요일부터. 공연 예매가 몰리는 금요일과 토요일이 조금 높다
WEEK = (0.97, 0.96, 0.98, 1.0, 1.05, 1.06, 0.98)

SEOUL_A, SEOUL_G, SEOUL_M = "ap-northeast-2", "asia-northeast3", "koreacentral"


@dataclass(frozen=True)
class Line:
    """프로젝트 하나가 쓰는 같은 종류의 리소스 묶음."""

    project: str
    service: str
    sku: str
    count: int
    team: str
    region: str = SEOUL_A
    env: str = "prod"


@dataclass(frozen=True)
class Event:
    """일부러 심은 일. 정답 파일에 그대로 남는다. factor 는 비용이 몇 배가 되는지다."""

    cause: str
    project: str
    service: str
    start: int
    days: int
    factor: float = 1.0
    source: str = ""


LINES = (
    Line("stage-live", "Compute", "vm-standard-4", 20, "show"),
    Line("stage-live", "Network", "egress", 3, "show"),
    Line("stage-web", "Compute", "vm-standard-4", 16, "show"),
    Line("stage-web", "Network", "egress", 3, "show"),
    Line("ticket-queue", "Compute", "vm-standard-4", 14, "show"),
    Line("ticket-queue", "Database", "db-standard-4", 7, "show"),
    Line("chat-core", "Compute", "vm-standard-4", 15, "chat"),
    Line("chat-core", "Network", "egress", 3, "chat"),
    Line("chat-media", "Storage", "object-standard", 3, "chat", env=""),
    Line("chat-media", "Network", "egress", 2, "chat"),
    Line("pay-core", "Compute", "vm-standard-4", 13, "pay", SEOUL_M),
    Line("pay-core", "Database", "db-standard-4", 8, "pay", SEOUL_M),
    Line("pay-batch", "Compute", "vm-standard-4", 12, "pay", SEOUL_M),
    Line("pay-batch", "Storage", "ssd-disk", 6, "pay", SEOUL_M),
    Line("report-dw", "Compute", "vm-standard-4", 14, "data", SEOUL_G),
    Line("report-dw", "Database", "db-standard-4", 7, "data", SEOUL_G),
    Line("ml-train", "Compute", "vm-gpu-1", 2, "data", SEOUL_G, "dev"),
    Line("data-lake", "Storage", "object-standard", 3, "", SEOUL_G),
    Line("data-lake", "Compute", "vm-standard-4", 12, "", SEOUL_G),
    # 같은 프로젝트에 태그가 있는 비용. 확인 부서를 추천할 근거가 된다
    Line("data-lake", "Database", "db-standard-4", 4, "data", SEOUL_G),
    Line("infra-base", "Compute", "vm-standard-4", 15, "infra"),
    Line("infra-base", "Network", "egress", 3, "infra"),
    Line("infra-log", "Storage", "ssd-disk", 9, "infra", env=""),
    Line("backup-vault", "Storage", "ssd-disk", 8, "infra"),
    Line("shared-cdn", "Network", "egress", 2, "show"),
    Line("shared-cdn", "Network", "egress", 1, "chat"),
    Line("shared-cdn", "Network", "egress", 1, "infra"),
    # 아래 셋은 나중에 안 쓰게 된다
    Line("old-event", "Compute", "vm-standard-4", 11, "show"),
    Line("test-lab", "Compute", "vm-standard-4", 11, "infra", env="dev"),
    Line("pay-legacy", "Compute", "vm-standard-4", 10, "pay", SEOUL_M),
)

EVENTS = (
    # 시연에서 "다음 날"을 세 번 누르는 동안 (기능 명세서 2장). 날짜와 배수를 바꾸면 순서가 어긋난다
    # 첫째 날: 결제팀에 새 경고
    Event("new_resource", "pay-batch", "Compute", -2, 30, 1.95),
    # 둘째 날: 새 경고, 태그 없는 주의, 공연 행사. 행사는 이날 끝나 닫은 뒤 다시 걸리지 않는다
    Event("usage_up", "chat-core", "Network", 1, 14, 2.85),
    Event("no_team_tag", "data-lake", "Storage", 0, 14, 1.8),
    Event("normal_event", "stage-live", "Network", 0, 3, 1.8),
    # 시연이 이어지는 4주
    Event("pricier_sku", "report-dw", "Compute", 4, 14, 1.6),
    Event("moved", "ticket-queue", "Compute", 5, 23, 1.7, source="stage-web"),
    Event("not_enough", "infra-base", "Network", 7, 14, 1.8),
    Event("usage_up", "chat-media", "Storage", 8, 14, 1.7),
    Event("new_resource", "stage-live", "Compute", 9, 14, 1.7),
    Event("new_resource", "ml-train", "Compute", 12, 16, 2.0),
    Event("mixed_teams", "shared-cdn", "Network", 13, 14, 1.8),
    Event("pricier_sku", "pay-core", "Database", 15, 13, 1.7),
    Event("moved", "backup-vault", "Storage", 17, 11, 1.7, source="infra-log"),
    Event("normal_event", "ticket-queue", "Database", 19, 7, 1.8),
    # 시연 전의 기록. 옮긴 리소스는 되돌아오지 않는다
    Event("new_resource", "pay-batch", "Compute", -110, 14, 1.7),
    Event("moved", "chat-core", "Compute", -97, 125, 1.6, source="pay-core"),
    Event("usage_up", "report-dw", "Database", -84, 14, 1.7),
    Event("pricier_sku", "infra-base", "Compute", -71, 14, 1.7),
    Event("normal_event", "stage-web", "Network", -58, 6, 2.2),
    Event("no_team_tag", "data-lake", "Compute", -52, 12, 1.7),
    Event("not_enough", "chat-media", "Network", -45, 12, 1.8),
    # 안 쓰는데 켜져 있음: 사용량만 사라지고 비용은 그대로다
    Event("idle", "old-event", "Compute", -40, 68),
    Event("idle", "test-lab", "Compute", -22, 50),
    Event("idle", "pay-legacy", "Compute", -14, 42),
)

PRICIER = {"vm-standard-4": "vm-highmem-8", "db-standard-4": "db-highmem-8"}
IDLE_USAGE = 0.02
REFUNDS = 2

Row = dict[str, str]


def write_sample(folder: Path) -> None:
    """두 파일과 정답 목록을 쓴다."""
    folder.mkdir(parents=True, exist_ok=True)
    random = Random(SEED)
    good = _bill(random)
    mart = _summarize(good)
    mismatch = mart[random.randrange(len(mart) // 2)]
    mismatch["total_cost"] = str(Decimal(mismatch["total_cost"]) * Decimal("1.05"))
    broken, raw_counts = _break_some(random, good)
    _write(folder / RAW_FILE, RAW_COLUMNS, good + broken)
    _write(folder / MART_FILE, MART_COLUMNS, mart)
    answers = {
        "seed": SEED,
        "first_date": FIRST.isoformat(),
        "start_date": START.isoformat(),
        "last_date": LAST.isoformat(),
        # 이 값이 같을 때만 "가상 데이터"로 본다
        "raw_hash": file_hash(folder / RAW_FILE),
        "mart_hash": file_hash(folder / MART_FILE),
        "quality": {
            "raw": raw_counts,
            "mart": {"tag_missing": _count_untagged(mart), "month_mismatch": _count_moved(mart)},
            "both": {"cost_mismatch": 1},
        },
        "events": [
            asdict(event)
            | {
                "start": (START + timedelta(days=event.start)).isoformat(),
                "end": (START + timedelta(days=event.start + event.days - 1)).isoformat(),
            }
            for event in EVENTS
        ],
    }
    text = json.dumps(answers, ensure_ascii=False, indent=2) + "\n"
    (folder / ANSWER_FILE).write_text(text, encoding="utf-8", newline="\n")


def file_hash(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def _bill(random: Random) -> list[Row]:
    rows: list[Row] = []
    for offset in range(-(DAYS - 28), 28):
        day = START + timedelta(days=offset)
        now = [e for e in EVENTS if e.start <= offset < e.start + e.days]
        for number, line in enumerate(LINES):
            rows += _bill_line(random, day, number, line, now)
    # 환불. 음수 비용은 그대로 쓴다
    for row in random.sample(rows, REFUNDS):
        rows.append(row | {"usage_amount": "0.00", "cost": "-1500.00"})
    for number, row in enumerate(rows, start=1):
        row["line_item_id"] = f"li-{number:07d}"
    # 월말에 쓴 것이 다음 달 청구서에 들어간 줄. 그대로 쓴다
    for row in random.sample([r for r in rows if r["usage_date"].endswith("-30")], 4):
        month = date.fromisoformat(row["usage_date"]) + timedelta(days=5)
        row["invoice_month"] = f"{month:%Y-%m}"
    return rows


def _bill_line(random: Random, day: date, number: int, line: Line, now: list[Event]) -> list[Row]:
    event = next((e for e in now if (e.project, e.service) == (line.project, line.service)), None)
    lent = next((e for e in now if (e.source, e.service) == (line.project, line.service)), None)
    names = [f"res-{number:02d}-{n:03d}" for n in range(line.count)]
    if lent is not None:
        names = names[: -_moved_count(lent)]

    usage, price = SKUS[line.sku]
    swing = WEEK[day.weekday()] * random.uniform(0.985, 1.015)
    rows = [_row(random, day, line, name, usage * swing, price) for name in names]
    if event is None:
        return rows

    if event.cause in ("usage_up", "normal_event", "mixed_teams", "no_team_tag"):
        for row in rows:
            _scale(row, event.factor)
    elif event.cause == "idle":
        for row in rows:
            row["usage_amount"] = _number(float(row["usage_amount"]) * IDLE_USAGE)
    elif event.cause == "new_resource":
        extra = [f"res-{number:02d}-new-{n:03d}" for n in range(_added(line.count, event.factor))]
        rows += [_row(random, day, line, name, usage * swing, price) for name in extra]
    elif event.cause == "pricier_sku":
        pricier = PRICIER[line.sku]
        ratio = SKUS[pricier][1] / price
        for row in rows[: round(line.count * (event.factor - 1) / (ratio - 1))]:
            row["sku"] = pricier
            row["cost"] = _number(float(row["cost"]) * ratio)
    elif event.cause == "moved":
        giver = _line_of(event.source, event.service)
        start = giver.count - _moved_count(event)
        ids = [f"res-{LINES.index(giver):02d}-{n:03d}" for n in range(start, giver.count)]
        rows += [_row(random, day, line, name, usage * swing, price) for name in ids]
    elif event.cause == "not_enough":
        # 무엇이 늘었는지 적히지 않은 청구 한 줄
        total = sum(float(row["cost"]) for row in rows) * (event.factor - 1)
        unknown = _row(random, day, replace(line, sku=""), "", 0, 0)
        rows.append(unknown | {"usage_amount": "", "cost": _number(total)})
    return rows


def _row(random: Random, day: date, line: Line, name: str, usage: float, price: float) -> Row:
    used = usage * random.uniform(0.98, 1.02)
    return {
        "usage_date": day.isoformat(),
        "invoice_month": f"{day:%Y-%m}",
        "account_id": f"demo-{line.region}",
        "project_id": line.project,
        "service": line.service,
        "region": line.region,
        "tag_team": line.team,
        "tag_env": line.env,
        "sku": line.sku,
        "resource_id": name,
        "usage_amount": _number(used),
        "cost": _number(used * price),
    }


def _number(value: float) -> str:
    return f"{value:.2f}"


def _scale(row: Row, factor: float) -> None:
    for name in ("usage_amount", "cost"):
        row[name] = _number(float(row[name]) * factor)


def _added(count: int, factor: float) -> int:
    return round(count * (factor - 1))


def _line_of(project: str, service: str) -> Line:
    return next(line for line in LINES if (line.project, line.service) == (project, service))


def _moved_count(event: Event) -> int:
    return _added(_line_of(event.project, event.service).count, event.factor)


def _summarize(rows: list[Row]) -> list[Row]:
    groups: dict[tuple[str, ...], list[Row]] = defaultdict(list)
    for row in rows:
        groups[tuple(row[name] for name in SHARED)].append(row)
    return [
        dict(zip(SHARED, key, strict=True))
        | {
            "total_usage_amount": str(sum(Decimal(r["usage_amount"] or 0) for r in group)),
            "total_cost": str(sum(Decimal(r["cost"]) for r in group)),
            "resource_count": str(len({r["resource_id"] for r in group} - {""})),
            "line_item_count": str(len(group)),
        }
        for key, group in groups.items()
    ]


def _break_some(random: Random, rows: list[Row]) -> tuple[list[Row], dict[str, int]]:
    """잘못된 줄을 덧붙인다. 모두 빼야 하는 줄이라 두 파일의 합계는 어긋나지 않는다."""
    broken = {
        "required_missing": [
            {"usage_date": ""},
            {"project_id": ""},
            {"service": ""},
            {"cost": ""},
        ],
        "unreadable": [{"usage_date": "2026-13-45"}, {"cost": "abc"}, {"usage_amount": "?"}],
        "negative_usage": [{"usage_amount": "-5.00"}, {"usage_amount": "-1.00"}],
        "duplicate_id": [{}] * 5,
    }
    extra: list[Row] = []
    for name, changes in broken.items():
        for row, change in zip(random.sample(rows, len(changes)), changes, strict=True):
            own_id = {} if name == "duplicate_id" else {"line_item_id": f"li-bad-{len(extra)}"}
            extra.append(row | own_id | change)
    counts = {name: len(changes) for name, changes in broken.items()}
    counts |= {
        "negative_cost": REFUNDS,
        "month_mismatch": _count_moved(rows),
        "tag_missing": _count_untagged(rows),
    }
    return extra, counts


def _count_moved(rows: list[Row]) -> int:
    return sum(row["invoice_month"] != row["usage_date"][:7] for row in rows)


def _count_untagged(rows: list[Row]) -> int:
    return sum(not (row["tag_team"] and row["tag_env"]) for row in rows)


def _write(path: Path, columns: tuple[str, ...], rows: list[Row]) -> None:
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, columns, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
