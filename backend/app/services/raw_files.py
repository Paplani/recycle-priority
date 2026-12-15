"""원본을 DB에 넣기 (설계.md 3.4절). 세 파일을 한 트랜잭션으로 넣는다."""

from typing import Any

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.error_codes import ERRORS
from app.core.errors import AppError
from app.models import RawBin, RawBinCollection, RawBinMeasurement, RawFile, RawLoadError
from app.models.base import Base
from app.services.raw_csv import SPECS, RawData, sha256_of

# 한 번에 보내는 줄 수
CHUNK = 5_000


def loaded(db: Session) -> dict[str, RawFile]:
    return {file.file_name: file for file in db.scalars(select(RawFile))}


def check_not_loaded(db: Session, contents: dict[str, bytes]) -> None:
    """이미 넣었으면 멈춘다(설계.md 4.8절, Q-209).

    폴더의 파일을 처음 넣은 것과 내용(SHA-256)으로 견줘, 하나라도 다르면 IMPORT_CHANGED
    (`{file}`은 다른 파일 이름들, reload-raw와 같음), 모두 같을 때만 ALREADY_IMPORTED.
    """
    files = loaded(db)
    if not files:
        return
    changed = changed_files(db, contents)
    if changed:
        message = ERRORS["IMPORT_CHANGED"].message.format(file=", ".join(changed))
        raise AppError("IMPORT_CHANGED", message=message)
    done = [
        ERRORS["ALREADY_IMPORTED"].message.format(
            file=spec.file_name, first_loaded_at=f"{files[spec.file_name].first_loaded_at:%Y-%m-%d}"
        )
        for spec in SPECS
        if spec.file_name in files
    ]
    raise AppError("ALREADY_IMPORTED", message="\n".join(done))


def _insert(db: Session, model: type[Base], rows: list[dict[str, Any]], common: dict[str, Any]) -> None:
    for start in range(0, len(rows), CHUNK):
        db.execute(insert(model.__table__), [{**common, **row} for row in rows[start : start + CHUNK]])


def _insert_rows(db: Session, files: dict[str, RawFile], parsed: dict[str, RawData]) -> None:
    for spec in SPECS:
        file, data = files[spec.file_name], parsed[spec.file_name]
        _insert(db, spec.model, data.rows, {"file_id": file.id, "loaded_at": file.loaded_at})
        _insert(db, RawLoadError, data.errors, {"file_id": file.id, "created_at": file.loaded_at})


def load(db: Session, contents: dict[str, bytes], parsed: dict[str, RawData]) -> None:
    check_not_loaded(db, contents)
    now = clock.now_kst()
    files = {
        name: RawFile(
            file_name=name,
            sha256=sha256_of(contents[name]),
            row_count=data.row_count,
            first_loaded_at=now,
            loaded_at=now,
        )
        for name, data in parsed.items()
    }
    db.add_all(files.values())
    db.flush()
    _insert_rows(db, files, parsed)


def changed_files(db: Session, contents: dict[str, bytes]) -> list[str]:
    """처음 넣은 것과 내용이 다른 파일(넣은 파일만 견줌)"""
    files = loaded(db)
    return [
        name for name, content in contents.items() if name in files and files[name].sha256 != sha256_of(content)
    ]


def reload(db: Session, parsed: dict[str, RawData]) -> None:
    """지우고 다시 넣는다. 파일의 줄(ID, SHA-256, 처음 넣은 날)은 남긴다."""
    for model in (RawBinMeasurement, RawBinCollection, RawBin, RawLoadError):
        db.execute(delete(model))
    files = loaded(db)
    now = clock.now_kst()
    for name, data in parsed.items():
        files[name].loaded_at = now
        files[name].row_count = data.row_count
    db.flush()
    _insert_rows(db, files, parsed)
