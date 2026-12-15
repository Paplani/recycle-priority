"""6단계 조회 조건 저장(FR-25, Q-104): 10개까지, 이름 1~30자, 겹치는 이름, 남의 것, 목록과 같은 조건 검사"""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from sqlalchemy import delete, select

from app.core.db import transaction
from app.models import ListPreset
from tests.test_dashboard import DAY28, FORBIDDEN, bin_row, hour_row

PRESETS = "/api/presets"
LIMIT = {"code": "PRESET_LIMIT", "message": "10개까지 저장할 수 있습니다"}
DUPLICATE = {"code": "DUPLICATE_PRESET", "message": "이미 있는 이름입니다", "field": "name"}
BAD_NAME = {"code": "VALIDATION_ERROR", "message": "이름은 1~30자로 쓰세요", "field": "name"}
NOT_FOUND = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다"}
ITEM_KEYS = {"id", "name", "q", "zone_id", "bin_type", "state", "sort", "order", "created_at"}


def invalid(field: str, item: str) -> dict:
    return {"code": "INVALID_FILTER", "message": f"조회 조건을 확인해 주세요: {item}", "field": field}


@pytest.fixture
def world(make_user, save_result):
    """사용자 둘과 관리자 하나. 11/28 결과(구역 Z1·Z2·시간대에만 있는 Z9, 유형 종이팩·투명페트병). 끝나면 조건을 지운다."""
    for login_id, role in (("kim01", "USER"), ("lee02", "USER"), ("gen01", "GENERAL")):
        make_user(login_id, role)
    save_result(
        DAY28,
        [bin_row("B1", "Z1"), bin_row("B2", "Z2", bin_type="투명페트병")],
        [hour_row("B9", "Z9", count=1)],
    )
    yield
    with transaction() as db:
        db.execute(delete(ListPreset))


@pytest.fixture
def kim(world, browser):
    return browser("kim01")


def save(who, name: str = "내 조건", **values):
    return who.send("POST", PRESETS, {"name": name, **values})


def saved(who, name: str = "내 조건", **values) -> dict:
    answer = save(who, name, **values)
    assert answer.status_code == 201, answer.text
    return answer.json()


def names(who) -> list[str]:
    answer = who.get(PRESETS)
    assert answer.status_code == 200, answer.text
    return [item["name"] for item in answer.json()["items"]]


def test_저장하고_불러오고_지운다(kim):
    body = saved(
        kim, "  Z1 넘친 것  ", q="  B0 ", zone_id="Z1", bin_type="종이팩", state="OVER", sort="fill_pct", order="desc"
    )
    assert set(body) == ITEM_KEYS
    assert {k: body[k] for k in ITEM_KEYS - {"id", "created_at"}} == {
        "name": "Z1 넘친 것", "q": "B0", "zone_id": "Z1", "bin_type": "종이팩", "state": "OVER",
        "sort": "fill_pct", "order": "desc",
    }  # fmt: skip
    empty = saved(kim, "전체", q="   ")
    assert all(empty[k] is None for k in ("q", "zone_id", "bin_type", "state", "sort", "order"))
    listed = kim.get(PRESETS).json()
    assert listed == {"items": [body, empty]}
    answer = kim.send("DELETE", f"{PRESETS}/{body['id']}")
    assert (answer.status_code, answer.content) == (204, b"")
    assert names(kim) == ["전체"]
    again = kim.send("DELETE", f"{PRESETS}/{body['id']}")
    assert (again.status_code, again.json()) == (404, NOT_FOUND)


def test_시간대_결과에만_있는_구역도_저장한다(kim):
    assert saved(kim, zone_id="Z9")["zone_id"] == "Z9"


def test_10개까지_저장하고_11개째는_409(kim):
    for number in range(10):
        saved(kim, f"조건{number}")
    answer = save(kim, "조건10")
    assert (answer.status_code, answer.json()) == (409, LIMIT)
    # 다시 보낸 저장은 개수보다 이름이 먼저 걸린다
    again = save(kim, "조건9")
    assert (again.status_code, again.json()) == (409, DUPLICATE)
    kim.send("DELETE", f"{PRESETS}/{kim.get(PRESETS).json()['items'][0]['id']}")
    assert save(kim, "조건10").status_code == 201


def test_겹치는_이름은_409이고_남과는_겹쳐도_된다(kim, browser):
    saved(kim, "자주 봄")
    answer = save(kim, " 자주 봄 ")
    assert (answer.status_code, answer.json()) == (409, DUPLICATE)
    assert save(kim, "자주 봄2").status_code == 201
    assert save(kim, "abc").status_code == 201
    assert save(kim, "ABC").status_code == 201  # 대소문자는 다른 이름(utf8mb4_bin)
    lee = browser("lee02")
    assert save(lee, "자주 봄").status_code == 201
    assert names(lee) == ["자주 봄"]
    assert names(kim) == ["자주 봄", "자주 봄2", "abc", "ABC"]


