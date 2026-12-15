"""6단계 수거 작업 대기 목록(FR-27, 더-07, Q-103·109, NFR-13)"""

from datetime import datetime

import pytest
from sqlalchemy import delete

from app.core.db import transaction
from app.models import QueueItem
from tests.test_dashboard import DAY28, FORBIDDEN, bin_row, hour_row
from tests.test_inspections import run_together

DAY29 = datetime(2026, 11, 29)
START28, START29 = "2026-11-28 00:00:00", "2026-11-29 00:00:00"
QUEUE = "/api/admin/queue"
TODAY = "2026-12-03 00:00:00"  # fake_clock은 2026-12-03 09:00
TOMORROW = "2026-12-04 00:00:00"

DUPLICATE = {"code": "DUPLICATE_QUEUE", "message": "이미 대기 목록에 있습니다"}
NEWER = {"code": "NEWER_RESULT", "message": "더 새로운 결과가 있습니다. 다시 확인해 주세요"}
ONLY_OVER = {"code": "VALIDATION_ERROR", "message": "초과 상태인 수거함만 담을 수 있습니다", "field": "bin_id"}
NOT_FOUND = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다"}
NOT_FOUND_RELOAD = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다. 목록을 다시 불러옵니다"}
ITEM_KEYS = {
    "id", "bin_id", "bin_name", "zone_id", "zone_name", "period_start", "assignee", "due_date", "status",
    "overdue", "created_by", "created_at", "updated_by", "updated_at", "done_by", "done_at",
}  # fmt: skip
CURRENT_KEYS = {"id", "bin_id", "status", "assignee", "due_date", "done_at"}


@pytest.fixture
def world(make_user, save_result, fake_clock):
    """관리자 셋과 사용자 하나. 11/28과 11/29(가장 최근). 11/29: B1·B4 초과, B2 미확인, B3 정상. 끝나면 대기를 지운다."""
    for login_id, role in (("boss1", "SUPER"), ("mid01", "MIDDLE"), ("gen01", "GENERAL"), ("kim01", "USER")):
        make_user(login_id, role)
    save_result(DAY28, [bin_row("B1", fill="90"), bin_row("B3", fill="90")], [hour_row("B1", count=2, over=1)])
    save_result(
        DAY29,
        [
            bin_row("B1", fill="90.5"), bin_row("B2", "Z2", fill=None), bin_row("B3", fill="80"),
            bin_row("B4", "Z2", fill="99", limit="90"),
        ],  # fmt: skip
        [],
        uploaded=datetime(2026, 12, 3, 11, 0, 0),
    )
    yield fake_clock
    with transaction() as db:
        db.execute(delete(QueueItem))


@pytest.fixture
def boss(world, browser):
    return browser("boss1")


def add(who, bin_id: str = "B1", period_start: str = START29, assignee="김수거", due_date=TODAY, **body):
    return who.send(
        "POST", QUEUE, {"bin_id": bin_id, "period_start": period_start, "assignee": assignee, "due_date": due_date, **body}
    )


def added(who, bin_id: str = "B1", **body) -> dict:
    answer = add(who, bin_id, **body)
    assert answer.status_code == 201, answer.text
    return answer.json()


