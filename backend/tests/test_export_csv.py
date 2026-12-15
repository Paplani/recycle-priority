"""목록 CSV와 대기 목록 CSV(FR-33, 더-44~47·56·57의 서버 쪽, 설계.md 4.9절)"""

import csv
import io
from datetime import datetime, timedelta
from decimal import Decimal
from functools import cache
from urllib.parse import unquote

import pytest
from sqlalchemy import delete, select

from app.core.db import transaction
from app.models import QueueItem, RawBin, RawFile, User
from app.services import export_csv
from app.services import result_excel as rx
from tests.test_auth import UNAUTHENTICATED
from tests.test_dashboard import CSV_DIR, FORBIDDEN, bin_row, hour_row, me  # noqa: F401  (me는 시험 준비)
from tests.test_results import (  # noqa: F401  (admin, raw_bins, result_db, storage는 시험 준비)
    LATEST_CHANGED, admin, apply, raw_bins, ready_bundle, result_db, storage,
)  # fmt: skip
from tests.xlsx_tools import hourly_line, hourly_rows, xlsx

BINS, EXPORT = "/api/bins", "/api/bins/export"
QUEUE, QUEUE_EXPORT = "/api/admin/queue", "/api/admin/queue/export"
DAY28, DAY30 = datetime(2026, 11, 28), datetime(2026, 11, 30)
FOLDER28, FOLDER30, FOLDER30_NEW = "2026-11-28", "2026-11-30", "2026-11-30갱신"
BINS_HEAD = [
    "기준 기간", "결과를 올린 시각", "순서", "수거함 ID", "수거함 이름", "구역 ID", "구역 이름", "유형",
    "적재율", "기준", "넘은 폭", "측정 시각", "지난 날", "최근 수거 시각", "상태",
]  # fmt: skip
QUEUE_HEAD = [
    "수거함 ID", "수거함 이름", "구역 ID", "구역 이름", "담당자", "예정일", "예정일 지남", "상태",
    "담은 기간", "담은 시각", "완료 시각",
]  # fmt: skip
NO_ROWS = {"row_count": 0}
NOT_FOUND = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다"}
CHANGED = {"code": "RESULT_CHANGED", "message": "결과가 다시 반영되었습니다. 목록을 다시 불러온 뒤 받아 주세요"}


def excel(folder: str, kind: str) -> bytes:
    """SYNCBOX에서 받아 제출한 결과 Excel"""
    return (CSV_DIR.parent / folder / f"{kind}.xlsx").read_bytes()


@cache
def excel_rows(folder: str, kind: str) -> list[dict]:
    content = excel(folder, kind)
    return rx.check_file(f"{kind}.xlsx", len(content), content, kind, kind, None).rows


@pytest.fixture
def real(me, save_result):  # noqa: F811
    """고른 폴더의 진짜 결과를 넣은 뒤의 로그인한 사람(사용자)"""

    def save(*folders: str):
        for folder in folders:
            start = datetime.strptime(folder[:10], "%Y-%m-%d")
            save_result(start, excel_rows(folder, "bin_latest"), excel_rows(folder, "bin_hourly"))
        return me

    return save


def listed(who, start: datetime, **params) -> dict:
    answer = who.client.get(BINS, params={"period_start": str(start), **params})
    assert answer.status_code == 200, answer.text
    return answer.json()


