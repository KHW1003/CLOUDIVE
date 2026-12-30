"""환경변수로 받는 설정. 화면에서 바꾸는 공용 설정은 settings 폴더에 있다."""

from functools import lru_cache
from pathlib import Path
from typing import Literal, Self

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]


class Config(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_DIR / ".env", env_ignore_empty=True, extra="ignore"
    )

    app_env: Literal["dev", "test", "prod"] = "dev"
    database_url: str = "postgresql+psycopg://app:app@127.0.0.1:5432/cost"
    # 배포한 서비스의 주소. 예: https://example.com
    app_origin: str | None = None
    auto_next_day: bool = False

    llm_enabled: bool = False
    llm_api_key: SecretStr | None = None
    llm_model: str | None = None

    data_dir: Path = Path("_private/data")
    model_dir: Path = Path("_private/models")
    # 탐지에 쓰는 모델. 실행되지 않으면 그날은 통계 기준(stat)으로 판단한다
    detection_model: Literal["stat", "lightgbm", "chronos3", "iforest"] = "stat"
    # 모델 채점의 결과와 판정 화면 (docs/08)
    score_dir: Path = Path("_private/scores")

    # seed-dev 로 만드는 계정의 비밀번호. 비우면 임시 로그인만 쓸 수 있다
    demo_password: SecretStr | None = None

    @property
    def is_prod(self) -> bool:
        return self.app_env == "prod"

    @model_validator(mode="after")
    def check_prod(self) -> Self:
        if self.is_prod and not self.app_origin:
            raise ValueError("배포할 때는 APP_ORIGIN 이 필요합니다.")
        return self


@lru_cache
def get_config() -> Config:
    return Config()
