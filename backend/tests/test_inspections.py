"""5단계 점검: 점검 요청, 내 점검 요청, 조치 요청 관리(FR-13·14, S-12, S-13, 더-04, Q-26~29·83·95·105·154)"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from decimal import Decimal
from threading import Barrier

import pytest
from sqlalchemy import delete, select, update

from app.core.db import transaction
from app.models import InspectionLog, InspectionRequest, Menu
from tests.test_dashboard import DAY28, FORBIDDEN, bin_row

DAY29 = datetime(2026, 11, 29)
DAY30 = datetime(2026, 11, 30)
START28, START29, START30 = "2026-11-28 00:00:00", "2026-11-29 00:00:00", "2026-11-30 00:00:00"
MINE = "/api/inspections"
ADMIN = "/api/admin/inspections"
STATUSES = ("RECEIVED", "REVIEWING", "DONE", "HELD", "CANCELLED")

NOT_FOUND = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다"}
NOT_FOUND_RELOAD = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다. 목록을 다시 불러옵니다"}
REASON_REQUIRED = {"code": "REASON_REQUIRED", "message": "사유를 입력하세요", "field": "reason"}
HANDLE_REASON_REQUIRED = {
    "code": "REASON_REQUIRED", "message": "완료나 보류로 바꾸려면 사유를 입력하세요", "field": "reason",
}  # fmt: skip
REASON_TOO_LONG = {"code": "VALIDATION_ERROR", "message": "사유는 500자까지 쓸 수 있습니다", "field": "reason"}
RESULT_REQUIRED = {"code": "RESULT_REQUIRED", "message": "처리 결과를 골라 주세요", "field": "result"}
RESULT_MISMATCH = {"code": "RESULT_MISMATCH", "message": "이 상태에서는 고를 수 없는 처리 결과입니다", "field": "result"}
NEWER_RESULT = {"code": "NEWER_RESULT", "message": "더 새로운 결과가 있습니다. 다시 확인해 주세요"}
ITEM_KEYS = {
    "id", "bin_id", "bin_name", "zone_id", "zone_name", "period_start", "reason", "status", "result",
    "handle_reason", "created_at", "handled_at", "version", "requested",
}  # fmt: skip
CURRENT_KEYS = {"id", "status", "result", "handle_reason", "handled_at", "version"}

# 끝내는 처리에 붙일 바른 결과와 이유
FINISH = {"DONE": {"result": "NEED_COLLECT", "reason": "넘침 확인"}, "HELD": {"result": "ON_HOLD", "reason": "다음 주에"}}


@pytest.fixture
def world(make_user, save_result, browser):
    """사용자 둘, 최고관리자 둘, 일반 관리자 하나. 11/28과 11/29(가장 최근)의 결과. 끝나면 요청을 지운다."""
    ids = {
        "kim01": make_user("kim01"),
        "lee02": make_user("lee02"),
        "boss1": make_user("boss1", "SUPER"),
        "boss2": make_user("boss2", "SUPER"),
        "gen01": make_user("gen01", "GENERAL"),
    }
    save_result(DAY28, [bin_row("B1", fill="10"), bin_row("B2")], [])
    save_result(
        DAY29,
        [bin_row("B1", fill="90.5"), bin_row("B2", "Z2", fill=None), bin_row("B3", fill="30", limit="75")],
        [],
        uploaded=datetime(2026, 12, 3, 11, 0, 0),
    )
    yield ids
    with transaction() as db:
        db.execute(delete(InspectionLog))
        db.execute(delete(InspectionRequest))


@pytest.fixture
def kim(world, browser):
    return browser("kim01")


@pytest.fixture
def boss(world, browser):
    return browser("boss1")


def ask(who, bin_id: str = "B1", reason="넘쳐 보입니다", period_start: str = START29, **body):
    return who.send("POST", MINE, {"bin_id": bin_id, "period_start": period_start, "reason": reason, **body})


def made(who, bin_id: str = "B1", **body) -> dict:
    answer = ask(who, bin_id, **body)
    assert answer.status_code == 201, answer.text
    return answer.json()


def handle(who, request_id: int, version: int, status: str, **body):
    return who.send("PATCH", f"{ADMIN}/{request_id}", {"version": version, "status": status, **body})


def cancel(who, request_id: int, version: int = 1):
    return who.send("POST", f"{MINE}/{request_id}/cancel", {"version": version})


def get(who, path: str, expect: int = 200, **params) -> dict:
    answer = who.client.get(path, params=params)
    assert answer.status_code == expect, answer.text
    return answer.json()


def add_request(user_id: int, bin_id: str, status: str, version: int = 1, **values) -> int:
    """정한 상태의 요청을 바로 넣는다(상태 표 시험)"""
    with transaction() as db:
        request = InspectionRequest(
            user_id=user_id, bin_id=bin_id, bin_name=f"{bin_id} 이름", zone_id="Z1", zone_name="Z1 이름",
            period_start=DAY29, reason="넘쳐 보임", req_state="OVER", req_threshold_pct=Decimal(80),
            status=status, version=version,
            open_key=f"{user_id}:{bin_id}" if status in ("RECEIVED", "REVIEWING") else None, **values,
        )  # fmt: skip
        db.add(request)
        db.flush()
        return request.id


def stored(request_id: int) -> InspectionRequest:
    with transaction() as db:
        return db.get(InspectionRequest, request_id)


def logs(request_id: int) -> list[tuple]:
    with transaction() as db:
        rows = db.scalars(select(InspectionLog).where(InspectionLog.request_id == request_id).order_by(InspectionLog.id))
        return [(log.from_status, log.to_status, log.result, log.reason) for log in rows]


def run_together(calls):
    barrier = Barrier(len(calls))

    def run(call):
        barrier.wait()
        return call()

    with ThreadPoolExecutor(len(calls)) as pool:
        return list(pool.map(run, calls))


# ---------- S-12: 요청 → 처리 → 사용자 화면 ----------


def test_S12_요청하고_처리하면_사용자에게_상태와_사유가_보인다(world, kim, boss, browser):
    created = made(kim, reason="  뚜껑이 안 닫힙니다  ")
    assert set(created) == ITEM_KEYS
    assert (created["status"], created["result"], created["version"]) == ("RECEIVED", None, 1)
    assert created["reason"] == "뚜껑이 안 닫힙니다"  # 앞뒤 빈칸은 뺀다
    # 요청할 때 값은 서버가 그 기간의 최신 상태에서 읽는다
    assert (created["bin_name"], created["zone_id"], created["zone_name"]) == ("B1 이름", "Z1", "Z1 이름")
    assert created["requested"] == {
        "period": {"start": START29, "end": "2026-11-29 12:00:00"},
        "state": "OVER", "measured_at": "2026-11-28 01:00:00", "fill_pct": "90.5", "threshold_pct": "80",
    }  # fmt: skip

    listed = get(boss, ADMIN)
    assert (listed["total"], listed["items"][0]["id"]) == (1, created["id"])
    assert listed["items"][0]["requester"] == {"id": world["kim01"], "login_id": "kim01", "display_name": "김하나"}
    assert listed["items"][0]["handler"] is None

    reviewing = handle(boss, created["id"], 1, "REVIEWING")
    assert reviewing.status_code == 200, reviewing.text
    assert (reviewing.json()["status"], reviewing.json()["version"], reviewing.json()["handler"]) == ("REVIEWING", 2, None)
    done = handle(boss, created["id"], 2, "DONE", result="NEED_CHECK", reason=" 현장에서 확인하겠습니다 ")
    assert done.status_code == 200, done.text
    body = done.json()
    assert (body["status"], body["result"], body["handle_reason"], body["version"]) == (
        "DONE", "NEED_CHECK", "현장에서 확인하겠습니다", 3,
    )  # fmt: skip
    assert body["handler"]["login_id"] == "boss1" and body["handled_at"] is not None

    mine = get(kim, f"{MINE}/{created['id']}")
    assert (mine["status"], mine["result"], mine["reason"], mine["handle_reason"]) == (
        "DONE", "NEED_CHECK", "뚜껑이 안 닫힙니다", "현장에서 확인하겠습니다",
    )  # fmt: skip
    assert "handler" not in mine  # 사용자에게 처리한 관리자는 보이지 않는다
    assert get(kim, MINE)["items"] == [mine]
    # 수거함 상세의 자기 요청(Q-154)
    detail = get(kim, "/api/bins/B1", period_start=START29)
    assert detail["my_request"] == {
        "id": created["id"], "status": "DONE", "result": "NEED_CHECK", "reason": "뚜껑이 안 닫힙니다",
        "handle_reason": "현장에서 확인하겠습니다", "created_at": mine["created_at"], "handled_at": mine["handled_at"],
    }  # fmt: skip

    # 남의 요청은 403
    other = browser("lee02")
    assert (other.client.get(f"{MINE}/{created['id']}").status_code, other.client.get(f"{MINE}/{created['id']}").json()) == (
        403, FORBIDDEN,
    )  # fmt: skip
    answer = cancel(other, created["id"], 3)
    assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert get(other, MINE)["items"] == []


def test_처리_기록과_요청할_때_값과_지금_값(world, kim, boss, save_result):
    created = made(kim)
    handle(boss, created["id"], 1, "REVIEWING", reason="보는 중")
    handle(boss, created["id"], 2, "HELD", result="ON_HOLD", reason="다음 기간에 다시")
    assert logs(created["id"]) == [
        (None, "RECEIVED", None, None),
        ("RECEIVED", "REVIEWING", None, "보는 중"),
        ("REVIEWING", "HELD", "ON_HOLD", "다음 기간에 다시"),
    ]
    # 검토 시작에 쓴 이유는 기록에만 남고 처리 이유가 되지 않는다
    assert stored(created["id"]).handle_reason == "다음 기간에 다시"
    detail = get(boss, f"{ADMIN}/{created['id']}")
    assert [(log["from_status"], log["to_status"], log["actor"]["login_id"]) for log in detail["logs"]] == [
        (None, "RECEIVED", "kim01"), ("RECEIVED", "REVIEWING", "boss1"), ("REVIEWING", "HELD", "boss1"),
    ]  # fmt: skip
    assert detail["current"] == detail["requested"]  # 가장 최근 기간이 그대로
    # 더 새로운 기간이 반영되면 지금 값만 바뀐다(Q-29)
    save_result(DAY30, [bin_row("B1", fill="20")], [], uploaded=datetime(2026, 12, 3, 12, 0, 0))
    detail = get(boss, f"{ADMIN}/{created['id']}")
    assert detail["requested"]["fill_pct"] == "90.5" and detail["requested"]["state"] == "OVER"
    assert detail["current"] == {
        "period": {"start": START30, "end": "2026-11-30 12:00:00"},
        "state": "NORMAL", "measured_at": "2026-11-28 01:00:00", "fill_pct": "20", "threshold_pct": "80",
    }  # fmt: skip
    # 가장 최근 기간에 그 수거함이 없으면 지금 값은 비어 있다(B3은 11/30에 없다)
    request_id = add_request(world["kim01"], "B3", "RECEIVED")
    assert get(boss, f"{ADMIN}/{request_id}")["current"] is None


def test_미확인_수거함에도_요청한다(kim):
    created = made(kim, "B2")  # 상태와 상관없이 모든 수거함(Q-41)
    assert created["requested"] == {
        "period": {"start": START29, "end": "2026-11-29 12:00:00"},
        "state": "UNKNOWN", "measured_at": None, "fill_pct": None, "threshold_pct": "80",
    }  # fmt: skip
    assert made(kim, "B3")["requested"]["state"] == "NORMAL"


# ---------- 상태 표 ----------


ADMIN_ALLOWED = {("RECEIVED", "REVIEWING"), ("REVIEWING", "DONE"), ("REVIEWING", "HELD")}


@pytest.mark.parametrize("now", STATUSES)
@pytest.mark.parametrize("to", STATUSES)
def test_관리자가_바꿀_수_있는_것은_상태_표대로(world, boss, now, to):
    request_id = add_request(world["kim01"], "B1", now, version=4)
    answer = handle(boss, request_id, 4, to, **FINISH.get(to, {}))
    if (now, to) in ADMIN_ALLOWED:
        assert answer.status_code == 200, answer.text
        assert (answer.json()["status"], answer.json()["version"]) == (to, 5)
        saved = stored(request_id)
        assert saved.open_key == (f"{world['kim01']}:B1" if to == "REVIEWING" else None)
        assert logs(request_id) == [(now, to, FINISH.get(to, {}).get("result"), FINISH.get(to, {}).get("reason"))]
    else:
        assert answer.status_code == 409, answer.text
        assert answer.json()["code"] == "STATUS_NOT_ALLOWED"
        assert answer.json()["message"] == "지금 상태에서는 바꿀 수 없습니다"
        assert answer.json()["current"]["status"] == now and answer.json()["current"]["version"] == 4
        assert set(answer.json()["current"]) == CURRENT_KEYS
        assert (stored(request_id).status, stored(request_id).version, logs(request_id)) == (now, 4, [])


@pytest.mark.parametrize("now", STATUSES)
def test_사용자는_접수일_때만_취소한다(world, kim, now):
    request_id = add_request(world["kim01"], "B1", now, version=3)
    answer = cancel(kim, request_id, 3)
    if now == "RECEIVED":
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert (body["status"], body["version"], body["result"], body["handle_reason"], body["handled_at"]) == (
            "CANCELLED", 4, None, None, None,
        )  # fmt: skip
        assert stored(request_id).open_key is None
        assert logs(request_id) == [("RECEIVED", "CANCELLED", None, None)]
    else:
        assert answer.status_code == 409
        assert (answer.json()["code"], answer.json()["message"]) == ("STATUS_NOT_ALLOWED", "지금 상태에서는 취소할 수 없습니다")
        assert answer.json()["current"]["status"] == now
        assert stored(request_id).version == 3


def test_더04_검토를_시작한_요청을_취소하면_409(kim, boss):
    created = made(kim)
    assert handle(boss, created["id"], 1, "REVIEWING").status_code == 200
    # 화면은 version 1을 들고 있다. 취소는 상태를 먼저 본다.
    answer = cancel(kim, created["id"], 1)
    assert answer.status_code == 409
    body = answer.json()
    assert (body["code"], body["message"]) == ("STATUS_NOT_ALLOWED", "지금 상태에서는 취소할 수 없습니다")
    assert (body["current"]["status"], body["current"]["version"]) == ("REVIEWING", 2)
    assert stored(created["id"]).status == "REVIEWING"


def test_취소의_version이_다르면_409(kim):
    created = made(kim)
    answer = cancel(kim, created["id"], 7)
    assert answer.status_code == 409
    assert (answer.json()["code"], answer.json()["message"]) == ("VERSION_CONFLICT", "다른 사람이 먼저 바꿨습니다")
    assert answer.json()["current"]["status"] == "RECEIVED"
    # 두 번 눌러도 한 번만 취소된다
    assert cancel(kim, created["id"], 1).status_code == 200
    again = cancel(kim, created["id"], 1)
    assert (again.status_code, again.json()["code"]) == (409, "STATUS_NOT_ALLOWED")
    assert logs(created["id"]) == [(None, "RECEIVED", None, None), ("RECEIVED", "CANCELLED", None, None)]


def test_관리자의_처리는_version을_먼저_본다(kim, boss):
    created = made(kim)
    assert cancel(kim, created["id"], 1).status_code == 200  # 사용자가 먼저 취소(version 2)
    answer = handle(boss, created["id"], 1, "REVIEWING")
    assert answer.status_code == 409
    assert (answer.json()["code"], answer.json()["current"]["status"]) == ("VERSION_CONFLICT", "CANCELLED")
    answer = handle(boss, created["id"], 2, "REVIEWING")
    assert (answer.status_code, answer.json()["code"]) == (409, "STATUS_NOT_ALLOWED")


def test_Q169_사용자가_먼저_취소한_요청을_옛_version으로_처리하면_409와_취소_상태(kim, boss):
    created = made(kim)
    assert cancel(kim, created["id"], 1).status_code == 200  # 요청한 사용자가 먼저 취소(version 2)
    answer = handle(boss, created["id"], 1, "REVIEWING", reason="현장 사진 요청함")  # 관리자 화면은 version 1
    assert answer.status_code == 409
    body = answer.json()
    assert (body["code"], body["message"]) == ("VERSION_CONFLICT", "다른 사람이 먼저 바꿨습니다")
    assert body["current"] == {
        "id": created["id"], "status": "CANCELLED", "result": None, "handle_reason": None, "handled_at": None,
        "version": 2,
    }  # fmt: skip
    assert stored(created["id"]).status == "CANCELLED"
    assert logs(created["id"]) == [(None, "RECEIVED", None, None), ("RECEIVED", "CANCELLED", None, None)]


# ---------- S-13: 두 관리자가 같은 요청을 처리 ----------


def test_S13_늦은_관리자는_409와_지금_상태(kim, boss, browser):
    created = made(kim)
    other = browser("boss2")
    assert handle(boss, created["id"], 1, "REVIEWING").status_code == 200
    first = handle(boss, created["id"], 2, "DONE", result="NEED_COLLECT", reason="수거하겠습니다")
    assert first.status_code == 200
    late = handle(other, created["id"], 2, "HELD", result="ON_HOLD", reason="보류합니다")
    assert late.status_code == 409
    body = late.json()
    assert (body["code"], body["message"]) == ("VERSION_CONFLICT", "다른 사람이 먼저 바꿨습니다")
    assert body["current"] == {
        "id": created["id"], "status": "DONE", "result": "NEED_COLLECT", "handle_reason": "수거하겠습니다",
        "handled_at": first.json()["handled_at"], "version": 3,
    }  # fmt: skip


@pytest.mark.parametrize("attempt", range(3))
def test_S13_두_관리자가_동시에_처리하면_하나만_된다(world, kim, boss, browser, attempt):
    created = made(kim)
    assert handle(boss, created["id"], 1, "REVIEWING").status_code == 200
    windows = [browser("boss1"), browser("boss2")]
    choices = [("DONE", FINISH["DONE"]), ("HELD", FINISH["HELD"])]
    answers = run_together(
        [lambda w=w, c=c: handle(w, created["id"], 2, c[0], **c[1]) for w, c in zip(windows, choices, strict=True)]
    )
    codes = sorted(answer.status_code for answer in answers)
    assert codes == [200, 409], [answer.text for answer in answers]
    winner = next(answer for answer in answers if answer.status_code == 200).json()
    loser = next(answer for answer in answers if answer.status_code == 409).json()
    assert loser["code"] == "VERSION_CONFLICT"
    assert (loser["current"]["status"], loser["current"]["version"]) == (winner["status"], 3)
    assert stored(created["id"]).status == winner["status"]
    assert len(logs(created["id"])) == 3


def test_취소와_검토_시작이_동시에_오면_하나만_된다(kim, boss):
    for _ in range(3):
        created = made(kim)
        answers = run_together([lambda: cancel(kim, created["id"], 1), lambda: handle(boss, created["id"], 1, "REVIEWING")])
        assert sorted(answer.status_code for answer in answers) == [200, 409], [a.text for a in answers]
        if stored(created["id"]).status == "REVIEWING":
            # 다음 차례를 위해 끝낸다
            assert handle(boss, created["id"], 2, "HELD", **FINISH["HELD"]).status_code == 200
        assert len(logs(created["id"])) == 2 or len(logs(created["id"])) == 3


# ---------- 처리 결과의 짝(Q-26), 이유 ----------


@pytest.mark.parametrize(
    ("status", "body", "expected"),
    [
        ("DONE", {"result": "ON_HOLD", "reason": "이유"}, RESULT_MISMATCH),
        ("HELD", {"result": "NEED_COLLECT", "reason": "이유"}, RESULT_MISMATCH),
        ("HELD", {"result": "NEED_CHECK", "reason": "이유"}, RESULT_MISMATCH),
        ("REVIEWING", {"result": "NEED_COLLECT"}, RESULT_MISMATCH),
        ("DONE", {"reason": "이유"}, RESULT_REQUIRED),
        ("HELD", {"result": None, "reason": "이유"}, RESULT_REQUIRED),
        ("DONE", {"result": "NEED_COLLECT"}, HANDLE_REASON_REQUIRED),
        ("HELD", {"result": "ON_HOLD", "reason": None}, HANDLE_REASON_REQUIRED),
        ("DONE", {"result": "NEED_COLLECT", "reason": " \n "}, HANDLE_REASON_REQUIRED),
        ("DONE", {"result": "NEED_COLLECT", "reason": "가" * 501}, REASON_TOO_LONG),
        ("REVIEWING", {"reason": "가" * 501}, REASON_TOO_LONG),
        ("DONE", {"result": "FINISHED", "reason": "이유"}, {"code": "VALIDATION_ERROR", "message": "입력한 값을 확인해 주세요", "field": "result"}),
        ("CLOSED", {}, {"code": "VALIDATION_ERROR", "message": "입력한 값을 확인해 주세요", "field": "status"}),
    ],
)  # fmt: skip
def test_처리_결과와_이유의_짝이_맞지_않으면_400(world, boss, status, body, expected):
    request_id = add_request(world["kim01"], "B1", "REVIEWING" if status != "REVIEWING" else "RECEIVED")
    answer = handle(boss, request_id, 1, status, **body)
    assert (answer.status_code, answer.json()) == (400, expected)
    assert (stored(request_id).version, logs(request_id)) == (1, [])


def test_결과와_이유가_모두_없으면_두_칸을_알린다(world, boss):
    request_id = add_request(world["kim01"], "B1", "REVIEWING")
    answer = handle(boss, request_id, 1, "DONE")
    assert answer.status_code == 400
    assert answer.json() == {
        "code": "VALIDATION_ERROR", "message": "처리 결과를 골라 주세요", "field": "result",
        "errors": [
            {"field": "result", "message": "처리 결과를 골라 주세요"},
            {"field": "reason", "message": "완료나 보류로 바꾸려면 사유를 입력하세요"},
        ],
    }  # fmt: skip


def test_완료는_수거_필요나_현장_확인_필요_보류는_보류_중(world, boss):
    for status, result in (("DONE", "NEED_COLLECT"), ("DONE", "NEED_CHECK"), ("HELD", "ON_HOLD")):
        request_id = add_request(world["kim01"], f"B{result}", "REVIEWING")
        answer = handle(boss, request_id, 1, status, result=result, reason="가" * 500)
        assert answer.status_code == 200, answer.text
        assert (answer.json()["result"], len(answer.json()["handle_reason"])) == (result, 500)


def test_검토_시작의_빈_이유는_없는_것으로_본다(world, boss):
    request_id = add_request(world["kim01"], "B1", "RECEIVED")
    answer = handle(boss, request_id, 1, "REVIEWING", reason="  ")
    assert answer.status_code == 200, answer.text
    assert logs(request_id) == [("RECEIVED", "REVIEWING", None, None)]


def test_Q168_검토_시작의_이유는_처리_기록에만_있고_사용자에게_안_보인다(world, kim, boss):
    created = made(kim)
    secret = "현장 사진 요청함"
    answer = handle(boss, created["id"], 1, "REVIEWING", reason=secret)
    assert answer.status_code == 200, answer.text
    assert answer.json()["handle_reason"] is None  # 처리 이유가 되지 않는다
    assert logs(created["id"])[-1] == ("RECEIVED", "REVIEWING", None, secret)
    assert stored(created["id"]).handle_reason is None
    # 요청한 사용자가 받는 응답 어디에도 그 이유가 없다: 내 요청 상세·목록, 수거함 상세의 내 요청
    mine = kim.client.get(f"{MINE}/{created['id']}")
    listed = kim.client.get(MINE)
    detail = kim.client.get("/api/bins/B1", params={"period_start": START29})
    for response in (mine, listed, detail):
        assert response.status_code == 200, response.text
        assert secret not in response.text
    assert (mine.json()["status"], mine.json()["handle_reason"]) == ("REVIEWING", None)
    assert "logs" not in mine.json()
    assert detail.json()["my_request"]["handle_reason"] is None
    # 사용자가 취소하려다 409를 받아도 지금 상태에 그 이유가 없다
    late = cancel(kim, created["id"], 1)
    assert late.status_code == 409
    assert secret not in late.text and late.json()["current"]["handle_reason"] is None


@pytest.mark.parametrize(
    ("reason", "expected"),
    [
        ("", REASON_REQUIRED),
        ("   \n\t", REASON_REQUIRED),
        (None, REASON_REQUIRED),
        ("가" * 501, REASON_TOO_LONG),
        (123, {"code": "VALIDATION_ERROR", "message": "입력한 값을 확인해 주세요", "field": "reason"}),
    ],
)
def test_요청_사유는_1자에서_500자(kim, reason, expected):
    answer = ask(kim, reason=reason)
    assert (answer.status_code, answer.json()) == (400, expected)
    assert get(kim, MINE)["total"] == 0


def test_요청_사유를_안_보내도_빈칸이다(kim):
    answer = kim.send("POST", MINE, {"bin_id": "B1", "period_start": START29})
    assert (answer.status_code, answer.json()) == (400, REASON_REQUIRED)


def test_요청_사유_500자는_된다(kim):
    created = made(kim, reason="가" * 499 + "😀")
    assert len(created["reason"]) == 500


def test_요청의_입력(kim):
    answer = kim.send("POST", MINE, {"bin_id": 1, "period_start": START29, "reason": "a"})
    assert (answer.status_code, answer.json()["field"]) == (400, "bin_id")
    answer = kim.send("POST", MINE, {"bin_id": "B1", "period_start": "2026-11-29", "reason": "a"})
    assert (answer.status_code, answer.json()["code"], answer.json()["field"]) == (400, "INVALID_DATETIME", "period_start")
    answer = kim.send("POST", MINE, {"bin_id": "B1", "period_start": START29, "reason": "a", "status": "DONE"})
    assert (answer.status_code, answer.json()) == (
        400, {"code": "VALIDATION_ERROR", "message": "보낼 수 없는 항목입니다", "field": "status"},
    )  # fmt: skip
    answer = kim.send("POST", MINE, {"bin_id": "", "period_start": START29, "reason": ""})
    assert answer.status_code == 400
    assert answer.json()["code"] == "VALIDATION_ERROR"
    assert answer.json()["errors"] == [
        {"field": "bin_id", "message": "필수 항목입니다"}, {"field": "reason", "message": "사유를 입력하세요"},
    ]  # fmt: skip


@pytest.mark.parametrize("version", [True, "1", 0, -1, 1.5, None, 2**31])
def test_version은_1_이상의_정수(world, kim, boss, version):
    request_id = add_request(world["kim01"], "B1", "RECEIVED")
    for answer in (cancel(kim, request_id, version), handle(boss, request_id, version, "REVIEWING")):
        assert (answer.status_code, answer.json()["code"], answer.json()["field"]) == (400, "VALIDATION_ERROR", "version")
    assert stored(request_id).status == "RECEIVED"


def test_칸을_더_보내면_400(world, kim, boss):
    request_id = add_request(world["kim01"], "B1", "RECEIVED")
    answer = kim.send("POST", f"{MINE}/{request_id}/cancel", {"version": 1, "reason": "그만"})
    assert (answer.status_code, answer.json()["field"]) == (400, "reason")
    answer = boss.send("PATCH", f"{ADMIN}/{request_id}", {"version": 1, "status": "REVIEWING", "handler_id": 1})
    assert (answer.status_code, answer.json()["field"]) == (400, "handler_id")


# ---------- 같은 수거함에 또 요청(Q-28) ----------


def test_Q28_접수나_검토_중이면_막고_끝나면_다시_요청한다(world, kim, boss, browser):
    first = made(kim)
    again = ask(kim, reason="다시")
    assert again.status_code == 409
    body = again.json()
    assert (body["code"], body["message"]) == ("DUPLICATE_REQUEST", "이미 처리 중인 요청이 있습니다")
    assert (body["current"]["id"], body["current"]["status"]) == (first["id"], "RECEIVED")
    assert made(kim, "B3")["status"] == "RECEIVED"  # 다른 수거함은 된다
    assert made(browser("lee02"))["status"] == "RECEIVED"  # 다른 사람은 된다
    handle(boss, first["id"], 1, "REVIEWING")
    assert ask(kim).json()["current"]["status"] == "REVIEWING"
    handle(boss, first["id"], 2, "DONE", **FINISH["DONE"])
    second = made(kim)  # 완료 뒤에는 새로 요청한다
    assert cancel(kim, second["id"], 1).status_code == 200
    third = made(kim)  # 취소 뒤에도
    handle(boss, third["id"], 1, "REVIEWING")
    handle(boss, third["id"], 2, "HELD", **FINISH["HELD"])
    assert made(kim)["status"] == "RECEIVED"  # 보류 뒤에도
    assert get(kim, MINE)["total"] == 5


def test_겹쳐_오는_요청은_하나만_들어간다(kim, browser):
    windows = [browser("kim01") for _ in range(3)]
    answers = run_together([lambda w=w: ask(w) for w in windows])
    assert sorted(answer.status_code for answer in answers) == [201, 409, 409], [a.text for a in answers]
    assert {a.json()["code"] for a in answers if a.status_code == 409} == {"DUPLICATE_REQUEST"}
    with transaction() as db:
        assert len(db.scalars(select(InspectionRequest)).all()) == 1


# ---------- 기간(NEWER_RESULT), 없는 대상 ----------


def test_지난_기간에서_요청하면_409(kim):
    answer = ask(kim, period_start=START28)
    assert (answer.status_code, answer.json()) == (409, NEWER_RESULT)
    assert get(kim, MINE)["total"] == 0


def test_쓰는_동안_새_기간이_반영되면_409(kim, save_result):
    save_result(DAY30, [bin_row("B1")], [], uploaded=datetime(2026, 12, 3, 12, 0, 0))
    answer = ask(kim, period_start=START29)
    assert (answer.status_code, answer.json()) == (409, NEWER_RESULT)
    assert made(kim, period_start=START30)["period_start"] == START30


@pytest.mark.parametrize(
    ("bin_id", "period_start"),
    [("B9", START29), ("b1", START29), ("B" * 60, START29), ("B1 ", START29), ("B1", "2026-12-01 00:00:00"), ("B1", "2026-11-29 01:00:00")],
)
def test_없는_수거함이나_기간은_404(kim, bin_id, period_start):
    answer = ask(kim, bin_id, period_start=period_start)
    assert (answer.status_code, answer.json()) == (404, NOT_FOUND)


def test_없는_요청은_404(world, kim, boss):
    for answer in (
        kim.client.get(f"{MINE}/999999"),
        cancel(kim, 999999),
    ):
        assert (answer.status_code, answer.json()) == (404, NOT_FOUND)
    for answer in (boss.client.get(f"{ADMIN}/999999"), handle(boss, 999999, 1, "REVIEWING")):
        assert (answer.status_code, answer.json()) == (404, NOT_FOUND_RELOAD)
    assert kim.client.get(f"{MINE}/abc").status_code == 400


# ---------- 목록 ----------


def test_내_점검_요청_목록은_자기_것만_최근_것부터(world, kim, browser):
    other_id = add_request(world["lee02"], "B1", "RECEIVED")
    ids = [add_request(world["kim01"], f"B{n}", status, created_at=datetime(2026, 12, 1, n))
           for n, status in enumerate(("RECEIVED", "DONE", "CANCELLED", "RECEIVED"), start=1)]  # fmt: skip
    body = get(kim, MINE)
    assert ([item["id"] for item in body["items"]], body["total"], body["page"], body["size"]) == (
        ids[::-1], 4, 1, 20,
    )  # fmt: skip
    assert other_id not in [item["id"] for item in body["items"]]
    assert [item["id"] for item in get(kim, MINE, status="RECEIVED")["items"]] == [ids[3], ids[0]]
    assert get(kim, MINE, status="HELD")["items"] == []
    answer = kim.client.get(MINE, params={"status": "OPEN"})
    assert (answer.status_code, answer.json()) == (
        400, {"code": "INVALID_FILTER", "message": "조회 조건을 확인해 주세요: 상태", "field": "status"},
    )  # fmt: skip
    assert kim.client.get(MINE, params={"page": 0}).json()["code"] == "INVALID_FILTER"
    assert get(kim, MINE, page=2)["items"] == []


def test_내_점검_요청은_20줄씩(world, kim):
    for n in range(23):
        add_request(world["kim01"], f"B{n:02d}", "DONE")
    assert (len(get(kim, MINE)["items"]), len(get(kim, MINE, page=2)["items"]), get(kim, MINE)["total"]) == (20, 3, 23)


def test_조치_요청_목록은_모두_보이고_찾고_거른다(world, boss):
    for user, bin_id, status in (("kim01", "B1", "CANCELLED"), ("lee02", "PB12", "RECEIVED"), ("kim01", "B3", "DONE")):
        add_request(world[user], bin_id, status)
    body = get(boss, ADMIN)
    assert body["total"] == 3  # 취소된 것도 보인다
    assert {item["status"] for item in body["items"]} == {"CANCELLED", "RECEIVED", "DONE"}
    assert {item["requester"]["login_id"] for item in body["items"]} == {"kim01", "lee02"}
    assert [item["bin_id"] for item in get(boss, ADMIN, q=" pb1 ")["items"]] == ["PB12"]  # 대소문자 구분 없음
    assert [item["bin_id"] for item in get(boss, ADMIN, q="B3 이름")["items"]] == ["B3"]  # 이름의 일부
    assert get(boss, ADMIN, q="%")["items"] == []
    assert [item["bin_id"] for item in get(boss, ADMIN, status="DONE")["items"]] == ["B3"]
    assert get(boss, ADMIN, q="   ")["total"] == 3
    assert boss.client.get(ADMIN, params={"status": "done"}).json()["code"] == "INVALID_FILTER"


# ---------- 권한 ----------


def test_Q95_관리자는_점검을_요청하지_못한다(world, boss, browser):
    request_id = add_request(world["kim01"], "B1", "RECEIVED")
    for who in (boss, browser("gen01")):
        for answer in (
            ask(who),
            who.client.get(MINE),
            who.client.get(f"{MINE}/{request_id}"),
            cancel(who, request_id),
        ):
            assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert stored(request_id).status == "RECEIVED"


def test_사용자는_조치_요청을_관리하지_못한다(world, kim):
    request_id = add_request(world["kim01"], "B1", "RECEIVED")
    for answer in (
        kim.client.get(ADMIN),
        kim.client.get(f"{ADMIN}/{request_id}"),
        handle(kim, request_id, 1, "REVIEWING"),
    ):
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert stored(request_id).status == "RECEIVED"


def test_조치_요청의_권한은_메뉴_접근과_기능을_함께_본다(world, browser, set_permission):
    request_id = add_request(world["kim01"], "B1", "RECEIVED")
    general = browser("gen01")  # 처음에는 꺼져 있다(△)
    assert general.client.get(ADMIN).status_code == 403
    set_permission("GENERAL", "ACTIONS", "READ", True)
    assert general.client.get(ADMIN).status_code == 403  # 접근이 꺼져 있다
    set_permission("GENERAL", "ACTIONS", "ACCESS", True)
    assert general.client.get(ADMIN).status_code == 200
    assert general.client.get(f"{ADMIN}/{request_id}").status_code == 200
    assert handle(general, request_id, 1, "REVIEWING").json() == FORBIDDEN  # 수정이 꺼져 있다
    set_permission("GENERAL", "ACTIONS", "UPDATE", True)
    assert handle(general, request_id, 1, "REVIEWING").status_code == 200
    with transaction() as db:
        db.execute(update(Menu).where(Menu.code == "ACTIONS").values(is_active=False))
    assert general.client.get(ADMIN).json() == FORBIDDEN  # 메뉴가 꺼져 있다
    assert handle(general, request_id, 2, "HELD", **FINISH["HELD"]).json() == FORBIDDEN


def test_등록권을_거두면_요청과_취소는_403_조회는_된다(world, kim, set_permission):
    created = made(kim)
    set_permission("USER", "INSPECTIONS", "CREATE", False)
    assert ask(kim, "B3").json() == FORBIDDEN
    assert cancel(kim, created["id"]).json() == FORBIDDEN
    assert get(kim, MINE)["total"] == 1
    set_permission("USER", "INSPECTIONS", "READ", False)
    assert kim.client.get(MINE).json() == FORBIDDEN
    assert kim.client.get(f"{MINE}/{created['id']}").json() == FORBIDDEN


@pytest.mark.parametrize("action", ["ACCESS", "READ", "MENU_OFF"])
def test_점검_요청_메뉴를_못_쓰면_상세의_내_요청은_null(world, kim, boss, set_permission, action):
    """`/api/inspections`가 403을 주는 조건과 같다(사용자 결정 2026-12-05 "권한 없으면 숨김"). 상세는 BINS.READ로 200."""
    created = made(kim)

    def mine() -> tuple[int, dict | None]:
        answer = kim.client.get("/api/bins/B1", params={"period_start": START29})
        return answer.status_code, answer.json().get("my_request")

    def turn(on: bool) -> None:
        if action == "MENU_OFF":
            with transaction() as db:
                db.execute(update(Menu).where(Menu.code == "INSPECTIONS").values(is_active=on))
        else:
            set_permission("USER", "INSPECTIONS", action, on)

    before = mine()
    assert before[0] == 200 and before[1]["id"] == created["id"]
    # 등록권만 거두면 목록은 보이므로 상세의 요청도 보인다
    set_permission("USER", "INSPECTIONS", "CREATE", False)
    assert mine() == before
    set_permission("USER", "INSPECTIONS", "CREATE", True)

    turn(False)
    assert kim.client.get(MINE).json() == FORBIDDEN
    assert mine() == (200, None)
    turn(True)  # 다음 요청부터 다시 보인다
    assert kim.client.get(MINE).status_code == 200
    assert mine() == before
    # 관리자는 지금처럼 null
    assert get(boss, "/api/bins/B1", period_start=START29)["my_request"] is None


def test_로그인과_CSRF(world, kim, boss, browser):
    stranger = browser()
    for answer in (stranger.client.get(MINE), stranger.client.get(ADMIN), ask(stranger)):
        assert (answer.status_code, answer.json()["code"]) == (401, "UNAUTHENTICATED")
    request_id = add_request(world["kim01"], "B1", "RECEIVED")
    for answer in (
        kim.send("POST", MINE, {"bin_id": "B3", "period_start": START29, "reason": "a"}, csrf="wrong"),
        kim.send("POST", f"{MINE}/{request_id}/cancel", {"version": 1}, csrf=""),
        boss.send("PATCH", f"{ADMIN}/{request_id}", {"version": 1, "status": "REVIEWING"}, csrf="wrong"),
    ):
        assert (answer.status_code, answer.json()["code"]) == (403, "CSRF_INVALID")
    assert stored(request_id).status == "RECEIVED"


# ---------- 설명서 ----------


def test_설명서의_오류(app):
    paths = app.openapi()["paths"]
    assert set(paths[MINE]["post"]["responses"]) == {"201", "400", "401", "403", "404", "409", "500"}
    assert set(paths[MINE]["get"]["responses"]) == {"200", "400", "401", "403", "500"}
    assert set(paths[f"{MINE}/{{request_id}}"]["get"]["responses"]) == {"200", "400", "401", "403", "404", "500"}
    assert set(paths[f"{MINE}/{{request_id}}/cancel"]["post"]["responses"]) == {"200", "400", "401", "403", "404", "409", "500"}
    assert set(paths[ADMIN]["get"]["responses"]) == {"200", "400", "401", "403", "500"}
    assert set(paths[f"{ADMIN}/{{request_id}}"]["get"]["responses"]) == {"200", "400", "401", "403", "404", "500"}
    assert set(paths[f"{ADMIN}/{{request_id}}"]["patch"]["responses"]) == {"200", "400", "401", "403", "404", "409", "500"}
    for path, methods in paths.items():
        for operation in methods.values():
            assert "422" not in operation["responses"], path
