"""사람의 판정과 정답 파일로 내는 점수, 그리고 순위표 (docs/08 2~4장).

세환의 PC 에서도 돌 수 있게 파이썬에 들어 있는 것만 쓴다.
"""

import csv
import json
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

# 설명하기 쉬운 순서 [제안]. 평균 순위가 비슷하면 앞의 것을 고른다
NAMES = {
    "stat": "통계 기준",
    "lightgbm": "LightGBM",
    "chronos3": "Chronos-3",
    "iforest": "Isolation Forest",
}
CLOSE_RANK = 0.5
# 기준일은 최근 7일을 보므로 심은 기간이 끝나고 6일까지는 심은 비용이 섞인다
TAIL = timedelta(days=6)


class ScoreError(Exception):
    """화면에 그대로 보여도 되는 안내. 파일의 값은 담지 않는다."""


def read_json(path: Path) -> dict:
    if not path.is_file():
        raise ScoreError(f"{path.name} 파일이 없습니다. 앞 단계를 먼저 실행하세요.")
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, content: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")


def write_alerts(
    path: Path, pairs: list[tuple[str, str]], days: list[str], alerts: list[list[str]]
) -> None:
    """날마다 조합마다 한 줄씩, 알렸으면 Y 아니면 N 을 적는다."""
    alerted = {tuple(alert) for alert in alerts}
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["usage_date", "project_id", "service", "alert"])
        for day in days:
            for pair in pairs:
                writer.writerow([day, *pair, "Y" if (*pair, day) in alerted else "N"])


def score_judged(key_file: dict, judged: dict) -> dict:
    """점수 3. key_file 은 번호마다 고른 모델, judged 는 두 사람과 다시 본 판정이다."""
    if key_file["page"] != judged["page"]:
        raise ScoreError("지금 있는 판정 화면이 아니라 다른 화면에서 한 판정입니다.")
    key: dict[str, list[str]] = key_file["models"]
    first, second, again = judged["first"], judged["second"], judged["final"]
    if any(number not in first or number not in second for number in key):
        raise ScoreError("두 사람 가운데 아직 고르지 않은 건이 있습니다.")
    same = [number for number in key if first[number] == second[number]]
    if any(number not in again for number in key if number not in same):
        raise ScoreError("다르게 고른 건을 아직 다시 보지 않았습니다.")
    final = {number: first[number] if number in same else again[number] for number in key}
    counted = [number for number in key if final[number] != "unknown"]
    scores = {}
    for name in NAMES:
        mine = [final[number] == "yes" for number in counted if name in key[number]]
        scores[name] = sum(mine) / len(mine) if mine else None
    return {
        "scores": scores,
        "agreement": len(same) / len(key),
        "total": len(key),
        "excluded": len(key) - len(counted),
    }


def read_answers(path: Path) -> list[tuple[tuple[str, str], date, date]]:
    """정답 파일. 컬럼은 project_id, service, start_date, end_date 이고 다른 컬럼은 읽지 않는다."""
    with path.open(encoding="utf-8-sig", newline="") as file:
        return [
            (
                (row["project_id"], row["service"]),
                date.fromisoformat(row["start_date"]),
                date.fromisoformat(row["end_date"]),
            )
            for row in csv.DictReader(file)
        ]


def score_f1(alerts: list[list[str]], answers: list[tuple[tuple[str, str], date, date]]) -> dict:
    """점수 4. 날마다 이어진 알림은 한 건으로 묶어 잘못 알린 수를 센다."""
    days = defaultdict(set)
    for project_id, service, day in alerts:
        days[project_id, service].add(date.fromisoformat(day))
    found = sum(any(start <= day <= end for day in days[pair]) for pair, start, end in answers)

    wrong = 0
    for pair, alerted in days.items():
        planted = [(start, end + TAIL) for one, start, end in answers if one == pair]
        case: list[date] = []
        for day in [*sorted(alerted), None]:
            if case and (day is None or day - case[-1] > timedelta(days=1)):
                wrong += not any(start <= one <= end for one in case for start, end in planted)
                case = []
            case.append(day)
    missed = len(answers) - found
    return {
        "f1": 2 * found / (2 * found + wrong + missed) if answers else None,
        "found": found,
        "missed": missed,
        "wrong": wrong,
    }


def to_ranks(scores: dict[str, float | None], *, is_higher_better: bool) -> dict[str, float]:
    """같은 점수는 순위를 나눠 갖는다. 점수가 없는 모델은 뺀다."""
    known = {name: score for name, score in scores.items() if score is not None}
    sign = 1 if is_higher_better else -1
    return {
        name: 1
        + sum(sign * other > sign * score for other in known.values())
        + (sum(other == score for other in known.values()) - 1) / 2
        for name, score in known.items()
    }


def make_table(columns: list[dict[str, float | None]]) -> str:
    """docs/08 4장에 붙일 표. columns 는 점수 1~4이고, 2번만 낮을수록 좋다."""
    ranks = [to_ranks(one, is_higher_better=n != 1) for n, one in enumerate(columns)]
    means = {}
    lines = ["| 모델 | 1 | 2 | 3 | 4 | 평균 순위 |", "|---|---|---|---|---|---|"]
    for name, title in NAMES.items():
        mine = [one[name] for one in ranks if name in one]
        means[name] = sum(mine) / len(mine)
        cells = ["-" if one.get(name) is None else f"{one[name]:.3f}" for one in columns]
        lines.append(f"| {title} | {' | '.join(cells)} | {means[name]:.2f} |")
    best = min(means.values())
    chosen = next(name for name in NAMES if means[name] == best or means[name] - best < CLOSE_RANK)
    return "\n".join([*lines, "", f"규칙대로 고르면: {NAMES[chosen]}"])
