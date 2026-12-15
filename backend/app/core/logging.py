"""서버 기록. backend/logs/app.log에 남기고 추적 번호로 찾는다."""

import logging
from datetime import datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path

from app.core.clock import KST
from app.core.config import BACKEND_DIR

LOG_DIR = BACKEND_DIR / "logs"


class KstFormatter(logging.Formatter):
    def formatTime(self, record: logging.LogRecord, datefmt: str | None = None) -> str:
        return datetime.fromtimestamp(record.created, KST).strftime("%Y-%m-%d %H:%M:%S")


def setup_logging(log_dir: Path = LOG_DIR) -> None:
    logger = logging.getLogger("app")
    if any(isinstance(h, RotatingFileHandler) for h in logger.handlers):
        return
    log_dir.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(
        log_dir / "app.log", maxBytes=5_000_000, backupCount=3, encoding="utf-8"
    )
    handler.setFormatter(KstFormatter("%(asctime)s %(levelname)s %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
