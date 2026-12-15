"""새 메뉴와 권한 줄의 마이그레이션(설계.md 3.2절)

0004: 목록·대기 목록 CSV의 다운로드(FR-33, 더-46, Q-248). 0005: 지난 자료 재생 메뉴(FR-32, 더-43, Q-242)
"""

from datetime import datetime

import pytest
from alembic import command
from sqlalchemy import text

from tests.conftest import alembic_config

FIRST = {
    ("BINS", "SUPER"): True, ("BINS", "MIDDLE"): True, ("BINS", "GENERAL"): True, ("BINS", "USER"): True,
    ("QUEUE", "SUPER"): True, ("QUEUE", "MIDDLE"): False, ("QUEUE", "GENERAL"): False,
}  # fmt: skip
ROWS = text(
    "SELECT m.code, p.role, p.action, p.granted, p.updated_at"
    " FROM role_permissions p JOIN menus m ON m.id = p.menu_id"
)


@pytest.fixture
def connection(engine):
    """마이그레이션을 돌려 보는 연결. 0004와 0005는 줄만 넣고 지우므로 시험이 끝나면 모두 되돌린다."""
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))  # 트랜잭션을 먼저 열어 alembic이 저장하지 않게 한다
        yield connection
        connection.rollback()


def permissions(connection) -> dict[tuple[str, str, str], tuple[bool, datetime]]:
    return {(r[0], r[1], r[2]): (bool(r[3]), r[4]) for r in connection.execute(ROWS)}


def new_rows(connection) -> dict[tuple[str, str], bool]:
    return {
        (menu, role): granted
        for (menu, role, action), (granted, _) in permissions(connection).items()
        if action == "DOWNLOAD" and menu in ("BINS", "QUEUE")
    }


def test_더46_처음_다운로드_권한은_목록_네_역할_대기_목록_최고관리자만(connection):
    # 사용자에게는 대기 목록 다운로드 줄이 없다(줄 수 없는 권한)
    assert new_rows(connection) == FIRST


def test_0004를_되돌리면_그_줄만_지우고_다시_올리면_다른_줄은_그대로(connection):
    config = alembic_config(connection)
    command.downgrade(config, "0004")  # 0005의 줄은 따로 본다
    before = permissions(connection)
    command.downgrade(config, "0003")
    without = permissions(connection)
    assert new_rows(connection) == {}
    assert set(before) - set(without) == {(menu, role, "DOWNLOAD") for menu, role in FIRST}
    assert ("RESULTS", "SUPER", "DOWNLOAD") in without
    command.upgrade(config, "0004")
    after = permissions(connection)
    assert new_rows(connection) == FIRST
    assert {key: after[key] for key in without} == without


def test_0004는_있는_줄을_덮어쓰지_않는다(connection):
    config = alembic_config(connection)
    command.downgrade(config, "0003")
    old = datetime(2026, 12, 1, 9, 0, 0)
    add = text(
        "INSERT INTO role_permissions (role, menu_id, action, granted, updated_at)"
        " SELECT :role, id, 'DOWNLOAD', :granted, :at FROM menus WHERE code = :code"
    )
    # 처음 값과 반대로 바꿔 둔 줄
    connection.execute(add, {"code": "BINS", "role": "USER", "granted": False, "at": old})
    connection.execute(add, {"code": "QUEUE", "role": "MIDDLE", "granted": True, "at": old})
    logs = connection.scalar(text("SELECT COUNT(*) FROM permission_logs"))
    command.upgrade(config, "0004")
    assert new_rows(connection) == {**FIRST, ("BINS", "USER"): False, ("QUEUE", "MIDDLE"): True}
    rows = permissions(connection)
    assert rows["BINS", "USER", "DOWNLOAD"] == (False, old) and rows["QUEUE", "MIDDLE", "DOWNLOAD"] == (True, old)
    assert connection.scalar(text("SELECT COUNT(*) FROM permission_logs")) == logs  # 처음 넣는 값은 기록하지 않는다


