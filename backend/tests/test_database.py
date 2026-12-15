"""DB 설정과 표, 처음 메뉴와 권한"""

import pytest
from alembic import command
from sqlalchemy import inspect, select, text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app.core.clock import now_kst
from app.core.db import transaction
from app.models import Base, Menu, RolePermission, User
from tests.conftest import alembic_config, check_test_db_name, lock_wait_session


def test_연결_설정이_설계와_같다(db):
    def value(name):
        return db.scalar(text(f"SELECT @@{name}"))

    assert value("transaction_isolation") == "READ-COMMITTED"
    assert value("innodb_snapshot_isolation") == 0
    assert value("collation_connection") == "utf8mb4_bin"
    assert value("time_zone") == "+09:00"
    db_now = db.scalar(text("SELECT NOW()"))
    assert abs((db_now - now_kst()).total_seconds()) < 5


def test_앱_DB_이름이면_시험을_멈춘다():
    for bad in ("recycle", "", None, "test_recycle"):
        with pytest.raises(pytest.exit.Exception):
            check_test_db_name(bad, "recycle")
    with pytest.raises(pytest.exit.Exception):
        check_test_db_name("same_test", "same_test")
    check_test_db_name("recycle_test", "recycle")


def test_모델과_DB_표가_같다(engine):
    with engine.begin() as connection:
        command.check(alembic_config(connection))
    names = set(inspect(engine).get_table_names()) - {"alembic_version"}
    assert names == set(Base.metadata.tables)
    # 설계.md 3.1~3.5절에 적힌 표: 4 + 4 + 6 + 5 + 4
    assert len(names) == 23


def test_모든_표의_글자와_비교_규칙(db):
    rows = db.execute(
        text(
            "SELECT table_name, table_collation, engine FROM information_schema.tables "
            "WHERE table_schema = DATABASE() AND table_name <> 'alembic_version'"
        )
    ).all()
    assert {(r[1], r[2]) for r in rows} == {("utf8mb4_bin", "InnoDB")}
    columns = db.execute(
        text(
            "SELECT DISTINCT collation_name FROM information_schema.columns WHERE table_schema = DATABASE() "
            "AND collation_name IS NOT NULL AND table_name <> 'alembic_version'"
        )
    ).scalars()
    assert set(columns) == {"utf8mb4_bin"}


def new_user(login_id="kim", **values):
    base = dict(display_name="김", role="USER", status="ACTIVE", join_route="SELF")
    return User(login_id=login_id, **{**base, **values})


def test_아이디와_이메일은_겹칠_수_없고_빈_이메일은_된다(db):
    db.add_all([new_user("a"), new_user("b"), new_user("c", email="c@x.kr")])
    db.flush()
    for bad in (new_user("a"), new_user("d", email="c@x.kr")):
        with pytest.raises(IntegrityError), db.begin_nested():
            db.add(bad)
            db.flush()


def test_대소문자를_구분한다(db):
    db.add_all([new_user("abc"), new_user("ABC")])
    db.flush()
    assert db.scalar(select(User.login_id).where(User.login_id == "abc")) == "abc"


def test_정하지_않은_역할은_들어가지_않는다(db):
    with pytest.raises((IntegrityError, OperationalError)):
        db.add(new_user("z", role="KING"))
        db.flush()


def test_오류가_나면_되돌린다(engine):
    with pytest.raises(RuntimeError), transaction() as session:
        session.add(new_user("rollback_me"))
        session.flush()
        raise RuntimeError
    with Session(engine) as session:
        assert session.scalar(select(User).where(User.login_id == "rollback_me")) is None


# 설계.md 3.2절의 표. +는 켜짐, △는 꺼짐, –는 줄 없음
EXPECTED = {
    "DASHBOARD": ("ACCESS READ", "+", "+", "+", "+"),
    "REPLAY": ("ACCESS READ", "+", "+", "+", "+"),
    "BINS": ("ACCESS READ DOWNLOAD", "+", "+", "+", "+"),
    "INSPECTIONS": ("ACCESS READ CREATE", "–", "–", "–", "+"),
    "CHATBOT": ("ACCESS READ", "+", "+", "+", "+"),
    "PRESETS": ("ACCESS READ CREATE", "+", "+", "+", "+"),
    "MEMBERS": ("ACCESS READ CREATE UPDATE STATUS", "+", "△", "△", "–"),
    "PERMISSIONS": ("ACCESS READ UPDATE", "+", "△", "△", "–"),
    "RESULTS": ("ACCESS READ CREATE APPLY DOWNLOAD", "+", "△", "△", "–"),
    "RAW": ("ACCESS READ", "+", "△", "△", "–"),
    "ACTIONS": ("ACCESS READ UPDATE", "+", "△", "△", "–"),
    "QUEUE": ("ACCESS READ CREATE UPDATE DOWNLOAD", "+", "△", "△", "–"),
}


