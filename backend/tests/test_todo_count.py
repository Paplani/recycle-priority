"""할 일 수(FR-34, 더-48·49·50, Q-253·256·272): 조치 요청의 새 요청 수와 대기 목록의 예정일 지남 수.

서버는 정확한 수를 준다. 99+로 줄이거나 0일 때 괄호를 숨기는 것은 화면이 한다.
"""

from datetime import datetime, timedelta

import pytest
from sqlalchemy import delete, event, select
from sqlalchemy.exc import OperationalError

from app.core.db import transaction
from app.models import InspectionLog, InspectionRequest, QueueItem, User
from tests.test_auth import UNAUTHENTICATED
from tests.test_dashboard import FORBIDDEN

RECEIVED_COUNT = "/api/admin/inspections/count"
OVERDUE_COUNT = "/api/admin/queue/count"
QUEUE = "/api/admin/queue"
TODAY_9AM = datetime(2026, 12, 11, 9, 0, 0)  # 한국시간 오늘 2026-12-11


def day(text: str) -> datetime:
    return datetime.strptime(f"2026-{text}", "%Y-%m-%d")


@pytest.fixture
def world(make_user, fake_clock):
    """관리자 셋과 사용자 하나. 오늘은 2026-12-11 09:00(한국시간). 끝나면 요청과 대기를 지운다(회원보다 먼저)."""
    fake_clock.now = TODAY_9AM
    for login_id, role in (("boss1", "SUPER"), ("mid01", "MIDDLE"), ("gen01", "GENERAL"), ("kim01", "USER")):
        make_user(login_id, role)
    yield fake_clock
    with transaction() as db:
        db.execute(delete(InspectionLog))
        db.execute(delete(InspectionRequest))
        db.execute(delete(QueueItem))


def user_id(login_id: str) -> int:
    with transaction() as db:
        return db.scalar(select(User.id).where(User.login_id == login_id))


def add_requests(*statuses: str) -> None:
    """조치 요청을 DB에 바로 넣는다. 수거함은 줄마다 다르다."""
    owner = user_id("kim01")
    with transaction() as db:
        start = db.scalar(select(InspectionRequest.id).order_by(InspectionRequest.id.desc()).limit(1)) or 0
        for n, status in enumerate(statuses, start + 1):
            db.add(
                InspectionRequest(
                    user_id=owner, bin_id=f"R{n}", bin_name=f"R{n} 이름", zone_id="Z1", zone_name="Z1 이름",
                    period_start=day("11-29"), reason="넘침", req_state="OVER", req_fill_pct=90, req_threshold_pct=80,
                    status=status, version=1, created_at=TODAY_9AM - timedelta(days=1),
                    open_key=f"{owner}:R{n}" if status in ("RECEIVED", "REVIEWING") else None,
                )  # fmt: skip
            )


def add_queue(*due_dates: str, status: str = "WAITING", deleted: bool = False) -> list[int]:
    """대기 목록 줄을 DB에 바로 넣는다. 수거함은 줄마다 다르다."""
    owner = user_id("boss1")
    ids = []
    with transaction() as db:
        start = db.scalar(select(QueueItem.id).order_by(QueueItem.id.desc()).limit(1)) or 0
        for n, due in enumerate(due_dates, start + 1):
            open_row = status == "WAITING" and not deleted
            item = QueueItem(
                bin_id=f"Q{n}", bin_name=f"Q{n} 이름", zone_id="Z1", zone_name="Z1 이름", period_start=day("11-29"),
                assignee="김수거", due_date=day(due), status=status, created_by=owner,
                done_by=owner if status == "DONE" else None, done_at=TODAY_9AM if status == "DONE" else None,
                deleted_by=owner if deleted else None, deleted_at=TODAY_9AM if deleted else None,
                open_key=f"Q{n}" if open_row else None,
            )  # fmt: skip
            db.add(item)
            db.flush()
            ids.append(item.id)
    return ids


def received(who) -> int:
    answer = who.client.get(RECEIVED_COUNT)
    assert answer.status_code == 200, answer.text
    assert set(answer.json()) == {"received"}
    return answer.json()["received"]


def overdue(who) -> int:
    answer = who.client.get(OVERDUE_COUNT)
    assert answer.status_code == 200, answer.text
    assert set(answer.json()) == {"overdue"}
    return answer.json()["overdue"]


def overdue_in_list(who) -> int:
    answer = who.client.get(QUEUE)
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert body["total"] <= body["size"]  # 한 쪽에 모두 들어 있다
    return sum(1 for line in body["items"] if line["overdue"])


# ---------- 더-48: 세는 규칙 ----------


def test_더48_새_요청은_접수만_센다(world, browser):
    add_requests(*["RECEIVED"] * 3, *["REVIEWING"] * 2, *["DONE"] * 5, "HELD", "CANCELLED")
    assert received(browser("boss1")) == 3


def test_더48_예정일_지남은_어제까지의_대기만_센다(world, browser):
    add_queue("12-09", "12-10", "12-11", "12-11", "12-15")
    add_queue("12-09", status="DONE")
    add_queue("12-01", deleted=True)  # 지운 대기
    boss = browser("boss1")
    assert overdue(boss) == 2  # 오늘(12-11)인 줄, 완료한 줄, 지운 줄은 세지 않는다
    assert overdue_in_list(boss) == 2