def test_받기_권한이_로그인한_사람의_메뉴에_보인다(make_user, browser):
    for role, bins, queue in (
        ("SUPER", True, True), ("MIDDLE", True, None), ("GENERAL", True, None), ("USER", True, None),
    ):  # fmt: skip
        login_id = f"u_{role.lower()}"
        make_user(login_id, role)
        menus = {m["code"]: m["actions"] for m in browser(login_id).get("/api/auth/me").json()["menus"]}
        assert ("DOWNLOAD" in menus["BINS"]) is bins
        assert ("DOWNLOAD" in menus["QUEUE"] if "QUEUE" in menus else None) is queue


# ---------- 0005 지난 자료 재생 ----------

ROLES = ("SUPER", "MIDDLE", "GENERAL", "USER")
REPLAY_ROWS = {(role, action): True for role in ROLES for action in ("ACCESS", "READ")}
OLD = datetime(2026, 12, 1, 9, 0, 0)


def menus(connection) -> dict[str, tuple]:
    """code → (이름, 주소, 구역, 순서, 켜짐, 고정, 메뉴 줄에 보임). 화면에 보이는 차례대로"""
    rows = connection.execute(
        text("SELECT code, name, path, area, sort_order, is_active, is_fixed, in_nav FROM menus ORDER BY sort_order, id")
    )
    return {row[0]: tuple(row[1:]) for row in rows}


def orders(connection) -> dict[str, int]:
    return {code: row[3] for code, row in menus(connection).items()}


def set_order(connection, code: str, sort_order: int) -> None:
    connection.execute(text("UPDATE menus SET sort_order = :n WHERE code = :code"), {"n": sort_order, "code": code})


def replay_rows(connection) -> dict[tuple[str, str], bool]:
    rows = permissions(connection).items()
    return {(role, action): granted for (menu, role, action), (granted, _) in rows if menu == "REPLAY"}


def count(connection, table: str) -> int:
    return connection.scalar(text(f"SELECT COUNT(*) FROM {table}"))


def test_더43_재생_메뉴는_대시보드_다음이고_네_역할의_접근과_조회만_켜져_있다(connection):
    found = menus(connection)
    assert found["REPLAY"] == ("지난 자료 재생", "/replay", "USER", 2, 1, 0, 1)
    assert list(found)[:3] == ["DASHBOARD", "REPLAY", "BINS"]
    assert sorted(orders(connection).values()) == list(range(1, 13))
    assert replay_rows(connection) == REPLAY_ROWS
    assert count(connection, "permission_logs") == 0  # 처음 넣는 값은 기록하지 않는다


def test_0005를_되돌리고_다시_올리면_다른_메뉴와_권한은_그대로(connection):
    config = alembic_config(connection)
    before, before_rows = menus(connection), permissions(connection)
    command.downgrade(config, "0004")
    without = menus(connection)
    assert set(before) - set(without) == {"REPLAY"}
    assert [row[3] for row in without.values()] == list(range(1, 12))  # 순서를 당긴다
    assert permissions(connection) == {key: row for key, row in before_rows.items() if key[0] != "REPLAY"}
    command.upgrade(config, "0005")
    assert menus(connection) == before
    after = permissions(connection)
    assert replay_rows(connection) == REPLAY_ROWS
    assert {key: row for key, row in after.items() if key[0] != "REPLAY"} == {
        key: row for key, row in before_rows.items() if key[0] != "REPLAY"
    }


def test_0005는_관리자가_바꾼_순서와_값을_지킨다(connection):
    config = alembic_config(connection)
    command.downgrade(config, "0004")
    # 대시보드를 가운데로, 나머지는 띄엄띄엄. RAW와 ACTIONS는 같은 순서
    changed = {"QUEUE": 0, "DASHBOARD": 40, "BINS": 41, "RAW": 70, "ACTIONS": 70, "MEMBERS": 9998}
    for code, order in changed.items():
        set_order(connection, code, order)
    connection.execute(text("UPDATE menus SET name = '원본 보기', is_active = 0 WHERE code = 'RAW'"))
    before, before_rows = menus(connection), permissions(connection)
    command.upgrade(config, "0005")
    after = menus(connection)
    assert after["REPLAY"][3] == 41
    assert [code for code in after if code != "REPLAY"] == list(before)  # 앞뒤는 그대로
    for code, row in before.items():
        moved = row[3] + (row[3] > 40)
        assert after[code] == (*row[:3], moved, *row[4:]), code
    assert after["MEMBERS"][3] == 9999
    assert {key: row for key, row in permissions(connection).items() if key[0] != "REPLAY"} == before_rows
    command.downgrade(config, "0004")
    assert menus(connection) == before