def listed(who, **params) -> dict:
    answer = who.client.get(QUEUE, params=params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def stored(item_id: int) -> QueueItem:
    with transaction() as db:
        return db.get(QueueItem, item_id)


# ---------- 더-07: 담기 → 같은 수거함 또 담기 ----------


def test_더07_담고_또_담으면_409(boss):
    item = added(boss, "B1", assignee="  김수거  ")
    assert set(item) == ITEM_KEYS
    assert {k: item[k] for k in ("bin_id", "bin_name", "zone_id", "zone_name", "period_start", "assignee")} == {
        "bin_id": "B1", "bin_name": "B1 이름", "zone_id": "Z1", "zone_name": "Z1 이름", "period_start": START29,
        "assignee": "김수거",
    }  # fmt: skip
    assert (item["due_date"], item["status"], item["overdue"], item["done_at"]) == (TODAY, "WAITING", False, None)
    assert item["created_by"]["login_id"] == "boss1"
    again = add(boss, "B1", assignee="다른 사람")
    assert again.status_code == 409
    body = again.json()
    assert {k: body[k] for k in ("code", "message")} == DUPLICATE
    assert set(body["current"]) == CURRENT_KEYS
    assert (body["current"]["id"], body["current"]["assignee"]) == (item["id"], "김수거")
    assert listed(boss)["total"] == 1


def test_더07_겹쳐_온_담기도_하나만(boss):
    answers = run_together([lambda: add(boss, "B1"), lambda: add(boss, "B1")])
    assert sorted(a.status_code for a in answers) == [201, 409]
    assert listed(boss)["total"] == 1


# ---------- 담는 조건 ----------


def test_지난_기간에서는_담지_못한다(boss):
    answer = add(boss, "B1", period_start=START28)
    assert (answer.status_code, answer.json()) == (409, NEWER)


def test_초과가_아닌_수거함은_400(boss):
    for bin_id in ("B2", "B3"):  # 미확인, 정상(기준과 같음)
        answer = add(boss, bin_id)
        assert (answer.status_code, answer.json()) == (400, ONLY_OVER)
    assert listed(boss)["total"] == 0


def test_없는_수거함과_기간은_404(boss):
    assert (add(boss, "B9").status_code, add(boss, "B9").json()) == (404, NOT_FOUND)
    answer = add(boss, "B1", period_start="2026-11-30 00:00:00")
    assert (answer.status_code, answer.json()) == (404, NOT_FOUND)


@pytest.mark.parametrize(
    ("values", "field", "code", "message"),
    [
        ({"assignee": ""}, "assignee", "VALIDATION_ERROR", "필수 항목입니다"),
        ({"assignee": "   "}, "assignee", "VALIDATION_ERROR", "필수 항목입니다"),
        ({"assignee": "가" * 51}, "assignee", "VALIDATION_ERROR", "50자까지 쓸 수 있습니다"),
        ({"due_date": "2026-12-02 00:00:00"}, "due_date", "VALIDATION_ERROR", "예정일은 오늘부터 고를 수 있습니다"),
        ({"due_date": "2026-12-04 09:00:00"}, "due_date", "INVALID_DATETIME", "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요."),
        ({"due_date": "2026-12-04"}, "due_date", "INVALID_DATETIME", "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요."),
        # 빈 예정일은 시각 형식 오류가 아니라 빈 필수 칸(사용자 입장 QA P-2, 더-17)
        ({"due_date": ""}, "due_date", "VALIDATION_ERROR", "필수 항목입니다"),
        ({"due_date": "   "}, "due_date", "VALIDATION_ERROR", "필수 항목입니다"),
        ({"due_date": None}, "due_date", "VALIDATION_ERROR", "필수 항목입니다"),
        ({"status": "DONE"}, "status", "VALIDATION_ERROR", "보낼 수 없는 항목입니다"),
    ],
)
def test_틀린_입력은_400(boss, values, field, code, message):
    answer = add(boss, "B1", **values)
    assert (answer.status_code, answer.json()) == (400, {"code": code, "message": message, "field": field})


def test_담당자는_50자까지_예정일은_오늘부터(boss):
    assert added(boss, "B1", assignee="가" * 50)["assignee"] == "가" * 50
    assert added(boss, "B4", due_date=TODAY)["due_date"] == TODAY


def test_틀린_칸이_둘이면_칸마다(boss):
    answer = add(boss, "B1", assignee="", due_date="2026-12-01 00:00:00")
    assert answer.status_code == 400
    assert [(line["field"], line["message"]) for line in answer.json()["errors"]] == [
        ("assignee", "필수 항목입니다"), ("due_date", "예정일은 오늘부터 고를 수 있습니다"),
    ]  # fmt: skip


# ---------- 상태 전환 ----------


def test_대기일_때만_고치고_완료는_되돌릴_수_없다(boss, browser):
    item = added(boss, "B1")
    edited = boss.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "이수거", "due_date": TOMORROW})
    assert edited.status_code == 200, edited.text
    assert (edited.json()["assignee"], edited.json()["due_date"]) == ("이수거", TOMORROW)
    assert edited.json()["updated_by"]["login_id"] == "boss1"

    done = boss.send("POST", f"{QUEUE}/{item['id']}/done")
    assert done.status_code == 200, done.text
    assert (done.json()["status"], done.json()["done_by"]["login_id"]) == ("DONE", "boss1")
    assert done.json()["done_at"] == "2026-12-03 09:00:00"

    for method, path, body in (
        ("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "박수거", "due_date": TOMORROW}),
        ("POST", f"{QUEUE}/{item['id']}/done", None),
        ("DELETE", f"{QUEUE}/{item['id']}", None),
    ):
        answer = boss.send(method, path, body)
        assert answer.status_code == 409, (method, answer.text)
        assert answer.json()["code"] == "STATUS_NOT_ALLOWED"
        assert answer.json()["message"] == "지금 상태에서는 바꿀 수 없습니다"
        assert answer.json()["current"]["status"] == "DONE"
    assert stored(item["id"]).assignee == "이수거"
    # 완료하면 같은 수거함을 다시 담을 수 있다
    assert added(boss, "B1")["id"] != item["id"]


def test_고칠_때_예정일을_바꾸면_오늘부터(boss):
    item = added(boss, "B1")
    answer = boss.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "이수거", "due_date": "2026-12-02 00:00:00"})
    assert (answer.status_code, answer.json()) == (
        400, {"code": "VALIDATION_ERROR", "message": "예정일은 오늘부터 고를 수 있습니다", "field": "due_date"},
    )  # fmt: skip
    assert stored(item["id"]).assignee == "김수거"  # 저장하지 않았다
    missing = boss.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "이수거"})
    assert (missing.status_code, missing.json()["field"]) == (400, "due_date")
    timed = boss.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "이수거", "due_date": "2026-12-03 09:00:00"})
    assert (timed.status_code, timed.json()["code"]) == (400, "INVALID_DATETIME")
    for empty in ("", " ", None):  # 빈 예정일(사용자 입장 QA P-2)
        answer = boss.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "이수거", "due_date": empty})
        assert (answer.status_code, answer.json()) == (
            400, {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "due_date"},
        )  # fmt: skip
    assert stored(item["id"]).assignee == "김수거"


