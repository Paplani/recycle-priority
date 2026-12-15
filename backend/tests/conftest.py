"""시험 준비. 시험용 DB만 비우고 다시 만든다. 이름이 _test로 끝나지 않으면 멈춘다."""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import MetaData, delete, insert, select, text, update
from sqlalchemy.orm import Session

from app.core import clock
from app.core import db as app_db
from app.core.config import BACKEND_DIR, get_settings
from app.core.db import transaction
from app.core.logging import setup_logging
from app.core.security import hash_password
from app.models import (
    ActivePeriod, BinHourlyRow, BinLatestRow, Delegation, LoginLock, LoginSession, MemberLog, Menu,
    PermissionLog, ResultBundle, ResultFile, ResultFileError, RolePermission, User,
)  # fmt: skip
from main import create_app


def check_test_db_name(name: str | None, app_db_name: str) -> None:
    if not name or not name.endswith("_test") or name == app_db_name:
        pytest.exit("시험을 멈췄습니다: 시험용 DB 이름은 _test로 끝나고 앱 DB와 달라야 합니다.", 1)


def alembic_config(connection) -> Config:
    config = Config(BACKEND_DIR / "alembic.ini")
    config.attributes["connection"] = connection
    return config


def empty_database(connection, app_db_name: str) -> None:
    # 이름만 믿지 않고, 지금 실제로 연결된 DB를 한 번 더 본다.
    check_test_db_name(connection.scalar(text("SELECT DATABASE()")), app_db_name)
    found = MetaData()
    found.reflect(connection)
    connection.execute(text("SET FOREIGN_KEY_CHECKS = 0"))
    for table in found.tables.values():
        connection.execute(text(f"DROP TABLE `{table.name}`"))
    connection.execute(text("SET FOREIGN_KEY_CHECKS = 1"))


@pytest.fixture(scope="session", autouse=True)
def engine():
    settings = get_settings()
    check_test_db_name(settings.test_db_name, settings.db_name)
    test_engine = app_db.make_engine(settings.database_url(settings.test_db_name))
    app_db.set_engine(test_engine)
    with test_engine.begin() as connection:
        empty_database(connection, settings.db_name)
    with test_engine.begin() as connection:
        command.upgrade(alembic_config(connection), "head")
    yield test_engine
    test_engine.dispose()
    app_db.set_engine(None)


@pytest.fixture(scope="session", autouse=True)
def test_log_dir(tmp_path_factory):
    """시험의 서버 기록은 임시 폴더에 쓴다. 실제 기록 backend/logs/app.log는 건드리지 않는다.

    서버를 켜면(with TestClient(app)) lifespan의 setup_logging()이 실제 기록 파일을 붙이고, 그 뒤 시험의
    요청 기록이 모두 거기에 쌓였다. setup_logging()은 'app' 기록기에 돌려쓰기 파일이 이미 있으면 아무것도
    하지 않으므로, 같은 함수로 임시 폴더의 파일을 먼저 붙여 둔다. 형식·크기·개수는 실제 서버와 같다.
    """
    logger = logging.getLogger("app")
    level = logger.level
    before = list(logger.handlers)
    log_dir = tmp_path_factory.mktemp("logs")
    setup_logging(log_dir)
    yield log_dir
    for handler in [h for h in logger.handlers if h not in before]:
        logger.removeHandler(handler)
        handler.close()
    logger.setLevel(level)


@contextmanager
def lock_wait_session(engine, seconds: int) -> Iterator[Session]:
    """락을 기다리는 시간(innodb_lock_wait_timeout)을 바꾼 세션. 이 연결에만 쓰고, 끝나면 되돌린 뒤 풀에 돌려준다.

    SET SESSION은 연결에 남는다. 풀에서 빌린 연결에 바로 쓰면 rollback() 때 그 연결이 풀로 돌아가고
    되돌리는 SET은 다른 연결로 가서, 바뀐 값이 뒤 시험(서버 요청 포함)으로 샌다. 그래서 세션을 연결 하나에 묶는다.
    """
    with engine.connect() as connection:
        connection.execute(text(f"SET SESSION innodb_lock_wait_timeout = {int(seconds)}"))
        connection.commit()
        try:
            with Session(bind=connection) as session:
                yield session
        finally:
            try:
                if connection.in_transaction():
                    connection.rollback()
                connection.execute(text("SET SESSION innodb_lock_wait_timeout = DEFAULT"))
                connection.commit()
            except BaseException:
                connection.invalidate()  # 되돌리지 못한 연결은 풀에 돌려주지 않고 버린다
                raise


@pytest.fixture
def db(engine):
    """시험이 끝나면 되돌린다."""
    with Session(engine) as session:
        yield session
        session.rollback()


@pytest.fixture
def app():
    return create_app()


@pytest.fixture
def client(app):
    return TestClient(app)


@pytest.fixture
def origin() -> str:
    return get_settings().frontend_origin


PASSWORD = "correct horse 1"
NEW_PASSWORD = "battery staple 2"


