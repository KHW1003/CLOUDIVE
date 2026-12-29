"""가상 데이터와 적재 (담당 목산). 화면과 기록에는 줄 수만 남기고 값은 남기지 않는다."""

import csv
import json
import re
from collections import Counter, defaultdict
from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from itertools import batched
from pathlib import Path

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from app.auth.models import Team
from app.clock.models import AppState
from app.clock.repository import find_app_state
from app.common.codes import DataKind, RunStatus
from app.common.config import ROOT_DIR, get_config
from app.common.errors import ApiError
from app.costs.models import BillingRaw, CostDaily
from app.data import repository, sample
from app.data.models import LoadRun, QualityCheck
from app.data.schemas import CheckOut, DetectionOut, FileTotals, LoadOut, StatusOut
from app.detection.models import DetectionRun

SAMPLE_DIR = ROOT_DIR / "samples" / "stage-duck"
CHUNK = 5000
SERVICE_DAYS = 28
MISMATCH_RATE = Decimal("0.001")
MONEY_LIMIT = Decimal(10) ** 14
BLANKS = {"", "nan", "null", "none"}
TEAM_NAMES = {
    "chat": "채팅팀",
    "pay": "결제팀",
    "show": "공연팀",
    "data": "데이터팀",
    "infra": "인프라팀",
}

EXCLUDED = ("required_missing", "unreadable", "negative_usage")
KEPT = ("negative_cost", "month_mismatch", "tag_missing")
CHECKS = {
    "raw": {"excluded": (*EXCLUDED, "duplicate_id"), "kept": KEPT},
    "mart": {"excluded": EXCLUDED, "kept": KEPT},
    "both": {"kept": ("cost_mismatch",)},
}

Clean = dict[str, object]
# 날짜, 프로젝트, 서비스마다의 비용
Totals = dict[tuple[object, ...], Decimal]


class FileProblem(Exception):
    """화면에 그대로 보여 줘도 되는 말만 담는다. 원본 값은 넣지 않는다."""


def make_sample() -> None:
    """가상 데이터 파일을 만든다 (F-20-01)."""
    folder = _data_dir()
    # 제공 데이터를 덮어쓰지 않는다
    if "_private" in folder.parts:
        folder = SAMPLE_DIR
    sample.write_sample(folder)


def load_data(db: Session) -> None:
    """점검하고 적재한다 (F-20-01). 실패하면 이전 데이터를 그대로 둔다."""
    folder = _data_dir()
    if not folder.exists():
        folder = SAMPLE_DIR
    raw_file, mart_file = folder / sample.RAW_FILE, folder / sample.MART_FILE
    if not (raw_file.is_file() and mart_file.is_file()):
        raise SystemExit("비용 파일 두 개가 없습니다. 먼저 make-sample 을 실행하세요.")
    raw_hash, mart_hash = sample.file_hash(raw_file), sample.file_hash(mart_file)
    kind = _kind_of(folder, raw_hash, mart_hash)
    if kind == DataKind.PROVIDED and get_config().is_prod:
        raise SystemExit("배포한 서버에는 제공 데이터를 넣을 수 없습니다.")

    last = db.scalar(
        select(LoadRun).where(LoadRun.status == RunStatus.DONE).order_by(LoadRun.id.desc()).limit(1)
    )
    is_same = last is not None and (last.raw_hash, last.mart_hash) == (raw_hash, mart_hash)
    if not is_same and db.scalar(select(DetectionRun.id).limit(1)) is not None:
        raise SystemExit("이전 데이터로 탐지한 기록이 있습니다. DB를 새로 만든 다음 적재하세요.")

    run = LoadRun(data_kind=kind, status=RunStatus.RUNNING, raw_hash=raw_hash, mart_hash=mart_hash)
    db.add(run)
    db.flush()
    try:
        with db.begin_nested():
            counts = _replace_all(db, run, raw_file, mart_file, is_same)
    except Exception as error:
        # 다른 오류의 문장에는 원본 값이 들어 있을 수 있어 종류만 남긴다
        run.status = RunStatus.FAILED
        is_safe = isinstance(error, FileProblem)
        run.error_message = str(error) if is_safe else type(error).__name__
        run.finished_at = datetime.now(UTC)
        db.commit()
        raise SystemExit(
            f"적재하지 못했습니다({run.error_message}). 이전 데이터는 그대로입니다."
        ) from None
    print(f"원본 {run.raw_rows}줄, 일별 {run.mart_rows}줄")
    for (source, code), count in counts.items():
        print(f"  {source} {code}: {count}")


