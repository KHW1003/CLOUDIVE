"""태그 추천 (담당 해원, 분석서 8.1). 가장 많은 태그를 고르는 방법과 CatBoost 를 비교한다.

서비스는 Suggester(가장 많은 태그)를 쓴다. CatBoost 는 비교에만 쓴다.
CatBoost 는 후보마다 "이 태그가 맞는가"를 배운다. 그래서 학습할 때 없던 팀도 추천할 수 있다.
"""

from dataclasses import dataclass

import numpy as np
import pandas as pd

# 묶음마다 그 태그가 차지하는 비율이 모델의 근거다
SCOPES = {
    "in_project": ["project_id"],
    "in_project_service": ["project_id", "service"],
    "in_project_sku": ["project_id", "sku"],
    "in_project_region": ["project_id", "region"],
    "in_service": ["service"],
}
KINDS = ["service", "region"]
FEATURES = [*SCOPES, *(f"{scope}_count" for scope in SCOPES), *KINDS]
# 신뢰도가 이보다 낮으면 "추천 보류"로 보여 준다 (명세서 RQ-TAG-02)
SURE = 0.80
# 태그가 있는 리소스 가운데 이만큼을 가리고 맞혀 본다 [제안]
HIDDEN_PART = 0.3
# 학습이 오래 걸리지 않게 맞혀 볼 줄의 수를 제한한다
MAX_LINES = 50_000


def find_candidates(lines: pd.DataFrame, known: pd.DataFrame, tag: str) -> pd.DataFrame:
    """줄마다 후보 태그와 근거를 붙인다. 후보는 프로젝트에서 많은 5개와 서비스에서 많은 2개다.

    많고 적음은 모으기 전의 줄 수(line_count)로 센다.
    """
    lines = lines.drop(columns=tag, errors="ignore").reset_index(names="line")
    parts = []
    for scope, count in ((["project_id"], 5), (["service"], 2)):
        used = known.groupby([*scope, tag])["line_count"].sum().rename("used").reset_index()
        used = used.sort_values(["used", tag], ascending=[False, True])
        parts.append(lines.merge(used.groupby(scope).head(count).drop(columns="used"), on=scope))
    table = pd.concat(parts).drop_duplicates(["line", tag])
    for name, scope in SCOPES.items():
        used = known.groupby([*scope, tag])["line_count"].sum().rename(name).reset_index()
        total = known.groupby(scope)["line_count"].sum().rename(f"{name}_count").reset_index()
        table = table.merge(used, on=[*scope, tag], how="left").merge(total, on=scope, how="left")
        table[f"{name}_count"] = table[f"{name}_count"].fillna(0)
        table[name] = (table[name] / table[f"{name}_count"]).fillna(0)
    return table


class TagModel:
    """tag 는 tag_team 또는 tag_env."""

    name = "catboost"

    def __init__(self, tag: str) -> None:
        self.tag = tag

    def fit(self, table: pd.DataFrame, is_right: pd.Series) -> "TagModel":
        from catboost import CatBoostClassifier

        self.model = CatBoostClassifier(
            iterations=300,
            depth=6,
            learning_rate=0.1,
            random_seed=0,
            # 서비스와 지역을 있다, 없다로만 본다. 조합까지 보면 작은 데이터도 몇십 배 느리다
            one_hot_max_size=255,
            verbose=False,
            allow_writing_files=False,
        )
        self.model.fit(
            table[FEATURES],
            is_right.astype(int),
            cat_features=KINDS,
            sample_weight=table["line_count"],
        )
        return self

    def score(self, table: pd.DataFrame) -> np.ndarray:
        return self.model.predict_proba(table[FEATURES])[:, 1]


@dataclass
class TagScore:
    # 첫 번째 추천이 맞은 비율, 세 개 안에 정답이 있는 비율
    first: float
    three: float
    # 신뢰도가 80% 이상이라 추천한 비율과, 그 가운데 맞은 비율
    sure: float
    sure_right: float | None


def measure(table: pd.DataFrame, by: str, count: int) -> TagScore:
    """by 가 큰 후보부터 추천했을 때의 점수. 원본 줄 수로 세고, 후보가 없던 줄도 틀린 것이다."""
    ranked = table[table[by] > 0].sort_values(by, ascending=False, kind="stable")
    three = ranked.groupby("line").head(3)
    first = three.groupby("line").head(1)
    sure = first[first[by] >= SURE]
    right = [int(one.loc[one["is_right"], "line_count"].sum()) for one in (first, three, sure)]
    sure_count = int(sure["line_count"].sum())
    return TagScore(
        first=right[0] / count,
        three=right[1] / count,
        sure=sure_count / count,
        sure_right=right[2] / sure_count if sure_count else None,
    )


