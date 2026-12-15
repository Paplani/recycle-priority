"""원본 넣기, 지우고 다시 넣기"""

from pathlib import Path

from sqlalchemy.orm import Session

from app.cli.console import CommandError, hold_commands
from app.core.db import transaction
from app.core.error_codes import ERRORS
from app.core.errors import AppError
from app.services import raw_csv, raw_files
from app.services.raw_csv import SPECS, RawData


def _report(parsed: dict[str, RawData], done: str) -> None:
    for name, data in parsed.items():
        print(f"{done}: {name} {len(data.rows):,}줄 (따로 남긴 줄 {len(data.errors):,})")


def load_raw(folder: Path) -> None:
    # 이미 넣었으면 내용을 견줘야 하므로 파일을 먼저 읽는다(설계.md 4.8절, Q-209).
    contents = raw_csv.read_bytes(folder)
    with transaction() as db:
        raw_files.check_not_loaded(db, contents)
    parsed = raw_csv.parse_all(contents)
    with transaction() as db:
        hold_commands(db)
        raw_files.load(db, contents, parsed)
    _report(parsed, "넣음")


def _check_same(db: Session, contents: dict[str, bytes]) -> None:
    files = raw_files.loaded(db)
    if any(spec.file_name not in files for spec in SPECS):
        raise CommandError("넣은 원본이 없습니다. load-raw를 먼저 실행하세요.")
    changed = raw_files.changed_files(db, contents)
    if changed:
        message = ERRORS["IMPORT_CHANGED"].message.format(file=", ".join(changed))
        raise AppError("IMPORT_CHANGED", message=message)


def reload_raw(folder: Path) -> None:
    contents = raw_csv.read_bytes(folder)
    with transaction() as db:
        _check_same(db, contents)
    parsed = raw_csv.parse_all(contents)
    with transaction() as db:
        hold_commands(db)
        _check_same(db, contents)
        raw_files.reload(db, parsed)
    _report(parsed, "다시 넣음")