def test_남의_조건은_403(kim, browser):
    mine = saved(kim)
    lee = browser("lee02")
    answer = lee.send("DELETE", f"{PRESETS}/{mine['id']}")
    assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert names(kim) == ["내 조건"]


@pytest.mark.parametrize("name", ["", "   ", "가" * 31, None, 5])
def test_이름은_1에서_30자(kim, name):
    answer = save(kim, name)
    assert answer.status_code == 400
    if isinstance(name, int):
        assert answer.json()["code"] == "VALIDATION_ERROR"
    else:
        assert answer.json() == BAD_NAME


def test_이름이_30자면_된다(kim):
    assert saved(kim, "가" * 30)["name"] == "가" * 30


def test_이름을_안_보내면_400(kim):
    answer = kim.send("POST", PRESETS, {"q": "B"})
    assert (answer.status_code, answer.json()) == (
        400, {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "name"},
    )  # fmt: skip


@pytest.mark.parametrize(
    ("values", "field", "item"),
    [
        ({"state": "FULL"}, "state", "상태"),
        ({"sort": "rank"}, "sort", "정렬"),
        ({"order": "up"}, "order", "정렬 방향"),
        ({"zone_id": "Z7"}, "zone_id", "구역"),
        ({"zone_id": "z1"}, "zone_id", "구역"),
        ({"zone_id": "Z1 "}, "zone_id", "구역"),
        ({"zone_id": ""}, "zone_id", "구역"),
        ({"bin_type": "캔"}, "bin_type", "유형"),
    ],
)
def test_목록과_같이_없는_조건은_400(kim, values, field, item):
    answer = save(kim, **values)
    assert (answer.status_code, answer.json()) == (400, invalid(field, item))
    assert names(kim) == []


def test_틀린_조건이_둘이면_칸마다(kim):
    answer = save(kim, zone_id="Z7", bin_type="캔")
    assert answer.status_code == 400
    assert answer.json()["code"] == "VALIDATION_ERROR"
    assert [line["field"] for line in answer.json()["errors"]] == ["zone_id", "bin_type"]


def test_정하지_않은_칸과_긴_검색어는_400(kim):
    extra = save(kim, period_start="2026-11-28 00:00:00")
    assert (extra.status_code, extra.json()["message"], extra.json()["field"]) == (
        400, "보낼 수 없는 항목입니다", "period_start",
    )  # fmt: skip
    long = save(kim, q="가" * 201)
    assert (long.status_code, long.json()["message"]) == (400, "200자까지 쓸 수 있습니다")
    assert names(kim) == []


def test_권한(world, browser, set_permission):
    gen = browser("gen01")  # 모든 회원이 쓴다(NFR-13)
    assert saved(gen, "관리자 조건")["name"] == "관리자 조건"
    set_permission("USER", "PRESETS", "CREATE", False)
    kim = browser("kim01")
    assert (save(kim).status_code, save(kim).json()) == (403, FORBIDDEN)
    assert kim.get(PRESETS).status_code == 200
    set_permission("USER", "PRESETS", "READ", False)
    assert (kim.get(PRESETS).status_code, kim.get(PRESETS).json()) == (403, FORBIDDEN)


def test_CSRF가_없으면_403(kim):
    answer = kim.send("POST", PRESETS, {"name": "가"}, csrf="")
    assert (answer.status_code, answer.json()["code"]) == (403, "CSRF_INVALID")


def run_together(calls):
    barrier = Barrier(len(calls))

    def run(call):
        barrier.wait()
        return call()

    with ThreadPoolExecutor(len(calls)) as pool:
        return list(pool.map(run, calls))


def test_겹쳐_온_저장도_10개를_넘지_않는다(kim):
    for number in range(9):
        saved(kim, f"조건{number}")
    answers = run_together([lambda: save(kim, "가"), lambda: save(kim, "나")])
    assert sorted(a.status_code for a in answers) == [201, 409]
    with transaction() as db:
        assert len(db.scalars(select(ListPreset)).all()) == 10


def test_같은_저장이_두_번_와도_하나만(kim):
    answers = run_together([lambda: save(kim, "같음"), lambda: save(kim, "같음")])
    assert sorted(a.status_code for a in answers) == [201, 409]
    assert names(kim) == ["같음"]