def split_hidden(lines: pd.DataFrame, tag: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    """태그가 있는 줄을 남길 것과 가릴 것으로 나눈다. 같은 리소스는 함께 가린다."""
    tagged = lines[lines[tag] != ""].reset_index(drop=True)
    resource = tagged["resource_id"].where(tagged["resource_id"] != "", tagged.index.astype(str))
    codes = pd.factorize(resource)[0]
    rng = np.random.default_rng(0)
    is_hidden = (rng.random(codes.max(initial=0) + 1) < HIDDEN_PART)[codes]
    asked = tagged[is_hidden]
    if len(asked) > MAX_LINES:
        asked = asked.sample(MAX_LINES, random_state=0)
    return tagged[~is_hidden], asked


@dataclass
class TagFacts:
    """점수를 읽을 때 견줄 숫자. 태그의 값은 담지 않는다."""

    values: int
    # 프로젝트를 보지 않고 전체에서 가장 많은 태그만 골랐을 때 맞은 비율
    overall: float
    # 태그가 둘 이상 섞인 프로젝트와 리소스의 비율
    mixed_projects: float
    mixed_resources: float


def find_facts(lines: pd.DataFrame, tag: str) -> TagFacts | None:
    known, asked = split_hidden(lines, tag)
    if known.empty or asked.empty:
        return None
    tagged = lines[lines[tag] != ""]
    resources = tagged[tagged["resource_id"] != ""]
    most = known.groupby(tag)["line_count"].sum().idxmax()
    right = asked.loc[asked[tag] == most, "line_count"].sum()
    return TagFacts(
        values=tagged[tag].nunique(),
        overall=float(right / asked["line_count"].sum()),
        mixed_projects=float((tagged.groupby("project_id")[tag].nunique() > 1).mean()),
        mixed_resources=float((resources.groupby("resource_id")[tag].nunique() > 1).mean()),
    )


def make_exam(lines: pd.DataFrame, tag: str) -> tuple[pd.DataFrame, int]:
    """태그를 가린 줄의 후보에 맞았는지를 붙인다. 가린 원본 줄 수도 함께 준다."""
    known, asked = split_hidden(lines, tag)
    table = find_candidates(asked.assign(answer=asked[tag]), known, tag)
    table["is_right"] = table[tag] == table["answer"]
    return table, int(asked["line_count"].sum())


def compare(lines: pd.DataFrame, tag: str) -> tuple[dict[str, TagScore], TagModel] | None:
    """프로젝트를 나눠 두 방법을 비교하고, 모든 프로젝트로 배운 모델을 돌려준다."""
    from sklearn.model_selection import GroupKFold

    table, count = make_exam(lines, tag)
    projects = table["project_id"]
    if projects.nunique() < 2 or table["is_right"].nunique() < 2:
        return None
    table["catboost"] = 0.0
    for learn, check in GroupKFold(min(5, projects.nunique())).split(table, groups=projects):
        model = TagModel(tag).fit(table.iloc[learn], table["is_right"].iloc[learn])
        table.iloc[check, table.columns.get_loc("catboost")] = model.score(table.iloc[check])
    scores = {name: measure(table, name, count) for name in ("in_project", "catboost")}
    return scores, TagModel(tag).fit(table, table["is_right"])


def is_trusted(score: TagScore) -> bool:
    """80% 이상 확신한 추천이 실제로도 80% 이상 맞았는가 (명세서 RQ-TAG-02)."""
    return score.sure_right is not None and score.sure_right >= SURE


class Suggester:
    """서비스가 쓰는 추천. 프로젝트에서 가장 많은 태그를 고른다.

    만들 때 태그가 있는 줄로 한 번 시험하고, 통과하지 못하면 언제나 추천을 보류한다.
    """

    def __init__(self, lines: pd.DataFrame, tag: str) -> None:
        self.tag, self.known = tag, lines[lines[tag] != ""]
        table, count = make_exam(lines, tag)
        self.is_trusted = count > 0 and is_trusted(measure(table, "in_project", count))

    def suggest(self, project_id: str) -> list[tuple[str, float]]:
        """태그와 확신도를 3개까지 준다. 빈 목록은 추천 보류다."""
        known = self.known[self.known["project_id"] == project_id]
        if not self.is_trusted or known.empty:
            return []
        used = known.groupby(self.tag)["line_count"].sum()
        share = (used / used.sum()).sort_values(ascending=False, kind="stable")
        return [(str(value), float(part)) for value, part in share.head(3).items()]
