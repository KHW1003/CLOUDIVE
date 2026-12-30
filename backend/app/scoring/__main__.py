"""모델 채점 명령어 (docs/08). 화면에는 모은 숫자만 찍는다.

python -m app.scoring provided 파일   제공 데이터로 점수 1, 2를 내고 판정 화면을 만든다
python -m app.scoring tags 파일       태그 추천을 비교한다
python -m app.scoring spikes 파일     하루만 크게 튄 비용을 센다. 점수에는 넣지 않는다
python -m app.scoring unused 파일     거의 쓰지 않는 곳을 센다. 점수에는 넣지 않는다
python -m app.scoring synthetic 파일  시험용 데이터로 알림을 낸다
python -m app.scoring f1 알림 정답    세환이 정답과 맞춰 점수 4를 낸다
python -m app.scoring judged 판정     두 사람의 판정으로 점수 3을 낸다
python -m app.scoring rank F1         네 점수를 모아 순위표를 만든다
"""

import argparse
import time
import traceback
from pathlib import Path

from app.common.config import ROOT_DIR, get_config
from app.scoring import answers
from app.scoring.answers import NAMES, ScoreError, read_json, write_json

# 시험용 데이터는 뒤 60일, 제공 데이터는 60일이나 전체의 3분의 1 가운데 짧은 쪽으로 시험한다
TEST_DAYS = 60
APP_DIR = Path(__file__).resolve().parents[1]


def score_dir() -> Path:
    return ROOT_DIR / get_config().score_dir


def model_dir() -> Path:
    return ROOT_DIR / get_config().model_dir


def show(value: float | None) -> str:
    return "-" if value is None else f"{value:.3f}"