class FakeClock:
    """시험에서 시각을 앞으로 보낸다."""

    def __init__(self) -> None:
        self.now = datetime(2026, 12, 3, 9, 0, 0)

    def forward(self, **values: int) -> None:
        self.now += timedelta(**values)


@pytest.fixture
def fake_clock(monkeypatch):
    fake = FakeClock()
    monkeypatch.setattr(clock, "now_kst", lambda: fake.now)
    return fake


@pytest.fixture
def members_db(engine):
    """회원과 권한을 저장하는 시험. 끝나면 회원을 지우고 메뉴와 권한을 되돌린다."""
    with transaction() as session:
        saved = {
            table: [dict(row) for row in session.execute(select(table)).mappings()]
            for table in (Menu.__table__, RolePermission.__table__)
        }
    yield
    with transaction() as session:
        for model in (MemberLog, PermissionLog, Delegation, LoginSession, LoginLock, User, RolePermission, Menu):
            session.execute(delete(model))
        for table, rows in saved.items():
            session.execute(insert(table), rows)


@pytest.fixture
def make_user(members_db):
    hashed = hash_password(PASSWORD)

    def make(login_id: str = "kim01", role: str = "USER", **values) -> int:
        user = User(
            login_id=login_id,
            display_name="김하나",
            email=f"{login_id}@example.com",
            password_hash=hashed,
            role=role,
            status=values.pop("status", "ACTIVE"),
            join_route="SELF",
            **values,
        )
        with transaction() as session:
            session.add(user)
            session.flush()
            return user.id

    return make


class Browser:
    """로그인한 브라우저 하나"""

    def __init__(self, app) -> None:
        self.client = TestClient(app, raise_server_exceptions=False)
        self.csrf = ""

    def log_in(self, login_id: str = "kim01", password: str = PASSWORD):
        response = self.client.post("/api/auth/login", json={"login_id": login_id, "password": password})
        if response.status_code == 200:
            self.csrf = self.client.get("/api/auth/csrf").json()["csrf_token"]
        return response

    def get(self, path: str):
        return self.client.get(path)

    def send(self, method: str, path: str, body=None, csrf: str | None = None, **options):
        headers = {"X-CSRF-Token": self.csrf if csrf is None else csrf, **options.pop("headers", {})}
        return self.client.request(method, path, json=body, headers=headers, **options)


@pytest.fixture
def browser(app):
    def make(login_id: str | None = None) -> Browser:
        new = Browser(app)
        if login_id is not None:
            assert new.log_in(login_id).status_code == 200
        return new

    return make


@pytest.fixture
def set_permission(members_db):
    def change(role: str, menu_code: str, action: str, granted: bool) -> None:
        menu_id = select(Menu.id).where(Menu.code == menu_code).scalar_subquery()
        with transaction() as session:
            result = session.execute(
                update(RolePermission)
                .where(
                    RolePermission.role == role,
                    RolePermission.menu_id == menu_id,
                    RolePermission.action == action,
                )
                .values(granted=granted)
            )
            assert result.rowcount == 1

    return change


RESULT_MODELS = (ActivePeriod, BinLatestRow, BinHourlyRow, ResultFileError, ResultFile, ResultBundle)


@pytest.fixture
def save_result(make_user):
    """반영된 결과를 DB에 바로 넣는다. 끝나면 지운다(회원보다 먼저)."""

    def save(start: datetime, latest: list[dict], hourly: list[dict], uploaded: datetime | None = None) -> None:
        end = start + timedelta(hours=12)
        uploaded = uploaded or datetime(2026, 12, 3, 10, 0, 0)
        with transaction() as session:
            owner = session.scalar(select(User.id).order_by(User.id).limit(1))
            assert owner is not None, "회원을 먼저 만든다"
            bundle = ResultBundle(
                owner_id=owner, period_start=start, period_end=end, status="APPLIED", ordered_at=uploaded
            )
            session.add(bundle)
            session.flush()
            files = [
                ResultFile(
                    bundle_id=bundle.id, kind=kind, pin=kind, original_name=f"{kind}.xlsx",
                    uploaded_at=uploaded, uploader_id=owner, status="APPLIED",
                )  # fmt: skip
                for kind in ("bin_latest", "bin_hourly")
            ]
            session.add_all(files)
            session.flush()
            session.add(
                ActivePeriod(
                    period_start=start, period_end=end, bundle_id=bundle.id,
                    latest_file_id=files[0].id, hourly_file_id=files[1].id,
                    ordered_at=uploaded, order_file_id=files[1].id,
                    applied_at=uploaded + timedelta(minutes=3),
                )  # fmt: skip
            )
            head = {"period_start": start, "period_end": end}
            for model, file, rows in ((BinLatestRow, files[0], latest), (BinHourlyRow, files[1], hourly)):
                if rows:
                    session.execute(insert(model), [{**head, **row, "saved_file_id": file.id} for row in rows])

    yield save
    with transaction() as session:
        for model in RESULT_MODELS:
            session.execute(delete(model))
