"""설정. 값은 저장소 맨 위의 .env와 환경 변수에서 읽는다."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    # hide_input_in_errors: 설정이 빠졌을 때 나오는 오류 글에 다른 값(비밀번호)이 섞이지 않게 한다.
    model_config = SettingsConfigDict(
        env_file=ROOT_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    db_host: str
    db_port: int
    db_name: str = Field(min_length=1)
    db_user: str = Field(min_length=1)
    db_password: SecretStr
    test_db_name: str = Field(min_length=1)
    frontend_origin: str
    cookie_secure: bool
    # 올린 결과 Excel을 두는 곳. 상대 경로는 저장소 맨 위에서 본다. 주지 않으면 backend/storage/results
    result_storage_dir: Path = BACKEND_DIR / "storage" / "results"

    @field_validator("result_storage_dir")
    @classmethod
    def _from_root(cls, value: Path) -> Path:
        return value if value.is_absolute() else ROOT_DIR / value

    @field_validator("frontend_origin")
    @classmethod
    def _no_last_slash(cls, value: str) -> str:
        return value.rstrip("/")

    def database_url(self, database: str | None = None) -> URL:
        return URL.create(
            "mysql+pymysql",
            username=self.db_user,
            password=self.db_password.get_secret_value(),
            host=self.db_host,
            port=self.db_port,
            database=database or self.db_name,
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
