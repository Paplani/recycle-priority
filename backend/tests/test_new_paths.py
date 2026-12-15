"""깃허브 판에서 더한 주소 다섯의 메뉴 끔·접근 거둠(403)과, 대기를 지운 직후의 예정일 지남 수(설계.md 4.9절)"""

from datetime import datetime

import pytest
from sqlalchemy import delete, select, update

from app.core.db import transaction
from app.models import Menu, QueueItem, RolePermission, User
from tests.test_dashboard import FORBIDDEN, bin_row

DAY28 = datetime(2026, 11, 28)
QUEUE, OVERDUE_COUNT = "/api/admin/queue", "/api/admin/queue/count"
MENUS = {
    "/api/replay": "REPLAY",
    "/api/bins/export": "BINS",
    "/api/admin/queue/export": "QUEUE",
    "/api/admin/inspections/count": "ACTIONS",
    OVERDUE_COUNT: "QUEUE",
}


@pytest.fixture
def boss(make_user, browser, save_result, fake_clock):
    """오늘은 2026-12-11. 최고관리자, 반영된 결과 하나, 예정일이 지난 대기 둘. 끝나면 대기를 지운다(회원보다 먼저)."""
    fake_clock.now = datetime(2026, 12, 11, 9, 0, 0)
    make_user("boss1", "SUPER")
    save_result(DAY28, [bin_row("B001")], [])
    with transaction() as db:
        owner = db.scalar(select(User.id).where(User.login_id == "boss1"))
        for bin_id in ("B001", "B002"):
            db.add(
                QueueItem(
                    bin_id=bin_id, bin_name=bin_id, zone_id="Z1", zone_name="Z1 이름", period_start=DAY28,
                    assignee="김수거", due_date=datetime(2026, 12, 10), status="WAITING", created_by=owner,
                    open_key=bin_id,
                )  # fmt: skip
            )
    yield browser("boss1")
    with transaction() as db:
        db.execute(delete(QueueItem))


def statuses(who, version: str) -> dict[str, int]:
    """다섯 주소의 상태 코드. 403이면 본문도 본다."""
    found = {}
    for path in MENUS:
        params = {"period_start": str(DAY28), "result_version": version} if path == "/api/bins/export" else None
        answer = who.client.get(path, params=params)
        if answer.status_code == 403:
            assert answer.json() == FORBIDDEN
            assert "content-disposition" not in answer.headers
        found[path] = answer.status_code
    return found


def version_of(who) -> str:
    return who.client.get("/api/bins", params={"period_start": str(DAY28)}).json()["result_version"]


def closed(menu: str) -> dict[str, int]:
    return {path: 403 if code == menu else 200 for path, code in MENUS.items()}


@pytest.mark.parametrize("menu", sorted(set(MENUS.values())))
def test_메뉴를_끄면_최고관리자도_403이고_켜면_다시_열린다(boss, menu):
    version = version_of(boss)
    assert set(statuses(boss, version).values()) == {200}
    for on in (False, True):
        with transaction() as db:
            db.execute(update(Menu).where(Menu.code == menu).values(is_active=on))
        assert statuses(boss, version) == (closed("") if on else closed(menu))


@pytest.mark.parametrize("menu", sorted(set(MENUS.values())))
def test_접근만_거두면_조회와_다운로드가_켜져_있어도_403(boss, set_permission, menu):
    version = version_of(boss)
    set_permission("SUPER", menu, "ACCESS", False)
    with transaction() as db:
        granted = set(
            db.scalars(
                select(RolePermission.action)
                .join(Menu, Menu.id == RolePermission.menu_id)
                .where(Menu.code == menu, RolePermission.role == "SUPER", RolePermission.granted.is_(True))
            )
        )
    assert "ACCESS" not in granted and "READ" in granted
    assert ("DOWNLOAD" in granted) == (menu in ("BINS", "QUEUE"))
    assert statuses(boss, version) == closed(menu)
    set_permission("SUPER", menu, "ACCESS", True)
    assert set(statuses(boss, version).values()) == {200}


def test_더49_예정일이_지난_대기를_지운_직후_수가_1_준다(boss):
    def count() -> int:
        answer = boss.get(OVERDUE_COUNT)
        assert answer.status_code == 200
        return answer.json()["overdue"]

    assert count() == 2
    item_id = boss.get(QUEUE).json()["items"][0]["id"]
    answer = boss.send("DELETE", f"{QUEUE}/{item_id}")
    assert answer.status_code == 204, answer.text
    assert count() == 1