def test_Q171_예정일이_지난_대기는_예정일을_그대로_두면_고칠_수_있다(world, boss):
    item = added(boss, "B1", due_date=TODAY)  # 12-03
    for hours in (7, 7, 1):  # 로그인은 마지막 요청 + 8시간이라 나눠서 보낸다. 12-04 00:00에 예정일이 지났다
        world.forward(hours=hours)
        listed(boss)
    path = f"{QUEUE}/{item['id']}"
    same = boss.send("PATCH", path, {"assignee": "이수거", "due_date": TODAY})
    assert same.status_code == 200, same.text
    assert (same.json()["assignee"], same.json()["due_date"], same.json()["overdue"]) == ("이수거", TODAY, True)
    # 다른 지난 날짜로 바꾸면 400. 저장된 값은 그대로
    moved = boss.send("PATCH", path, {"assignee": "박수거", "due_date": "2026-12-02 00:00:00"})
    assert (moved.status_code, moved.json()["message"]) == (400, "예정일은 오늘부터 고를 수 있습니다")
    assert stored(item["id"]).assignee == "이수거"
    # 오늘(12-04)로 바꾸면 받고 “예정일 지남”이 사라진다
    today = boss.send("PATCH", path, {"assignee": "박수거", "due_date": "2026-12-04 00:00:00"})
    assert today.status_code == 200, today.text
    assert (today.json()["due_date"], today.json()["overdue"]) == ("2026-12-04 00:00:00", False)
    # 예정일을 그대로 두어도 담당자 검사는 그대로
    for assignee, message in (("", "필수 항목입니다"), ("가" * 51, "50자까지 쓸 수 있습니다")):
        answer = boss.send("PATCH", path, {"assignee": assignee, "due_date": "2026-12-04 00:00:00"})
        assert (answer.status_code, answer.json()) == (
            400, {"code": "VALIDATION_ERROR", "message": message, "field": "assignee"},
        )  # fmt: skip