def _first_test(costs) -> int:
    return costs.day_count - min(TEST_DAYS, costs.day_count // 3)


def _judge_all(costs, first_test: int, folder: Path):
    """앞 기간으로 배우고 뒤 기간을 판단한다. 모델마다 결과를 하나씩 돌려준다."""
    from app.detection.engines import all_engines, save
    from app.detection.windows import find_windows

    windows = find_windows(costs, first_test, costs.day_count - 1)
    print(f"시험 기간 {costs.day_count - first_test}일 / 판단할 곳 {len(windows.rows):,}")
    if not len(windows.rows):
        raise ScoreError("기록이 35일보다 짧아 판단할 곳이 없습니다.")
    for engine in all_engines():
        started = time.monotonic()
        engine.fit(costs, first_test - 1)
        save(engine, folder)
        verdict = engine.judge(costs, windows)
        print(f"{NAMES[engine.name]} 끝 ({time.monotonic() - started:.0f}초)", flush=True)
        yield engine, windows, verdict


def run_provided(args: argparse.Namespace) -> None:
    from app.scoring import judging, scores
    from app.scoring.data import load_costs

    costs = load_costs(args.file)
    first_test = _first_test(costs)
    result: dict[str, dict] = {"recall": {}, "error": {}}
    tops = {}
    for engine, windows, verdict in _judge_all(costs, first_test, model_dir() / "provided"):
        error = scores.forecast_error(costs, windows, verdict)
        result["recall"][engine.name] = scores.recall(engine, costs, windows, verdict.score)
        result["error"][engine.name] = error[0] if error else None
        tops[engine.name] = scores.top_for_judging(costs, windows, verdict.score)
        print(
            f"  점수 1 찾은 비율 {show(result['recall'][engine.name])}"
            f" / 점수 2 오차 {show(error and error[0])} (범위 안 {show(error and error[1])})",
            flush=True,
        )
    write_json(score_dir() / "provided.json", result)
    count = judging.make_page(costs, windows, tops, score_dir())
    print(f"판정할 건 {count}건")


def run_tags(args: argparse.Namespace) -> None:
    import joblib

    from app.scoring.data import load_lines
    from app.tags.suggest import compare, find_facts, is_trusted

    lines, verdicts = load_lines(args.file), []
    for tag in ("tag_team", "tag_env"):
        if fact := find_facts(lines, tag):
            print(f"{tag}: 값 {fact.values}개 / 가장 많은 값만 고르면 {show(fact.overall)}")
            print(
                f"  값이 섞인 프로젝트 {show(fact.mixed_projects)}"
                f" / 값이 섞인 리소스 {show(fact.mixed_resources)}"
            )
    print("| 태그 | 방법 | 첫 추천 | 세 개 안 | 80% 이상 비율 | 그때 맞은 비율 |")
    print("|---|---|---|---|---|---|")
    for tag in ("tag_team", "tag_env"):
        compared = compare(lines, tag)
        if compared is None:
            print(f"| {tag} | 태그가 있는 프로젝트가 모자라 비교할 수 없습니다 | | | | |")
            continue
        found, model = compared
        for name, title in (("in_project", "가장 많은 태그"), ("catboost", "CatBoost")):
            one = found[name]
            cells = [show(value) for value in (one.first, one.three, one.sure, one.sure_right)]
            print(f"| {tag} | {title} | {' | '.join(cells)} |")
        verdicts.append(f"{tag} 추천: {'보여 줌' if is_trusted(found['in_project']) else '보류'}")
        model_dir().mkdir(parents=True, exist_ok=True)
        joblib.dump(model, model_dir() / f"{tag}.joblib")
    print("\n".join(verdicts))


def run_spikes(args: argparse.Namespace) -> None:
    from app.scoring import spikes
    from app.scoring.data import LINE, load_raw

    lines = load_raw(args.file, ["account_id", *LINE])
    if lines.empty:
        raise ScoreError("쓸 수 있는 줄이 없습니다.")
    day_count = lines["usage_date"].nunique()
    print("| 단위 | 곳 | 판단한 날 | 하루 급증 | 비율 | 하루 평균 |")
    print("|---|---|---|---|---|---|")
    for title, unit in spikes.UNITS.items():
        days = spikes.find_spikes(lines, unit)
        judged, count = days["is_judged"].sum(), days["is_spike"].sum()
        rate = show(count / judged if judged else None)
        places = days.groupby(unit).ngroups
        average = f"{count / day_count:.1f}"
        print(f"| {title} | {places:,} | {judged:,} | {count:,} | {rate} | {average} |")
    # UNITS 의 마지막이 지금 기준과 같은 단위(프로젝트와 서비스)다
    known, caught = spikes.count_caught(days)
    print(
        f"지금 기준(7일)도 판단할 수 있는 급증 {known:,}건 / 그중 지금 기준도 잡은 것 {caught:,}건"
    )
    print("\n한 줄의 값이 같은 상품 중앙값의 몇 배인가 (줄 수)")
    print(f"| 값 | {' | '.join(spikes.SIZE_NAMES)} |")
    print("|---|" + "---|" * len(spikes.SIZE_NAMES))
    for name, counts in spikes.count_sizes(lines).items():
        print(f"| {name} | {' | '.join(f'{count:,}' for count in counts)} |")


def run_unused(args: argparse.Namespace) -> None:
    from app.scoring import unused
    from app.scoring.data import LINE, load_raw

    lines = load_raw(args.file, LINE)
    if lines["usage_date"].nunique() < max(unused.WINDOWS):
        raise ScoreError("기록이 28일보다 짧아 셀 수 없습니다.")
    share = show(unused.long_resource_share(lines))
    print(f"10일 이상 기록된 리소스가 비용에서 차지하는 비율 {share}")
    print("\n사용량이 중앙값의 몇 % 이하이고 비용은 50% 이상인 곳 (괄호는 마지막 날)")
    limits = [f"{limit:.0%} 이하" for limit in unused.USAGE_LIMITS]
    print(f"| 단위 | 보는 기간 | 판단한 곳 | {' | '.join(limits)} |")
    print("|---|---|---|" + "---|" * len(limits))
    for title, unit in unused.UNITS.items():
        for window in unused.WINDOWS:
            usage, cost = unused.compare_places(lines, unit, window)
            judged = int((usage.notna() & cost.notna()).any(axis=1).sum())
            counts = [f"{ever:,} ({last:,})" for ever, last in unused.count_unused(usage, cost)]
            print(f"| {title} | {window}일 | {judged:,} | {' | '.join(counts)} |")
    print("\n단가가 비싼 까닭 (줄 수)")
    print("| 단가 | 사용량만 적음 | 비용만 많음 | 둘 다 | 둘 다 아님 |")
    print("|---|---|---|---|---|")
    for name, counts in unused.count_reasons(lines).items():
        print(f"| {name} | {' | '.join(f'{count:,}' for count in counts)} |")
    print("\n단가가 비싼 줄이 있는 리소스 수. 칸은 그 리소스의 줄 가운데 비싼 줄의 비율")
    print(f"| 단가 | {' | '.join(unused.RATE_NAMES)} |")
    print("|---|" + "---|" * len(unused.RATE_NAMES))
    for name, counts in unused.count_rates(lines).items():
        print(f"| {name} | {' | '.join(f'{count:,}' for count in counts)} |")


def run_synthetic(args: argparse.Namespace) -> None:
    from app.scoring import scores
    from app.scoring.data import load_costs

    costs = load_costs(args.file)
    first_test = costs.day_count - TEST_DAYS
    days = [costs.date_of(day).isoformat() for day in range(first_test, costs.day_count)]
    # 제공 데이터로 만든 판정 파일과 섞이지 않게 폴더를 나눈다
    folder = score_dir() / "synthetic"
    alerts = {}
    for engine, windows, verdict in _judge_all(costs, first_test, model_dir() / "synthetic"):
        alerts[engine.name] = scores.find_alerts(costs, windows, verdict)
        table = folder / f"{engine.name}.csv"
        answers.write_alerts(table, costs.pairs, days, alerts[engine.name]["service"])
    write_json(folder / "alerts.json", alerts)
    print(f"시험 기간 {days[0]} ~ {days[-1]}")
    print("synthetic 폴더의 파일만 세환에게 보냅니다. 가상 데이터라 보내도 됩니다.")


def run_f1(args: argparse.Namespace) -> None:
    planted = answers.read_answers(args.answers)
    result = {}
    print("| 모델 | F1 | 찾음 | 놓침 | 잘못 알림 | 등급 규칙 없이 F1 |")
    print("|---|---|---|---|---|---|")
    for name, alerts in read_json(args.alerts).items():
        one = answers.score_f1(alerts["service"], planted)
        alone = answers.score_f1(alerts["model"], planted)
        result[name] = one["f1"]
        counts = f"{one['found']} | {one['missed']} | {one['wrong']}"
        print(f"| {NAMES[name]} | {show(one['f1'])} | {counts} | {show(alone['f1'])} |")
    write_json(args.alerts.with_name("f1.json"), result)


def run_judged(args: argparse.Namespace) -> None:
    result = answers.score_judged(read_json(score_dir() / "key.json"), read_json(args.judged))
    write_json(score_dir() / "judged.json", result)
    for name, title in NAMES.items():
        print(f"{title}: {show(result['scores'][name])}")
    print(f"두 사람이 같게 고른 비율: {show(result['agreement'])}")
    print(f"뺀 건수: {result['excluded']} / {result['total']}")


def run_rank(args: argparse.Namespace) -> None:
    provided = read_json(score_dir() / "provided.json")
    judged = read_json(score_dir() / "judged.json")
    columns = [provided["recall"], provided["error"], judged["scores"], read_json(args.f1)]
    print(answers.make_table(columns))


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.scoring")
    commands = parser.add_subparsers(required=True)
    for name, run, places in (
        ("provided", run_provided, {"file": str}),
        ("tags", run_tags, {"file": str}),
        ("spikes", run_spikes, {"file": str}),
        ("unused", run_unused, {"file": str}),
        ("synthetic", run_synthetic, {"file": str}),
        ("f1", run_f1, {"alerts": Path, "answers": Path}),
        ("judged", run_judged, {"judged": Path}),
        ("rank", run_rank, {"f1": Path}),
    ):
        command = commands.add_parser(name)
        command.set_defaults(run=run)
        for place, kind in places.items():
            command.add_argument(place, type=kind)
    args = parser.parse_args()
    try:
        args.run(args)
    except ScoreError as error:
        raise SystemExit(str(error)) from None
    except Exception as error:
        # 오류 문구에 원본 값이 섞일 수 있어 종류와 위치만 찍는다
        places = traceback.extract_tb(error.__traceback__)
        mine = [place for place in places if Path(place.filename).is_relative_to(APP_DIR)][-1]
        where = f"{Path(mine.filename).name}:{mine.lineno}"
        raise SystemExit(f"오류: {type(error).__name__} ({where})") from None


if __name__ == "__main__":
    main()