def test_더48_오늘_23시59분59초까지는_오늘이_지나지_않았다(world, browser):
    add_queue("12-09", "12-10", "12-11", "12-11", "12-15")
    world.now = datetime(2026, 12, 11, 23, 59, 59)
    late = browser("boss1")
    assert (overdue(late), overdue_in_list(late)) == (2, 2)
    world.now = datetime(2026, 12, 12, 0, 0, 0)
    midnight = browser("boss1")
    assert (overdue(midnight), overdue_in_list(midnight)) == (4, 4)


def test_더48_둘_다_0(world, browser):
    add_requests("REVIEWING", "DONE", "CANCELLED")
    add_queue("12-11", "12-15")
    add_queue("12-01", status="DONE")
    boss = browser("boss1")
    assert (received(boss), overdue(boss)) == (0, 0)


def test_더48_99와_100은_그대로_준다(world, browser):
    boss = browser("boss1")
    add_requests(*["RECEIVED"] * 99)
    add_queue(*["12-10"] * 99)
    assert (received(boss), overdue(boss)) == (99, 99)
    add_requests("RECEIVED")
    add_queue("12-10")
    assert (received(boss), overdue(boss)) == (100, 100)


# ---------- 더-49: 바뀐 뒤 다시 세면 바로 맞다 ----------


def test_더49_처리_완료_고치기_직후_다시_세면_줄어든다(world, browser):
    add_requests(*["RECEIVED"] * 3)
    first, second, _ = add_queue("12-09", "12-10", "12-15")
    boss = browser("boss1")
    assert (received(boss), overdue(boss)) == (3, 2)
    add_requests("RECEIVED", "RECEIVED")  # 다른 사용자들이 요청을 냄
    assert received(boss) == 5
    with transaction() as db:
        request = db.scalar(select(InspectionRequest).where(InspectionRequest.status == "RECEIVED").limit(1))
        request_id, version = request.id, request.version
    answer = boss.send("PATCH", f"/api/admin/inspections/{request_id}", {"version": version, "status": "REVIEWING"})
    assert answer.status_code == 200, answer.text
    assert received(boss) == 4
    assert boss.send("POST", f"{QUEUE}/{first}/done").status_code == 200
    assert overdue(boss) == 1
    answer = boss.send("PATCH", f"{QUEUE}/{second}", {"assignee": "김수거", "due_date": "2026-12-12 00:00:00"})
    assert answer.status_code == 200, answer.text
    assert (overdue(boss), overdue_in_list(boss)) == (0, 0)


def test_더49_중간관리자에게_접근과_조회만_켜면_숫자가_보인다(world, browser, set_permission):
    add_requests("RECEIVED")
    add_queue("12-10")
    for menu in ("ACTIONS", "QUEUE"):
        assert browser("mid01").client.get({"ACTIONS": RECEIVED_COUNT, "QUEUE": OVERDUE_COUNT}[menu]).status_code == 403
        for action in ("ACCESS", "READ"):
            set_permission("MIDDLE", menu, action, True)
    mid = browser("mid01")
    assert (received(mid), overdue(mid)) == (1, 1)


# ---------- 더-50: 401 → 403 → 500 ----------


def test_더50_로그인하지_않으면_401(world, browser):
    stranger = browser()
    for path in (RECEIVED_COUNT, OVERDUE_COUNT):
        answer = stranger.client.get(path)
        assert (answer.status_code, answer.json()) == (401, UNAUTHENTICATED), path


def test_더50_권한은_메뉴마다_따로_본다(world, browser, set_permission):
    add_requests("RECEIVED")
    add_queue("12-10")
    boss = browser("boss1")
    set_permission("SUPER", "ACTIONS", "READ", False)
    answer = boss.client.get(RECEIVED_COUNT)
    assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert overdue(boss) == 1
    set_permission("SUPER", "ACTIONS", "READ", True)
    set_permission("SUPER", "QUEUE", "READ", False)
    answer = boss.client.get(OVERDUE_COUNT)
    assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert received(boss) == 1


def test_더50_처음에는_사용자와_일반관리자는_403(world, browser):
    for login_id in ("gen01", "kim01"):
        who = browser(login_id)
        for path in (RECEIVED_COUNT, OVERDUE_COUNT):
            answer = who.client.get(path)
            assert (answer.status_code, answer.json()) == (403, FORBIDDEN), (login_id, path)


@pytest.mark.parametrize(("path", "table"), [(RECEIVED_COUNT, "inspection_requests"), (OVERDUE_COUNT, "queue_items")])
def test_더50_세지_못하면_500이고_0으로_보이지_않는다(world, browser, engine, path, table):
    boss = browser("boss1")

    def fail(_conn, _cursor, statement, *_rest):
        if f"FROM {table}" in statement:
            raise OperationalError("비밀 SQL", None, Exception("비밀 까닭"))

    event.listen(engine, "before_cursor_execute", fail)
    try:
        answer = boss.client.get(path)
    finally:
        event.remove(engine, "before_cursor_execute", fail)
    assert answer.status_code == 500
    assert set(answer.json()) == {"code", "message", "trace_id"}
    assert answer.json()["code"] == "INTERNAL_ERROR"
    assert "비밀" not in answer.text


def test_할_일_수_주소가_설명서에_있다(app):
    paths = app.openapi()["paths"]
    for path in (RECEIVED_COUNT, OVERDUE_COUNT):
        assert set(paths[path]) == {"get"}
        assert set(paths[path]["get"]["responses"]) == {"200", "401", "403", "500"}
