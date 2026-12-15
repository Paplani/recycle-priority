"""재생 응답의 본문을 다시 쓴다 (설계.md 4.9절, NFR-11).

원본이 그대로인 동안에는 한 번 만든 본문을 서버 메모리에서 준다. 원본은 다른 프로세스(load-raw, reload-raw)가
바꾸므로, 부를 때마다 DB에서 원본의 표시(_version)를 읽어 본문을 만들 때의 표시와 같을 때만 다시 쓴다.
"""

import gzip
from dataclasses import dataclass
from threading import Lock
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import RawBin, RawBinCollection, RawBinMeasurement, RawFile
from app.schemas.replay import NoRawOut, ReplayOut
from app.services import replay

_GZIP_LEVEL = 6  # 9는 크기가 거의 같고 더 오래 걸린다


@dataclass(frozen=True)
class ReplayBody:
    version: tuple[Any, ...]
    plain: bytes
    packed: bytes  # gzip


_saved: ReplayBody | None = None  # 마지막에 만든 것 하나만 둔다
_making = Lock()


def _version(db: Session) -> tuple[Any, ...]:
    """원본의 표시: 넣은 파일의 줄과 원본 표 세 개의 마지막 ID.

    ID는 다시 쓰이지 않으므로 원본을 다시 넣으면 내용이나 시각(초)이 같아도 마지막 ID가 커지고, 모두 지우면 빈다.
    """
    files = db.execute(
        select(RawFile.id, RawFile.file_name, RawFile.sha256, RawFile.row_count, RawFile.loaded_at).order_by(RawFile.id)
    ).all()
    last_ids = db.execute(
        select(*(select(func.max(m.id)).scalar_subquery() for m in (RawBin, RawBinMeasurement, RawBinCollection)))
    ).one()
    return (*map(tuple, files), tuple(last_ids))


def _same(version: tuple[Any, ...]) -> ReplayBody | None:
    saved = _saved
    return saved if saved is not None and saved.version == version else None


def get(db: Session) -> ReplayBody:
    """지금 원본의 본문. 여럿이 함께 불러도 한 번만 만들고, 만들다 실패하면 아무것도 남기지 않는다."""
    global _saved
    version = _version(db)
    if body := _same(version):
        return body
    db.commit()  # 기다리는 동안 DB 연결을 잡고 있지 않는다
    with _making:
        if body := _same(version):  # 기다리는 동안 앞 사람이 만들었다
            return body
        # 표시와 자료를 한 시점의 것으로 읽는다. 읽는 도중 원본이 바뀌어도 새것과 옛것이 섞이지 않는다
        db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        version = _version(db)
        if body := _same(version):
            return body
        data = replay.read(db)
        out = NoRawOut() if data is None else ReplayOut.model_validate(data)
        plain = out.model_dump_json().encode()
        _saved = ReplayBody(version, plain, gzip.compress(plain, compresslevel=_GZIP_LEVEL, mtime=0))
        return _saved