def read_status(db: Session) -> StatusOut:
    """지금 쓰는 데이터의 상태 (F-11-01). 비용은 기준일까지만 더한다."""
    state = find_app_state(db)
    load = repository.find_last_load(db, RunStatus.DONE)
    if state is None or load is None:
        raise ApiError("not_found", "적재한 데이터가 없습니다.")
    failed = repository.find_last_load(db, RunStatus.FAILED)
    raw, mart, first_date = repository.find_totals(db, state.base_date)
    return StatusOut(
        data_kind=state.data_kind,
        first_date=first_date,
        last_date=state.last_date,
        base_date=state.base_date,
        load=LoadOut(
            raw_rows=load.raw_rows,
            mart_rows=load.mart_rows,
            finished_at=load.finished_at,
            failed_at=failed.finished_at if failed and failed.id > load.id else None,
        ),
        checks=[CheckOut.model_validate(row) for row in repository.find_checks(db, load.id)],
        totals=FileTotals(raw=raw, mart=mart, difference=mart - raw),
        detection=_read_detection(db),
    )


def _read_detection(db: Session) -> DetectionOut | None:
    run = repository.find_last_detection(db)
    if run is None:
        return None
    found = no_team = raised = None
    if run.kind == "daily" and run.status == RunStatus.DONE:
        found, no_team, raised = repository.count_found(db, run.base_date)
    return DetectionOut(
        base_date=run.base_date, status=run.status, found=found, no_team=no_team, raised=raised
    )


def _data_dir() -> Path:
    return (ROOT_DIR / get_config().data_dir).resolve()


def _kind_of(folder: Path, raw_hash: str, mart_hash: str) -> DataKind:
    """make-sample 이 만든 파일 그대로일 때만 가상 데이터다."""
    try:
        answers = json.loads((folder / sample.ANSWER_FILE).read_text(encoding="utf-8"))
        same = (answers["raw_hash"], answers["mart_hash"]) == (raw_hash, mart_hash)
    except (OSError, ValueError, KeyError, TypeError):
        same = False
    return DataKind.SYNTHETIC if same else DataKind.PROVIDED


def _replace_all(
    db: Session, run: LoadRun, raw_file: Path, mart_file: Path, keep_base: bool
) -> dict[tuple[str, str], int]:
    """지우고 새로 넣기를 한 번에 한다."""
    db.execute(delete(BillingRaw))
    db.execute(delete(CostDaily))
    found: Counter[tuple[str, str]] = Counter()
    raw_totals: Totals = defaultdict(Decimal)
    mart_totals: Totals = defaultdict(Decimal)
    teams: set[str] = set()

    def save(table: type, rows: Iterator[Clean], cost: str, totals: Totals) -> int:
        saved = 0
        for chunk in batched(rows, CHUNK):  # noqa: B911
            for row in chunk:
                totals[row["usage_date"], row["project_id"], row["service"]] += row[cost]
                if row["tag_team"]:
                    teams.add(row["tag_team"])
            db.execute(insert(table), [{**row, "load_run_id": run.id} for row in chunk])
            saved += len(chunk)
        return saved

    run.raw_rows = save(BillingRaw, _read_raw(raw_file, found), "cost", raw_totals)
    run.mart_rows = save(CostDaily, _read_mart(mart_file, found), "total_cost", mart_totals)
    if not mart_totals:
        raise FileProblem("일별 파일에 넣을 줄이 없습니다")
    found["both", "cost_mismatch"] = _count_mismatch(raw_totals, mart_totals)

    counts = {}
    for source, actions in CHECKS.items():
        for action, codes in actions.items():
            for code in codes:
                counts[source, code] = found[source, code]
                db.add(
                    QualityCheck(
                        load_run_id=run.id,
                        source=source,
                        check_code=code,
                        item_count=found[source, code],
                        action=action,
                    )
                )
    known = set(db.scalars(select(Team.code)))
    db.add_all(Team(code=c, name=TEAM_NAMES.get(c, c)) for c in sorted(teams - known))
    days = [key[0] for key in mart_totals]
    _set_state(db, run.data_kind, min(days), max(days), keep_base)
    run.status = RunStatus.DONE
    run.finished_at = datetime.now(UTC)
    db.flush()
    return counts


