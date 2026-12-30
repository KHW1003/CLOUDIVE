"""채점에 쓰는 파일을 읽는다. 화면에는 줄 수만 찍고 값은 찍지 않는다 (명세서 4.3)."""

import pandas as pd

from app.common.config import ROOT_DIR, get_config
from app.detection.windows import Costs
from app.scoring.answers import ScoreError

PAIR = ["project_id", "service"]
LINE = ["project_id", "service", "sku", "region", "resource_id", "tag_team", "tag_env"]


def read(name: str, columns: list[str]) -> pd.DataFrame:
    path = ROOT_DIR / get_config().data_dir / name
    if not path.is_file():
        raise ScoreError("DATA_DIR 폴더에 그 이름의 파일이 없습니다.")
    head = pd.read_csv(path, nrows=0, encoding="utf-8-sig").columns
    if missing := [column for column in columns if column not in head]:
        raise ScoreError(f"파일에 없는 컬럼이 있습니다: {', '.join(missing)}")
    return pd.read_csv(
        path, usecols=columns, dtype=str, encoding="utf-8-sig", keep_default_na=False
    )


def _clean(table: pd.DataFrame, cost: str) -> pd.DataFrame:
    """날짜, 프로젝트, 서비스, 비용이 비었거나 읽을 수 없는 줄을 뺀다."""
    table["usage_date"] = pd.to_datetime(
        table["usage_date"].str.strip().str[:10], format="%Y-%m-%d", errors="coerce"
    )
    table[cost] = pd.to_numeric(table[cost], errors="coerce")
    is_good = table[["usage_date", cost]].notna().all(axis=1) & (table[PAIR] != "").all(axis=1)
    return table[is_good]


def to_costs(table: pd.DataFrame, cost: str) -> Costs:
    """비용을 조합마다 한 줄, 하루에 한 칸으로 모은다."""
    if table.empty:
        raise ScoreError("쓸 수 있는 줄이 없습니다.")
    daily: dict[tuple[str, str], dict] = {}
    for (*pair, day), total in table.groupby([*PAIR, "usage_date"])[cost].sum().items():
        daily.setdefault(tuple(pair), {})[day.date()] = total
    return Costs.build(daily)


def load_costs(name: str) -> Costs:
    """날마다 모은 비용 파일(mart)을 조합마다 한 줄로 만든다."""
    table = read(name, ["usage_date", *PAIR, "total_cost"])
    good = _clean(table, "total_cost")
    costs = to_costs(good, "total_cost")
    print(f"읽은 줄 {len(table):,} / 뺀 줄 {len(table) - len(good):,}")
    print(f"조합 {len(costs.pairs):,} / 날 {costs.day_count:,}")
    return costs


def load_raw(name: str, columns: list[str]) -> pd.DataFrame:
    """원본 비용 파일(raw)에서 쓸 수 있는 줄만 남긴다."""
    table = read(name, ["line_item_id", "usage_date", "usage_amount", "cost", *columns])
    good = _clean(table, "cost")
    good = good[~good.duplicated("line_item_id") | (good["line_item_id"] == "")]
    good = good.assign(usage_amount=pd.to_numeric(good["usage_amount"], errors="coerce"))
    good = good[~(good["usage_amount"] < 0)]
    print(f"읽은 줄 {len(table):,} / 뺀 줄 {len(table) - len(good):,}")
    return good


def load_lines(name: str) -> pd.DataFrame:
    """raw 를 리소스와 태그마다 한 줄로 모은다. line_count 는 모으기 전의 줄 수다."""
    groups = load_raw(name, LINE).groupby(LINE, as_index=False)
    lines = groups.agg(cost=("cost", "sum"), line_count=("cost", "size"))
    print(f"모은 줄 {len(lines):,}")
    return lines
