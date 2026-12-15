"""DB 연결과 트랜잭션."""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated

from fastapi import Depends
from sqlalchemy import URL, Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

_engine: Engine | None = None
_session_factory = sessionmaker(autoflush=False, expire_on_commit=False)


def make_engine(url: URL) -> Engine:
    engine = create_engine(
        url,
        isolation_level="READ COMMITTED",
        pool_size=20,
        max_overflow=20,
        pool_pre_ping=True,
        # 오류 글에 넣은 값이 보이지 않게 한다.
        hide_parameters=True,
        connect_args={"charset": "utf8mb4", "connect_timeout": 3},
    )

    # SQLAlchemy가 연결할 때 SET NAMES를 보내 글자 비교 규칙을 바꾼다. 그 뒤에 다시 정한다.
    @event.listens_for(engine, "connect")
    def set_connection_rules(connection, _record) -> None:
        with connection.cursor() as cursor:
            cursor.execute("SET NAMES utf8mb4 COLLATE utf8mb4_bin, time_zone = '+09:00'")

    return engine


def set_engine(engine: Engine | None) -> None:
    """쓸 DB를 바꾼다. 시험에서 시험용 DB로 바꿀 때 쓴다."""
    global _engine
    _engine = engine


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        _engine = make_engine(get_settings().database_url())
    return _engine


@contextmanager
def transaction() -> Iterator[Session]:
    """트랜잭션 하나. 잘 끝나면 저장하고, 오류가 나면 되돌린다."""
    session = _session_factory(bind=get_engine())
    try:
        yield session
        session.commit()
    except BaseException:
        session.rollback()
        raise
    finally:
        session.close()


def get_db() -> Iterator[Session]:
    with transaction() as session:
        yield session


# scope="function": 응답을 보내기 전에 저장한다. 저장에 실패했는데 200을 보내는 일을 막는다.
DbSession = Annotated[Session, Depends(get_db, scope="function")]