def test_Q171_완료한_대기는_지난_예정일을_보내도_409(world, boss):
    item = added(boss, "B1", due_date=TODAY)
    boss.send("POST", f"{QUEUE}/{item['id']}/done")
    answer = boss.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "이수거", "due_date": "2026-12-01 00:00:00"})
    assert (answer.status_code, answer.json()["code"]) == (409, "STATUS_NOT_ALLOWED")


# ---------- 재E4-2: 고치기도 틀린 칸을 한꺼번에 칸마다(Q-112, 담기와 같게) ----------

PAST = "2026-12-01 00:00:00"
MISSING_ASSIGNEE = {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "assignee"}


def lines(answer) -> list[tuple[str, str]]:
    return [(line["field"], line["message"]) for line in answer.json()["errors"]]


def test_재E4_2_고치기도_담당자_빈칸과_지난_예정일을_함께_알린다(boss):
    item = added(boss, "B1")
    path = f"{QUEUE}/{item['id']}"
    answer = boss.send("PATCH", path, {"assignee": "", "due_date": PAST})
    assert (answer.status_code, answer.json()) == (
        400,
        {
            "code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "assignee",
            "errors": [
                {"field": "assignee", "message": "필수 항목입니다"},
                {"field": "due_date", "message": "예정일은 오늘부터 고를 수 있습니다"},
            ],
        },
    )  # fmt: skip
    # 담기의 여러 칸 오류와 모양·차례가 같다(보낼 수 없는 칸이 함께 있어도)
    for edit_body, add_body in (
        ({"assignee": "가" * 51, "due_date": PAST}, {"assignee": "가" * 51, "due_date": PAST}),
        ({"assignee": "", "due_date": PAST, "memo": "x"}, {"assignee": "", "due_date": PAST, "memo": "x"}),
        ({"due_date": PAST, "memo": "x", "assignee": " "}, {"due_date": PAST, "memo": "x", "assignee": " "}),
    ):
        edited, put = boss.send("PATCH", path, edit_body), add(boss, "B4", **add_body)
        assert (edited.status_code, put.status_code) == (400, 400)
        assert edited.json() == put.json()
        assert len(edited.json()["errors"]) >= 2
    row = stored(item["id"])
    assert (row.assignee, row.due_date) == ("김수거", datetime(2026, 12, 3))  # 저장하지 않았다


def test_재E4_2_예정일을_그대로_두면_지난_날짜여도_담당자만(world, boss):
    item = added(boss, "B1", due_date=TODAY)  # 12-03
    for hours in (7, 7, 1):  # 12-04 00:00에 예정일이 지났다(Q-171)
        world.forward(hours=hours)
        listed(boss)
    path = f"{QUEUE}/{item['id']}"
    same = boss.send("PATCH", path, {"assignee": "", "due_date": TODAY})
    assert (same.status_code, same.json()) == (400, MISSING_ASSIGNEE)
    moved = boss.send("PATCH", path, {"assignee": "", "due_date": "2026-12-02 00:00:00"})
    assert (moved.status_code, lines(moved)) == (
        400, [("assignee", "필수 항목입니다"), ("due_date", "예정일은 오늘부터 고를 수 있습니다")],
    )  # fmt: skip
    # 오늘(12-04)은 지난 날짜가 아니다
    today = boss.send("PATCH", path, {"assignee": "", "due_date": "2026-12-04 00:00:00"})
    assert (today.status_code, today.json()) == (400, MISSING_ASSIGNEE)