def _set_state(db: Session, kind: str, first: date, last: date, keep_base: bool) -> None:
    """마지막 4주를 서비스 기간으로 둔다. 같은 파일을 다시 넣으면 기준일은 그대로다."""
    start = max(first, last - timedelta(days=SERVICE_DAYS - 1))
    state = db.get(AppState, 1)
    if state is None:
        db.add(AppState(data_kind=kind, start_date=start, base_date=start, last_date=last))
        return
    state.data_kind, state.start_date, state.last_date = kind, start, last
    if not (keep_base and start <= state.base_date <= last):
        state.base_date = start


def _count_mismatch(raw: Totals, mart: Totals) -> int:
    return sum(
        abs(raw.get(key, Decimal(0)) - mart.get(key, Decimal(0)))
        > MISMATCH_RATE * max(abs(raw.get(key, Decimal(0))), abs(mart.get(key, Decimal(0))))
        for key in raw.keys() | mart.keys()
    )


def _read_raw(path: Path, found: Counter[tuple[str, str]]) -> Iterator[Clean]:
    seen: set[str] = set()
    for row in _read(path, "raw", sample.RAW_COLUMNS, "cost", "usage_amount", found):
        if row["line_item_id"] in seen:
            found["raw", "duplicate_id"] += 1
            continue
        seen.add(row["line_item_id"])
        _count_kept("raw", row, "cost", found)
        yield row


def _read_mart(path: Path, found: Counter[tuple[str, str]]) -> Iterator[Clean]:
    columns = sample.MART_COLUMNS
    for row in _read(path, "mart", columns, "total_cost", "total_usage_amount", found):
        _count_kept("mart", row, "total_cost", found)
        yield row


def _read(
    path: Path,
    source: str,
    columns: tuple[str, ...],
    cost: str,
    usage: str,
    found: Counter[tuple[str, str]],
) -> Iterator[Clean]:
    """뺄 줄을 세면서 빼고, 남은 줄을 날짜와 숫자로 바꿔 준다 (명세서 4.3)."""
    required = {"usage_date", "project_id", "service", cost}
    if source == "raw":
        # 줄 번호가 없으면 중복인지 알 수 없다
        required.add("line_item_id")
    readers: dict[str, Callable[[str], object]] = {
        "usage_date": _to_date,
        cost: _to_number,
        usage: _to_number,
        "resource_count": _to_count,
        "line_item_count": _to_count,
    }
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        missing = [name for name in columns if name not in (reader.fieldnames or ())]
        if missing:
            raise FileProblem(f"{source} 파일에 없는 열: {', '.join(missing)}")
        for line in reader:
            row: Clean = {}
            for name in columns:
                text = (line[name] or "").strip()
                row[name] = None if text.lower() in BLANKS else text
            if any(row[name] is None for name in required):
                found[source, "required_missing"] += 1
                continue
            try:
                for name, read in readers.items():
                    if row.get(name) is not None:
                        row[name] = read(row[name])
            except (ValueError, InvalidOperation):
                found[source, "unreadable"] += 1
                continue
            if row[usage] is not None and row[usage] < 0:
                found[source, "negative_usage"] += 1
                continue
            yield row


def _count_kept(source: str, row: Clean, cost: str, found: Counter[tuple[str, str]]) -> None:
    found[source, "negative_cost"] += row[cost] < 0
    month = re.sub(r"\D", "", row["invoice_month"] or "")[:6]
    found[source, "month_mismatch"] += bool(month) and month != f"{row['usage_date']:%Y%m}"
    found[source, "tag_missing"] += not (row["tag_team"] and row["tag_env"])


def _to_date(text: str) -> date:
    return datetime.fromisoformat(text).date()


def _to_number(text: str) -> Decimal:
    number = Decimal(text)
    if not number.is_finite() or abs(number) >= MONEY_LIMIT:
        raise ValueError
    return number


def _to_count(text: str) -> int:
    return int(_to_number(text))