def test_처음_권한이_설계의_표와_같다(db):
    expected = {
        (code, role, action): mark == "+"
        for code, (actions, *marks) in EXPECTED.items()
        for role, mark in zip(("SUPER", "MIDDLE", "GENERAL", "USER"), marks, strict=True)
        if mark != "–"
        for action in actions.split()
    }
    rows = db.execute(
        select(Menu.code, RolePermission.role, RolePermission.action, RolePermission.granted).join(
            Menu, Menu.id == RolePermission.menu_id
        )
    )
    assert {(r[0], r[1], r[2]): r[3] for r in rows} == expected


def test_처음_메뉴가_설계와_같다(db):
    menus = db.scalars(select(Menu).order_by(Menu.sort_order)).all()
    assert [m.code for m in menus] == list(EXPECTED)
    assert {m.code: m.path for m in menus} == {
        "DASHBOARD": "/dashboard",
        "REPLAY": "/replay",
        "BINS": "/bins",
        "INSPECTIONS": "/requests",
        "CHATBOT": None,
        "PRESETS": None,
        "MEMBERS": "/admin/members",
        "PERMISSIONS": "/admin/permissions",
        "RESULTS": "/admin/results",
        "RAW": "/admin/raw",
        "ACTIONS": "/admin/inspections",
        "QUEUE": "/admin/queue",
    }
    assert all(m.is_active for m in menus)
    assert [m.code for m in menus if m.is_fixed] == ["PERMISSIONS"]
    assert [m.code for m in menus if not m.in_nav] == ["CHATBOT", "PRESETS"]
    assert [m.code for m in menus if m.area == "USER"] == list(EXPECTED)[:6]


def test_표를_지웠다가_다시_만들_수_있다(engine):
    with engine.begin() as connection:
        config = alembic_config(connection)
        command.downgrade(config, "base")
        assert set(inspect(connection).get_table_names()) == {"alembic_version"}
        command.upgrade(config, "head")
    assert len(inspect(engine).get_table_names()) == 24


def test_락_기다리는_시간_설정이_풀의_다른_연결로_새지_않는다(engine):
    """시험이 바꾼 innodb_lock_wait_timeout이 풀에 남으면 뒤 시험의 서버 요청이 1초 만에 1205로 실패한다."""
    query = text("SELECT @@SESSION.innodb_lock_wait_timeout")

    def pooled_values() -> set[int]:
        # 풀에서 쉬는 연결을 모두 빌려 본다.
        connections = [engine.connect() for _ in range(engine.pool.checkedin() + 1)]
        try:
            return {connection.scalar(query) for connection in connections}
        finally:
            for connection in connections:
                connection.close()

    with engine.connect() as connection:
        default = connection.scalar(text("SELECT @@GLOBAL.innodb_lock_wait_timeout"))
    with lock_wait_session(engine, 1) as session:
        assert session.scalar(query) == 1
        session.rollback()  # 되돌려도 같은 연결을 쓴다
        assert session.scalar(query) == 1
    with pytest.raises(ZeroDivisionError), lock_wait_session(engine, 2) as session:
        session.scalar(query)
        1 / 0
    assert pooled_values() == {default}


def test_묶음_상태에_REPLACED가_있고_0003을_되돌릴_수_있다(make_user, engine):
    """마이그레이션 0003(Q-207): result_bundles.status의 값 검사에 REPLACED를 더함. 되돌리면 CANCELLED로 바꿈"""
    owner = make_user()
    add = text("INSERT INTO result_bundles (owner_id, status, created_at) VALUES (:owner, :status, NOW())")
    status = text("SELECT status FROM result_bundles WHERE owner_id = :owner")
    try:
        with engine.begin() as connection:
            connection.execute(add, {"owner": owner, "status": "REPLACED"})
        with pytest.raises((IntegrityError, OperationalError)), engine.begin() as connection:
            connection.execute(add, {"owner": owner, "status": "NOPE"})
        with engine.begin() as connection:
            config = alembic_config(connection)
            command.downgrade(config, "0002")
            assert connection.scalar(status, {"owner": owner}) == "CANCELLED"
            with pytest.raises((IntegrityError, OperationalError)), connection.begin_nested():
                connection.execute(add, {"owner": owner, "status": "REPLACED"})
            command.upgrade(config, "head")
        with engine.begin() as connection:
            connection.execute(add, {"owner": owner, "status": "REPLACED"})
            assert sorted(connection.scalars(status, {"owner": owner})) == ["CANCELLED", "REPLACED"]
    finally:
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM result_bundles WHERE owner_id = :owner"), {"owner": owner})