def all_listed(who, start: datetime, **params) -> list[dict]:
    """목록의 모든 쪽"""
    first = listed(who, start, **params)
    items = first["items"]
    for page in range(2, -(-first["total"] // 20) + 1):
        items = items + listed(who, start, **params, page=page)["items"]
    assert len(items) == first["total"]
    return items


def export(who, start: datetime, version: str | None = None, **params):
    version = listed(who, start)["result_version"] if version is None else version
    return who.client.get(EXPORT, params={"period_start": str(start), "result_version": version, **params})


def read(answer, head: list[str] = BINS_HEAD) -> tuple[str, list[dict[str, str]]]:
    """받은 파일의 이름과 줄. BOM, CRLF, 머리글 한 줄도 함께 본다."""
    assert answer.status_code == 200, answer.text
    assert answer.headers["content-type"] == "text/csv; charset=utf-8"
    assert answer.headers["cache-control"] == "no-store"
    start, name = answer.headers["content-disposition"].split("filename*=UTF-8''")
    assert start == "attachment; " and name.isascii()
    assert answer.content.startswith(b"\xef\xbb\xbf") and answer.content.count(b"\xef\xbb\xbf") == 1
    text = answer.content.decode("utf-8-sig")
    assert text.endswith("\r\n")
    lines = list(csv.reader(io.StringIO(text, newline="")))
    assert lines[0] == head
    assert len(lines) > 1 and all(len(line) == len(head) for line in lines)
    return unquote(name), [dict(zip(head, line, strict=True)) for line in lines[1:]]


def ids(rows: list[dict[str, str]]) -> list[str]:
    return [row["수거함 ID"] for row in rows]


def no_file(answer) -> dict:
    assert "content-disposition" not in answer.headers
    assert answer.headers["content-type"] == "application/json"
    return answer.json()


# ---------- 더-44, 더-57: 진짜 결과의 줄 수, 파일 이름, 칸 ----------


def test_더44_수거_권장은_20줄이고_1위는_B008(real):
    who = real(FOLDER30_NEW)
    answer = export(who, DAY30, state="OVER")
    name, rows = read(answer)
    assert (name, len(rows)) == ("수거권장_2026-11-30_0000.csv", 20)
    assert rows[0] == {
        "기준 기간": "2026-11-30 00:00:00 ~ 2026-11-30 12:00:00", "결과를 올린 시각": "2026-12-03 10:00:00",
        "순서": "1", "수거함 ID": "B008", "수거함 이름": "금촌2동 행정복지센터 실습 8호", "구역 ID": "PZ001",
        "구역 이름": "금촌2동 행정복지센터", "유형": "종이팩", "적재율": "94.08", "기준": "75.00", "넘은 폭": "19.08",
        "측정 시각": "2026-11-29 22:59:52", "지난 날": "", "최근 수거 시각": "2026-11-23 23:53:54",
        "상태": "초과",
    }  # fmt: skip
    assert {row["상태"] for row in rows} == {"초과"}
    # 줄 끝은 모두 CRLF다
    assert answer.content.count(b"\r\n") == 21 == answer.content.count(b"\n")


def test_더44_미확인은_11줄이고_적재율과_넘은_폭이_빈칸(real):
    name, rows = read(export(real(FOLDER30_NEW), DAY30, state="UNKNOWN"))
    assert (name, len(rows)) == ("미확인_2026-11-30_0000.csv", 11)
    for row in rows:
        assert (row["상태"], row["적재율"], row["넘은 폭"], row["지난 날"]) == ("미확인", "", "", "")
        assert row["기준"] != ""


def test_더44_거르지_않으면_쪽과_상관없이_120줄이고_화면과_같다(real):
    who = real(FOLDER30_NEW)
    name, rows = read(export(who, DAY30))
    assert (name, len(rows)) == ("수거함목록_2026-11-30_0000.csv", 120)
    states = [row["상태"] for row in rows]
    assert [states.count(state) for state in ("초과", "정상", "미확인")] == [20, 89, 11]
    for row, item in zip(rows, all_listed(who, DAY30), strict=True):
        assert (row["순서"], row["수거함 ID"], row["수거함 이름"], row["구역 ID"], row["구역 이름"], row["유형"]) == (
            str(item["rank"]), item["bin_id"], item["bin_name"], item["zone_id"], item["zone_name"], item["bin_type"],
        )  # fmt: skip
        assert (row["측정 시각"], row["최근 수거 시각"]) == (item["measured_at"] or "", item["last_collected_at"] or "")
        for column, key in (("적재율", "fill_pct"), ("기준", "threshold_pct"), ("넘은 폭", "over_by")):
            expected = "" if item[key] is None else f"{Decimal(item[key]):.2f}"
            assert row[column] == expected
        days = item["days_ago"]
        assert row["지난 날"] == (str(days) if days is not None and days >= 1 else "")


def test_더44_구역과_수거_권장은_4줄(real):
    _, rows = read(export(real(FOLDER30_NEW), DAY30, state="OVER", zone_id="PZ014"))
    assert len(rows) == 4 and {row["구역 ID"] for row in rows} == {"PZ014"}


def test_더57_정상은_89줄이고_이름은_수거함목록(real):
    name, rows = read(export(real(FOLDER30_NEW), DAY30, state="NORMAL"))
    assert (name, len(rows)) == ("수거함목록_2026-11-30_0000.csv", 89)
    assert {row["상태"] for row in rows} == {"정상"}
    assert all(Decimal(row["넘은 폭"]) <= 0 and "-0.00" != row["넘은 폭"] for row in rows)
    assert any(row["넘은 폭"].startswith("-") for row in rows)  # 음수에는 '를 붙이지 않는다


def test_더45_갱신_전은_21줄_11월28일은_10줄_받을_줄이_없으면_JSON(real):
    who = real(FOLDER28, FOLDER30)
    assert len(read(export(who, DAY30, state="OVER"))[1]) == 21
    name, rows = read(export(who, DAY28, state="OVER"))
    assert name == "수거권장_2026-11-28_0000.csv"
    assert sorted(ids(rows)) == ["B032", "B034", "B048", "B049", "B054", "B065", "B080", "B082", "B098", "B118"]
    empty = export(who, DAY28, state="OVER", zone_id="PZ002")
    assert (empty.status_code, no_file(empty)) == (200, NO_ROWS)


def test_더57_순서는_정수이고_지난_날은_1일부터(real):
    who = real(FOLDER28)
    _, rows = read(export(who, DAY28))
    assert [row["순서"] for row in rows] == [str(n) for n in range(1, 121)]
    days = [row["지난 날"] for row in rows]
    assert "0" not in days and "" in days
    assert all(day == "" or (day.isdecimal() and int(day) >= 1) for day in days) and any(days)


@pytest.mark.parametrize(
    "params",
    [
        {"q": "1호"}, {"q": " b00 "}, {"bin_type": "종이팩"}, {"sort": "fill_pct", "order": "desc"},
        {"sort": "zone", "order": "desc", "state": "OVER"}, {"sort": "last_collected_at"},
    ],
)  # fmt: skip
def test_받는_줄과_순서는_목록과_같다(real, params):
    who = real(FOLDER28)
    _, rows = read(export(who, DAY28, **params))
    assert ids(rows) == [item["bin_id"] for item in all_listed(who, DAY28, **params)]


def test_쪽은_받지_않는다(real):
    who = real(FOLDER28)
    for page in ("2", "abc"):  # 보내도 무시한다(Q-119)
        assert len(read(export(who, DAY28, page=page))[1]) == 120


# ---------- result_version과 다시 반영(Q-250, Q-267) ----------


@pytest.fixture
def real_admin(admin):  # noqa: F811
    """원본 수거함 120개가 있는 최고관리자. 결과 Excel을 실제로 올려 반영한다."""
    with transaction() as db:
        old = {row.bin_id for row in db.scalars(select(RawBin))}
        file_id = db.scalar(select(RawFile.id))
        for number, row in enumerate(excel_rows(FOLDER30, "bin_latest"), 10):
            if row["bin_id"] not in old:
                names = ("bin_id", "bin_name", "zone_id", "zone_name", "bin_type", "threshold_pct")
                values = {name: row[name] for name in names}
                db.add(RawBin(file_id=file_id, row_no=number, loaded_at=datetime(2026, 12, 1), **values))
    return admin


def put_result(who, folder: str) -> bool:
    answer = apply(who, ready_bundle(who, *(excel(folder, kind) for kind in ("bin_latest", "bin_hourly"))))
    assert answer.status_code == 200, answer.text
    return answer.json()["already_applied"]


def test_더45_내용이_바뀐_재반영은_409이고_같은_내용이면_새_시각으로_받는다(fake_clock, real_admin):
    put_result(real_admin, FOLDER30)
    old = listed(real_admin, DAY30)["result_version"]
    assert len(read(export(real_admin, DAY30, old, state="OVER"))[1]) == 21
    assert ids(read(export(real_admin, DAY30, old, state="OVER", q="B001"))[1]) == ["B001"]

    fake_clock.forward(minutes=10)
    assert put_result(real_admin, FOLDER30_NEW) is False
    answer = export(real_admin, DAY30, old, state="OVER")
    assert (answer.status_code, no_file(answer)) == (409, CHANGED)
    assert export(real_admin, DAY30, old, state="OVER", q="B001").json() == CHANGED  # 0줄이어도 409가 먼저다

    new = listed(real_admin, DAY30)
    assert new["result_version"] != old
    _, rows = read(export(real_admin, DAY30, new["result_version"], state="OVER"))
    assert len(rows) == 20 and "B001" not in ids(rows)
    assert {row["결과를 올린 시각"] for row in rows} == {new["uploaded_at"]} == {"2026-12-03 09:10:00"}
    assert export(real_admin, DAY30, new["result_version"], state="OVER", q="B001").json() == NO_ROWS  # Q-294

    # 같은 파일을 다시 올려 “이미 반영됨”: 앞에서 받은 result_version으로 그대로 받는다
    fake_clock.forward(minutes=10)
    assert put_result(real_admin, FOLDER30_NEW) is True
    _, again = read(export(real_admin, DAY30, new["result_version"], state="OVER"))
    assert ids(again) == ids(rows)
    assert {row["결과를 올린 시각"] for row in again} == {"2026-12-03 09:20:00"}
    assert listed(real_admin, DAY30)["result_version"] == new["result_version"]


def test_한_종류만_바뀐_재반영도_409(admin):  # noqa: F811
    apply(admin, ready_bundle(admin))
    first = listed(admin, DAY28)["result_version"]
    apply(admin, ready_bundle(admin, latest=LATEST_CHANGED))
    second = listed(admin, DAY28)["result_version"]
    lines = [*hourly_rows()[:-1], hourly_line("B002", 11, "1", "0", "10")]
    apply(admin, ready_bundle(admin, latest=LATEST_CHANGED, hourly=xlsx(lines, kind="bin_hourly")))
    third = listed(admin, DAY28)["result_version"]
    assert len({first, second, third}) == 3
    (latest1, hourly1), (latest2, hourly2), (latest3, hourly3) = (v.split("-") for v in (first, second, third))
    assert hourly1 == hourly2 != hourly3 and latest1 != latest2 == latest3
    for old in (first, second):
        assert export(admin, DAY28, old).json() == CHANGED
    assert len(read(export(admin, DAY28, third))[1]) == 2


# ---------- 값의 모양 ----------


def test_소수는_둘째_자리로_반올림하고_마이너스_0은_없다(me, save_result):  # noqa: F811
    fills = {"B1": "79.996", "B2": "76.5", "B3": "79.995", "B4": "89.995", "B5": "80"}
    save_result(DAY28, [bin_row(bin_id, fill=fill) for bin_id, fill in fills.items()], [hour_row("B1")])
    _, rows = read(export(me, DAY28, sort="bin_id"))
    assert [(row["적재율"], row["기준"], row["넘은 폭"]) for row in rows] == [
        ("80.00", "80.00", "0.00"), ("76.50", "80.00", "-3.50"), ("80.00", "80.00", "-0.01"),
        ("90.00", "80.00", "10.00"), ("80.00", "80.00", "0.00"),
    ]  # fmt: skip
    assert b"-0.00" not in export(me, DAY28).content


@pytest.mark.parametrize("start", ["=", "+", "-", "@", "\t", "\r"])
def test_글자_칸이_수식으로_시작하면_작은따옴표를_붙인다(me, save_result, start):  # noqa: F811
    text = f"{start}1+1"
    line = bin_row(text, zone=f"{start}Z", fill="70", bin_name=text, zone_name=text, bin_type=text)
    save_result(DAY28, [line], [])
    row = read(export(me, DAY28))[1][0]
    assert {row[name] for name in ("수거함 ID", "수거함 이름", "구역 이름", "유형")} == {f"'{text}"}
    assert row["구역 ID"] == f"'{start}Z"
    assert row["넘은 폭"] == "-10.00"  # 숫자 칸은 그대로


@pytest.mark.parametrize(
    ("value", "guarded"),
    [
        (" =1+1", True), ("\n=1+1", True), ("  -x", True), ("\u3000=1+1", True), ("\u00a0@x", True), (" \r\n\t +1", True),
        ("\t가", True), ("\r가", True),  # 탭과 CR로 시작하면 뒤와 상관없이 붙인다
        (" ", False), ("\u3000", False), ("\n", False), ("", False),
        (" 새봄", False), ("\n새봄", False), ("\u3000새봄", False), (" 1=1", False), ("새봄 =1", False), (" '=1", False),
    ],
)  # fmt: skip
def test_공백_뒤의_수식도_막고_값의_공백은_그대로_둔다(value, guarded):
    [[shown], [number]] = list(
        csv.reader(io.StringIO(export_csv.to_bytes([value], [[Decimal("-1")]]).decode("utf-8-sig"), newline=""))
    )
    assert (shown, number) == (value, "-1.00")  # 머리글은 막지 않는다
    content = export_csv.to_bytes(["이름", "수"], [[value, -3]]).decode("utf-8-sig")
    assert list(csv.reader(io.StringIO(content, newline="")))[1] == [f"'{value}" if guarded else value, "-3"]


@pytest.mark.parametrize("name", [" =1+1", "\n=1+1", "  -x", "\u3000=1+1"])
def test_공백_뒤_수식은_목록과_대기_목록_파일에서도_막는다(me, save_result, queue_world, name):  # noqa: F811
    save_result(DAY28, [bin_row("B1", fill="70", bin_name=name)], [])
    row = read(export(me, DAY28))[1][0]
    assert (row["수거함 이름"], row["넘은 폭"]) == (f"'{name}", "-10.00")
    add_items({"assignee": name})
    assert read(queue_world.get(QUEUE_EXPORT), QUEUE_HEAD)[1][0]["담당자"] == f"'{name}"


def test_쉼표_따옴표_줄바꿈이_든_이름도_한_칸이다(me, save_result):  # noqa: F811
    name = '가,"나"\n다=1'
    save_result(DAY28, [bin_row("B1", bin_name=name)], [])
    assert read(export(me, DAY28))[1][0]["수거함 이름"] == name


# ---------- 오류와 순서(더-47, 더-56, 설계.md 4.9절) ----------


def test_목록_CSV의_검사_순서(client, real, set_permission):
    who = real(FOLDER28)
    good = listed(who, DAY28)["result_version"]
    bad = {"period_start": "BAD", "state": "BAD"}
    answer = client.get(EXPORT, params=bad)
    assert (answer.status_code, answer.json()) == (401, UNAUTHENTICATED)

    # 다운로드 권한만 없음 → 메뉴 권한이 없음. 둘 다 입력 모양보다 먼저 403
    for action in ("DOWNLOAD", "READ", "ACCESS"):
        set_permission("USER", "BINS", action, False)
        answer = who.client.get(EXPORT, params=bad)
        assert (answer.status_code, no_file(answer)) == (403, FORBIDDEN)
        set_permission("USER", "BINS", action, True)

    def ask(**params):
        answer = who.client.get(EXPORT, params=params)
        return answer.status_code, no_file(answer)

    def wrong(item: str, field: str) -> tuple[int, dict]:
        return 400, {"code": "INVALID_FILTER", "message": f"조회 조건을 확인해 주세요: {item}", "field": field}

    day, missing = str(DAY28), {"code": "VALIDATION_ERROR", "message": "필수 항목입니다"}
    # 모양 400은 반영 안 된 기간(404)보다 먼저다
    assert ask(period_start="2026-01-01 00:00:00") == (400, {**missing, "field": "result_version"})
    assert ask(period_start=day, result_version="") == (400, {**missing, "field": "result_version"})
    assert ask(result_version=good) == (400, {**missing, "field": "period_start"})
    status, body = ask(period_start="2026-11-28", result_version=good)
    assert (status, body["code"], body["field"]) == (400, "INVALID_DATETIME", "period_start")
    assert ask(period_start=day, result_version="1-1", state="BAD") == wrong("상태", "state")
    assert ask(period_start=day, result_version="1-1", sort="BAD") == wrong("정렬", "sort")
    assert ask(period_start=day, result_version="1-1", order="BAD") == wrong("정렬 방향", "order")
    status, body = ask(period_start=day, state="BAD")
    assert (status, body["code"]) == (400, "VALIDATION_ERROR")
    assert {line["field"] for line in body["errors"]} == {"result_version", "state"}
    # 404 → 409 → 구역·유형 400
    assert ask(period_start="2026-01-01 00:00:00", result_version="1-1", zone_id="NOPE") == (404, NOT_FOUND)
    assert ask(period_start=day, result_version="1-1", zone_id="NOPE") == (409, CHANGED)
    assert ask(period_start=day, result_version=good, zone_id="NOPE") == wrong("구역", "zone_id")
    assert ask(period_start=day, result_version=good, bin_type="NOPE", state="OVER") == wrong("유형", "bin_type")


def test_반영된_결과가_하나도_없으면_404(me):  # noqa: F811
    answer = me.client.get(EXPORT, params={"period_start": str(DAY28), "result_version": "1-2"})
    assert (answer.status_code, no_file(answer)) == (404, NOT_FOUND)


def test_더46_목록은_네_역할_모두_받는다(real, make_user, browser):
    real(FOLDER28)
    for role in ("SUPER", "MIDDLE", "GENERAL"):
        login_id = f"u_{role.lower()}"
        make_user(login_id, role)
        assert len(read(export(browser(login_id), DAY28, state="OVER"))[1]) == 10


def test_더47_만드는_중_500이면_파일이_가지_않는다(real, queue_world, monkeypatch):
    who, boss = real(FOLDER28), queue_world
    add_items({})
    version = listed(who, DAY28)["result_version"]

    def broken(*_):
        raise RuntimeError("만들지 못함")

    monkeypatch.setattr(export_csv, "to_bytes", broken)
    for answer in (export(who, DAY28, version), boss.get(QUEUE_EXPORT)):
        body = no_file(answer)
        assert (answer.status_code, body["code"]) == (500, "INTERNAL_ERROR")
        assert body["trace_id"]


def test_화면이_파일_이름을_읽을_수_있다(real, origin):
    who = real(FOLDER28)
    who.client.headers["Origin"] = origin
    answer = export(who, DAY28)
    assert answer.headers["access-control-expose-headers"] == "Content-Disposition"
    assert answer.headers["access-control-allow-origin"] == origin


def test_설명서에_적힌_상태(app):
    paths = app.openapi()["paths"]
    for path, statuses in (
        (EXPORT, {"200", "400", "401", "403", "404", "409", "500"}),
        (QUEUE_EXPORT, {"200", "400", "401", "403", "500"}),
    ):
        responses = paths[path]["get"]["responses"]
        assert set(responses) == statuses
        assert set(responses["200"]["content"]) == {"text/csv", "application/json"}
    assert app.openapi()["components"]["schemas"]["BinPageOut"]["properties"]["result_version"]["type"] == "string"


# ---------- 대기 목록 ----------


@pytest.fixture
def queue_world(make_user, browser, fake_clock):
    """오늘은 2026-12-11 09:00(한국시간). 로그인한 최고관리자. 끝나면 대기를 지운다(회원보다 먼저)."""
    fake_clock.now = datetime(2026, 12, 11, 9, 0, 0)
    make_user("boss1", "SUPER")
    yield browser("boss1")
    with transaction() as db:
        db.execute(delete(QueueItem))


def add_items(*items: dict) -> None:
    with transaction() as db:
        owner = db.scalar(select(User.id).where(User.login_id == "boss1"))
        for number, values in enumerate(items, 1):
            first = {
                "bin_id": f"B{number:03d}", "bin_name": f"{number}호", "zone_id": "PZ001", "zone_name": "새봄",
                "period_start": DAY30, "assignee": "김수거", "due_date": datetime(2026, 12, 11), "status": "WAITING",
                "created_by": owner, "created_at": datetime(2026, 12, 10, 8, 30, 5),
            }  # fmt: skip
            db.add(QueueItem(**{**first, **values}))
            db.flush()


def test_더46_대기_목록은_상태_거르기_그대로_쪽과_상관없이_전부(queue_world):
    today = datetime(2026, 12, 11)
    add_items(
        *({"due_date": today + timedelta(days=number % 3)} for number in range(22)),
        {"due_date": today - timedelta(days=1), "bin_id": "B901"},
        {"due_date": today - timedelta(days=2), "bin_id": "B902", "status": "DONE", "done_at": datetime(2026, 12, 10, 9)},
        {"bin_id": "B903", "deleted_at": datetime(2026, 12, 10, 9)},
    )
    name, rows = read(queue_world.get(f"{QUEUE_EXPORT}?status=WAITING"), QUEUE_HEAD)
    assert (name, len(rows)) == ("수거대기_2026-12-11.csv", 23)
    assert rows[0] == {
        "수거함 ID": "B901", "수거함 이름": "23호", "구역 ID": "PZ001", "구역 이름": "새봄", "담당자": "김수거",
        "예정일": "2026-12-10", "예정일 지남": "예정일 지남", "상태": "대기", "담은 기간": "2026-11-30 00:00:00",
        "담은 시각": "2026-12-10 08:30:05", "완료 시각": "",
    }  # fmt: skip
    assert {row["예정일 지남"] for row in rows[1:]} == {""}  # 예정일 당일은 지나지 않았다
    pages = [queue_world.get(f"{QUEUE}?status=WAITING&page={page}").json()["items"] for page in (1, 2)]
    assert ids(rows) == [item["bin_id"] for page in pages for item in page]

    _, done = read(queue_world.get(f"{QUEUE_EXPORT}?status=DONE"), QUEUE_HEAD)
    assert [(r["수거함 ID"], r["상태"], r["예정일 지남"], r["완료 시각"]) for r in done] == [
        ("B902", "완료", "", "2026-12-10 09:00:00")
    ]
    _, every = read(queue_world.get(f"{QUEUE_EXPORT}?page=2"), QUEUE_HEAD)
    assert len(every) == 24 and "B903" not in ids(every)


def test_더57_담당자의_수식을_막는다(queue_world):
    add_items({"assignee": "=1+1"}, {"assignee": "김=수거"})
    _, rows = read(queue_world.get(QUEUE_EXPORT), QUEUE_HEAD)
    assert [row["담당자"] for row in rows] == ["'=1+1", "김=수거"]


def test_더45_더56_대기가_0건이면_JSON(queue_world):
    assert (queue_world.get(QUEUE_EXPORT).status_code, no_file(queue_world.get(QUEUE_EXPORT))) == (200, NO_ROWS)
    add_items({"deleted_at": datetime(2026, 12, 10, 9)})
    assert queue_world.get(QUEUE_EXPORT).json() == NO_ROWS
    add_items({})
    assert queue_world.get(f"{QUEUE_EXPORT}?status=DONE").json() == NO_ROWS


def test_더56_대기_목록_CSV의_권한과_검사_순서(client, queue_world, make_user, browser, set_permission):
    add_items({})
    bad = f"{QUEUE_EXPORT}?status=BAD"
    assert (client.get(bad).status_code, client.get(bad).json()) == (401, UNAUTHENTICATED)
    for login_id, role in (("kim01", "USER"), ("mid01", "MIDDLE"), ("gen01", "GENERAL")):
        make_user(login_id, role)
        if role != "USER":  # 접근·조회만 켜고 다운로드는 꺼짐
            for action in ("ACCESS", "READ"):
                set_permission(role, "QUEUE", action, True)
            assert browser(login_id).get(QUEUE).status_code == 200
        for path in (bad, QUEUE_EXPORT):
            answer = browser(login_id).get(path)
            assert (answer.status_code, no_file(answer)) == (403, FORBIDDEN)

    mid = browser("mid01")
    set_permission("MIDDLE", "QUEUE", "DOWNLOAD", True)
    assert len(read(mid.get(QUEUE_EXPORT), QUEUE_HEAD)[1]) == 1
    set_permission("MIDDLE", "QUEUE", "READ", False)  # 다운로드만 남아도 메뉴가 닫히면 받지 못한다
    assert mid.get(QUEUE_EXPORT).json() == FORBIDDEN
    set_permission("MIDDLE", "QUEUE", "READ", True)
    set_permission("MIDDLE", "QUEUE", "DOWNLOAD", False)
    assert mid.get(QUEUE_EXPORT).json() == FORBIDDEN
    assert mid.get("/api/auth/me").status_code == 200  # 로그인은 그대로

    answer = queue_world.get(bad)
    assert (answer.status_code, no_file(answer)) == (
        400, {"code": "INVALID_FILTER", "message": "조회 조건을 확인해 주세요: 상태", "field": "status"},
    )  # fmt: skip