def test_재E4_2_예정일_칸이_이미_틀렸거나_지나지_않았으면_지금과_같다(boss):
    item = added(boss, "B1")
    path = f"{QUEUE}/{item['id']}"
    for due_date, expected in (
        (TOMORROW, None),
        (TODAY, None),
        ("2026-12-01 09:00:00", ("due_date", "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.")),  # 날짜 모양(Q-209)
        ("2026-12-01", ("due_date", "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.")),
        ("", ("due_date", "필수 항목입니다")),
        (None, ("due_date", "필수 항목입니다")),
    ):
        answer = boss.send("PATCH", path, {"assignee": "", "due_date": due_date})
        assert answer.status_code == 400, (due_date, answer.text)
        if expected is None:
            assert answer.json() == MISSING_ASSIGNEE, due_date
        else:
            assert lines(answer) == [("assignee", "필수 항목입니다"), expected], due_date
    missing = boss.send("PATCH", path, {"assignee": ""})
    assert lines(missing) == [("assignee", "필수 항목입니다"), ("due_date", "필수 항목입니다")]
    # 스키마 오류가 없으면 지난 예정일은 지금처럼 그 칸 하나
    alone = boss.send("PATCH", path, {"assignee": "이수거", "due_date": PAST})
    assert (alone.status_code, alone.json()) == (
        400, {"code": "VALIDATION_ERROR", "message": "예정일은 오늘부터 고를 수 있습니다", "field": "due_date"},
    )  # fmt: skip


def test_재E4_2_대상이_없거나_대기가_아니면_틀린_칸만_지금처럼(boss):
    body = {"assignee": "", "due_date": PAST}
    gone = added(boss, "B1")
    boss.send("DELETE", f"{QUEUE}/{gone['id']}")
    done = added(boss, "B4")
    boss.send("POST", f"{QUEUE}/{done['id']}/done")
    for item_id in (gone["id"], done["id"], 999999):
        answer = boss.send("PATCH", f"{QUEUE}/{item_id}", body)
        assert (answer.status_code, answer.json()) == (400, MISSING_ASSIGNEE), item_id
    # 틀린 칸이 없으면 404·409가 먼저인 것은 그대로
    fine = {"assignee": "이수거", "due_date": PAST}
    assert boss.send("PATCH", f"{QUEUE}/{gone['id']}", fine).json() == NOT_FOUND_RELOAD
    assert boss.send("PATCH", f"{QUEUE}/{done['id']}", fine).json()["code"] == "STATUS_NOT_ALLOWED"
    # 주소가 틀렸으면 예정일은 보지 않는다
    wrong = boss.send("PATCH", f"{QUEUE}/0", body)
    assert wrong.status_code == 400
    assert all(line["field"] != "due_date" for line in wrong.json().get("errors", []))
    # CSRF·로그인·권한은 입력보다 먼저(지금과 같음)
    assert boss.client.patch(f"{QUEUE}/{done['id']}", json=body).status_code in (401, 403)


def test_재E4_2_저장된_예정일을_읽지_못하면_틀린_칸만_지금처럼(boss, monkeypatch):
    from app.services import queue as queue_service

    item = added(boss, "B1")

    def broken(*_args):
        raise RuntimeError("DB를 읽지 못함")

    monkeypatch.setattr(queue_service, "edit_moves_to_past", broken)
    answer = boss.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "", "due_date": PAST})
    assert (answer.status_code, answer.json()) == (400, MISSING_ASSIGNEE)