@pytest.mark.parametrize("code", ["QUEUE", "DASHBOARD"])
def test_0005는_순서가_9999를_넘게_되면_멈추고_아무것도_바꾸지_않는다(connection, code):
    config = alembic_config(connection)
    command.downgrade(config, "0004")
    set_order(connection, code, 9999)
    before, before_rows = menus(connection), permissions(connection)
    with pytest.raises(RuntimeError, match="9999"):
        command.upgrade(config, "0005")
    assert (menus(connection), permissions(connection)) == (before, before_rows)
    assert connection.scalar(text("SELECT version_num FROM alembic_version")) == "0004"


def test_0005는_있는_메뉴와_권한_줄을_덮어쓰지_않는다(connection):
    config = alembic_config(connection)
    command.downgrade(config, "0004")
    connection.execute(
        text(
            "INSERT INTO menus (code, name, path, area, sort_order, is_active, is_fixed, in_nav)"
            " VALUES ('REPLAY', '재생', '/replay', 'USER', 30, 0, 0, 1)"
        )
    )
    connection.execute(
        text(
            "INSERT INTO role_permissions (role, menu_id, action, granted, updated_at)"
            " SELECT 'USER', id, 'READ', 0, :at FROM menus WHERE code = 'REPLAY'"
        ),
        {"at": OLD},
    )
    before = menus(connection)
    command.upgrade(config, "0005")
    assert menus(connection) == before  # 이미 있으면 뒤 메뉴도 밀지 않는다
    assert replay_rows(connection) == {**REPLAY_ROWS, ("USER", "READ"): False}
    assert permissions(connection)["REPLAY", "USER", "READ"] == (False, OLD)


def test_0005를_되돌리면_재생의_위임과_변경_기록도_지운다(connection):
    config = alembic_config(connection)
    user = {"at": OLD}
    connection.execute(
        text(
            "INSERT INTO users (login_id, display_name, password_hash, role, status, join_route, created_at, updated_at)"
            " VALUES ('mid_0005', '김하나', 'x', 'MIDDLE', 'ACTIVE', 'SELF', :at, :at)"
        ),
        user,
    )
    for code in ("REPLAY", "BINS"):
        connection.execute(
            text(
                "INSERT INTO delegations (grantee_id, target_role, menu_id, action, is_active, granted_by, created_at)"
                " SELECT u.id, 'GENERAL', m.id, 'READ', 1, u.id, :at FROM users u JOIN menus m"
                " WHERE u.login_id = 'mid_0005' AND m.code = :code"
            ),
            {**user, "code": code},
        )
        connection.execute(
            text(
                "INSERT INTO permission_logs (kind, target_role, menu_id, action, change_type, created_at)"
                " SELECT 'PERMISSION', 'USER', id, 'READ', 'OFF', :at FROM menus WHERE code = :code"
            ),
            {**user, "code": code},
        )
    command.downgrade(config, "0004")
    assert (count(connection, "delegations"), count(connection, "permission_logs")) == (1, 1)  # BINS 것만 남음
    assert "REPLAY" not in menus(connection)


def test_0005를_되돌릴_때_같은_순서의_메뉴가_있으면_앞뒤를_지킨다(connection):
    config = alembic_config(connection)
    set_order(connection, "QUEUE", 2)  # 재생과 같은 순서
    before = [code for code in menus(connection) if code != "REPLAY"]
    command.downgrade(config, "0004")
    assert list(menus(connection)) == before
