"""명령어 모음 (API 설계서 5.3). 화면에는 줄 수만 찍고 값은 찍지 않는다."""

import argparse
import json
import secrets
from datetime import date
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import Team, User
from app.auth.service import hasher
from app.clock.models import AppState
from app.clock.next_day import finish_next_day, run_next_day
from app.common.codes import DataKind, Role
from app.common.config import Config, get_config
from app.common.db import get_engine
from app.common.errors import ApiError
from app.data.service import load_data, make_sample
from app.detection.service import backfill

DEV_USERS = (
    ("writer@example.com", "김작성", Role.WRITER),
    ("approver@example.com", "박승인", Role.APPROVER),
    ("receiver@example.com", "이담당", Role.RECEIVER),
    ("admin@example.com", "최관리", Role.ADMIN),
)


def seed_dev(db: Session) -> None:
    """개발용 팀, 계정 네 개, 기준일을 넣는다. 여러 번 실행해도 늘지 않는다."""
    if get_config().is_prod:
        raise SystemExit("배포한 서버에서는 실행할 수 없습니다.")
    team = db.scalar(select(Team).where(Team.code == "pay"))
    if team is None:
        team = Team(code="pay", name="결제팀")
        db.add(team)
        db.flush()
    secret = get_config().demo_password
    password = secret.get_secret_value() if secret else secrets.token_urlsafe(32)
    for email, name, role in DEV_USERS:
        if db.scalar(select(User.id).where(User.email == email)) is None:
            team_id = team.id if role == Role.RECEIVER else None
            db.add(
                User(
                    email=email,
                    name=name,
                    role=role,
                    team_id=team_id,
                    password_hash=hasher.hash(password),
                )
            )
    if db.get(AppState, 1) is None:
        day = date(2026, 11, 20)
        db.add(
            AppState(
                data_kind=DataKind.SYNTHETIC,
                start_date=day,
                base_date=day,
                last_date=date(2026, 12, 20),
            )
        )


def next_day(db: Session) -> None:
    """서버의 예약 실행이 매일 부른다. 알림은 설정한 알림 시각부터 보인다 (F-20-04)."""
    try:
        result = run_next_day(db, is_auto=True)
    except ApiError as error:
        raise SystemExit(error.detail) from None
    db.commit()
    print(f"새 경고 {result.new_warnings}건, 새 주의 {result.new_cautions}건")
    finish_next_day(result.base_date)


def export_openapi(path: Path) -> None:
    """화면의 타입을 만드는 데 쓰는 파일을 저장한다."""
    from app.main import create_app

    schema = create_app(Config(app_env="dev")).openapi()
    path.write_text(json.dumps(schema, ensure_ascii=False, indent=2), encoding="utf-8")


DB_COMMANDS = {
    "seed-dev": seed_dev,
    "load": load_data,
    "next-day": next_day,
    "backfill": backfill,
}


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("seed-dev", help="개발용 계정과 기준일 넣기")
    commands.add_parser("make-sample", help="가상 데이터 만들기")
    commands.add_parser("load", help="점검하고 적재하기")
    commands.add_parser("next-day", help="다음 날로 넘기고 탐지하기")
    commands.add_parser("backfill", help="시작일 이전을 미리 탐지하기")
    export = commands.add_parser("export-openapi", help="화면 타입용 파일 저장하기")
    export.add_argument("path", type=Path)
    args = parser.parse_args()

    if args.command == "export-openapi":
        export_openapi(args.path)
    elif args.command == "make-sample":
        make_sample()
    else:
        with Session(get_engine()) as db:
            DB_COMMANDS[args.command](db)
            db.commit()
    print(f"{args.command} 끝")


if __name__ == "__main__":
    main()
