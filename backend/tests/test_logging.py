"""시험이 실제 서버 기록(backend/logs/app.log)을 바꾸지 않는지. 관문 ③ 뒤 qa가 찾은 문제의 회귀 시험."""

import hashlib
import inspect
import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import BACKEND_DIR, get_settings
from app.core.logging import LOG_DIR, KstFormatter, setup_logging

PROBE = "/api/log-probe-regression"


def fingerprint(path: Path) -> tuple[int, str] | None:
    if not path.exists():
        return None
    return path.stat().st_size, hashlib.sha256(path.read_bytes()).hexdigest()


def file_handlers() -> list[RotatingFileHandler]:
    return [h for h in logging.getLogger("app").handlers if isinstance(h, RotatingFileHandler)]


def test_서버를_켜고_요청해도_실제_기록_파일은_그대로다(app, test_log_dir, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "result_storage_dir", tmp_path / "results")
    real = LOG_DIR / "app.log"
    before = fingerprint(real)
    with TestClient(app) as client:  # lifespan의 setup_logging()까지 돈다
        client.get(PROBE)
    for handler in file_handlers():
        handler.flush()
    assert fingerprint(real) == before
    assert PROBE in (test_log_dir / "app.log").read_text(encoding="utf-8")
    for handler in file_handlers():
        assert Path(handler.baseFilename).parent != LOG_DIR


def test_실제_서버의_기록_설정은_그대로다(test_log_dir):
    # 시험은 같은 setup_logging()으로 폴더만 바꿔 붙인다. 실제 서버는 기본 폴더를 쓴다.
    assert LOG_DIR == BACKEND_DIR / "logs"
    assert inspect.signature(setup_logging).parameters["log_dir"].default == LOG_DIR
    [handler] = file_handlers()
    assert Path(handler.baseFilename) == test_log_dir / "app.log"
    assert handler.maxBytes == 5_000_000 and handler.backupCount == 3
    assert isinstance(handler.formatter, KstFormatter)
    assert handler.formatter._fmt == "%(asctime)s %(levelname)s %(message)s"
    assert logging.getLogger("app").level == logging.INFO