def test_지우면_기록은_남고_목록에서_빠진다(boss):
    item = added(boss, "B1")
    answer = boss.send("DELETE", f"{QUEUE}/{item['id']}")
    assert (answer.status_code, answer.content) == (204, b"")
    row = stored(item["id"])
    assert (row.status, row.open_key, row.deleted_at) == ("WAITING", None, datetime(2026, 12, 3, 9, 0, 0))
    assert row.deleted_by is not None
    assert listed(boss)["total"] == 0
    for method, path, body in (
        ("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "이수거", "due_date": TOMORROW}),
        ("POST", f"{QUEUE}/{item['id']}/done", None),
        ("DELETE", f"{QUEUE}/{item['id']}", None),
    ):
        answer = boss.send(method, path, body)
        assert (answer.status_code, answer.json()) == (404, NOT_FOUND_RELOAD)
    assert added(boss, "B1")["status"] == "WAITING"  # 지운 뒤 다시 담을 수 있다


def test_예정일이_지나면_표시만_한다(world, boss):
    item = added(boss, "B1", due_date=TODAY)
    added(boss, "B4", due_date=TODAY)
    world.forward(hours=7)  # 로그인은 마지막 요청 + 8시간이라 나눠서 보낸다
    assert [line["overdue"] for line in listed(boss)["items"]] == [False, False]
    world.forward(hours=7)  # 12-03 23:00. 당일은 지나지 않았다
    assert [line["overdue"] for line in listed(boss)["items"]] == [False, False]
    world.forward(hours=1)  # 12-04 00:00
    assert [line["overdue"] for line in listed(boss)["items"]] == [True, True]
    assert stored(item["id"]).status == "WAITING"
    boss.send("POST", f"{QUEUE}/{item['id']}/done")
    assert [(line["bin_id"], line["overdue"]) for line in listed(boss)["items"]] == [("B1", False), ("B4", True)]


def test_목록의_상태_거르기와_순서(boss):
    late = added(boss, "B1", due_date=TOMORROW)
    soon = added(boss, "B4", due_date=TODAY)
    boss.send("POST", f"{QUEUE}/{late['id']}/done")
    body = listed(boss)
    assert ([line["id"] for line in body["items"]], body["total"], body["page"], body["size"]) == (
        [soon["id"], late["id"]], 2, 1, 20,
    )  # fmt: skip
    assert [line["id"] for line in listed(boss, status="WAITING")["items"]] == [soon["id"]]
    assert [line["id"] for line in listed(boss, status="DONE")["items"]] == [late["id"]]
    wrong = boss.client.get(QUEUE, params={"status": "DELETED"})
    assert (wrong.status_code, wrong.json()) == (
        400, {"code": "INVALID_FILTER", "message": "조회 조건을 확인해 주세요: 상태", "field": "status"},
    )  # fmt: skip


def test_대기는_대시보드_숫자를_바꾸지_않는다(boss):
    before = boss.client.get("/api/dashboard", params={"period_start": START29}).json()
    added(boss, "B1")
    assert boss.client.get("/api/dashboard", params={"period_start": START29}).json() == before


# ---------- 권한(NFR-13): 처음에는 최고관리자만 ----------


def test_처음에는_최고관리자만_쓴다(world, boss, browser):
    item = added(boss, "B1")
    for login_id in ("mid01", "gen01", "kim01"):
        other = browser(login_id)
        for answer in (
            other.client.get(QUEUE),
            add(other, "B4"),
            other.send("PATCH", f"{QUEUE}/{item['id']}", {"assignee": "x", "due_date": TOMORROW}),
            other.send("POST", f"{QUEUE}/{item['id']}/done"),
            other.send("DELETE", f"{QUEUE}/{item['id']}"),
        ):
            assert (answer.status_code, answer.json()) == (403, FORBIDDEN), login_id


def test_켜면_중간관리자도_쓴다(world, browser, set_permission):
    for action in ("ACCESS", "READ", "CREATE"):
        set_permission("MIDDLE", "QUEUE", action, True)
    mid = browser("mid01")
    item = added(mid, "B1")
    answer = mid.send("POST", f"{QUEUE}/{item['id']}/done")
    assert (answer.status_code, answer.json()) == (403, FORBIDDEN)  # 수정은 아직 꺼짐


def test_목록에서_이미_담겼는지_보인다(world, boss, browser):
    added(boss, "B1")
    lines = boss.client.get("/api/bins", params={"period_start": START29}).json()["items"]
    assert {line["bin_id"]: line["queued"] for line in lines} == {"B1": True, "B2": False, "B3": False, "B4": False}
    kim = browser("kim01")
    lines = kim.client.get("/api/bins", params={"period_start": START29}).json()["items"]
    assert {line["queued"] for line in lines} == {None}  # 대기 목록을 볼 수 없는 사람
