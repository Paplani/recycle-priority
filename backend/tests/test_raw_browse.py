"""원본 조회 (설계.md 4.6절, FR-20, S-14, Q-163·164)"""

import csv
import time
from datetime import datetime
from decimal import Decimal

import pytest
from sqlalchemy import delete, update

from app import cli
from app.core.config import ROOT_DIR
from app.core.db import transaction
from app.models import Menu, RawBin, RawBinCollection, RawBinMeasurement, RawFile, RawLoadError

SAMPLE = ROOT_DIR / "data" / "재활용_수거_우선순위" / "샘플 CSV"
RAW_MODELS = (RawBinMeasurement, RawBinCollection, RawBin, RawLoadError, RawFile)
BASE = "/api/admin/raw"
FORBIDDEN = {"code": "FORBIDDEN", "message": "권한이 없습니다"}
UNAUTHENTICATED = {"code": "UNAUTHENTICATED", "message": "다시 로그인해 주세요"}
EMPTY = {"items": [], "total": 0, "page": 1, "size": 20}
LOADED = datetime(2026, 12, 3, 9, 0, 0)  # fake_clock의 처음 시각

# 수거함 25개. B001~B020은 새봄 구역 종이팩, B021~B025는 가람_숲 East 구역 투명페트병.
# B023·B024는 이름에 영문이 있다(대소문자를 구분하지 않는 찾기, Q-166)
BINS = [
    (f"B{n:03}", f"새봄 {n}호", "PZ001", "새봄 구역", "종이팩", "80") for n in range(1, 21)
] + [
    ("B021", "가람_숲 1호", "PZ002", "가람_숲 East", "투명페트병", "75.5"),
    ("B022", "가람%숲 2호", "PZ002", "가람_숲 East", "투명페트병", "0"),
    ("B023", "가람 Park 3호", "PZ002", "가람_숲 East", "투명페트병", "100"),
    ("B024", "가람 PARK 4호", "PZ002", "가람_숲 East", "투명페트병", "99.99999999"),
    ("B025", "가람 5호", "PZ002", "가람_숲 East", "투명페트병", "85"),
]
MEASUREMENTS = [
    ("ME01", "B001", "2026-11-28 00:00:00", "80.12"),
    ("ME02", "B001", "2026-11-28 23:59:59", "0"),
    ("ME03", "B001", "2026-11-29 00:00:00", "100"),
    ("ME04", "B002", "2026-11-28 12:00:00", "50.5"),
    ("ME05", "B021", "2026-11-27 23:59:59", "75.5"),
    ("ME05", "B021", "2026-11-27 23:59:59", "75.5"),  # 겹친 줄도 그대로 있다
    ("ME06", "B023", "2026-11-28 06:00:00", "99.9"),
]
COLLECTIONS = [
    ("CO01", "B001", "2026-11-27 23:59:59"),
    ("CO02", "B001", "2026-11-28 00:00:00"),
    ("CO03", "B002", "2026-11-28 10:00:00"),
    ("CO04", "B021", "2026-11-29 00:00:00"),
]


def write_csv(path, head: str, lines) -> None:
    text = "".join(",".join(line) + "\r\n" for line in [head.split(","), *lines])
    path.write_bytes(text.encode())


@pytest.fixture
def raw_clean(engine):
    yield
    with transaction() as db:
        for model in RAW_MODELS:
            db.execute(delete(model))


@pytest.fixture
def loaded(tmp_path, fake_clock, raw_clean):
    write_csv(tmp_path / "master.csv", "bin_id,bin_name,zone_id,zone_name,bin_type,threshold_pct", BINS)
    write_csv(tmp_path / "measurements.csv", "measurement_id,bin_id,measured_at,fill_pct", MEASUREMENTS)
    write_csv(tmp_path / "collections.csv", "collection_id,bin_id,collected_at", COLLECTIONS)
    assert cli.main(["load-raw", str(tmp_path)]) == 0
    with transaction() as db:
        return {file.file_name: file.id for file in db.query(RawFile)}


@pytest.fixture
def admin(make_user, browser):
    make_user("admin1", role="SUPER")
    return browser("admin1")


def get(who, path: str, **params):
    return who.client.get(BASE + path, params=params)


def ids(answer, column: str) -> list[str]:
    assert answer.status_code == 200, answer.text
    return [row[column] for row in answer.json()["items"]]


# ---------- 권한 ----------

PATHS = ("/bins", "/measurements", "/collections")


def test_권한(make_user, browser, set_permission, raw_clean):
    for path in PATHS:
        answer = browser().get(BASE + path)
        assert (answer.status_code, answer.json()) == (401, UNAUTHENTICATED)
    make_user("admin1", role="SUPER")
    make_user("mid1", role="MIDDLE")
    make_user("user1", role="USER")
    boss, mid, user = browser("admin1"), browser("mid1"), browser("user1")
    for path in PATHS:
        assert (boss.get(BASE + path).status_code, boss.get(BASE + path).json()) == (200, EMPTY)
        # 처음에는 중간관리자에게 꺼져 있고, 사용자에게는 줄이 없다.
        for who in (mid, user):
            assert (who.get(BASE + path).status_code, who.get(BASE + path).json()) == (403, FORBIDDEN)
    set_permission("MIDDLE", "RAW", "ACCESS", True)
    assert {mid.get(BASE + path).status_code for path in PATHS} == {403}  # 조회가 꺼져 있음
    set_permission("MIDDLE", "RAW", "READ", True)
    assert {mid.get(BASE + path).status_code for path in PATHS} == {200}
    set_permission("MIDDLE", "RAW", "ACCESS", False)  # 메뉴 접근권을 거두면 403
    assert {mid.get(BASE + path).status_code for path in PATHS} == {403}
    # 메뉴를 끄면 최고관리자도 403
    with transaction() as db:
        db.execute(update(Menu).where(Menu.code == "RAW").values(is_active=False))
    assert {boss.get(BASE + path).status_code for path in PATHS} == {403}
    # 권한을 먼저 본 뒤에 입력을 본다
    assert get(boss, "/measurements", fill_min="200").status_code == 403


# ---------- 수거함 ----------


def test_수거함_전체와_한_줄의_칸(admin, loaded):
    body = get(admin, "/bins").json()
    assert (body["total"], body["page"], body["size"], len(body["items"])) == (25, 1, 20, 20)
    assert body["items"][0] == {
        "bin_id": "B001", "bin_name": "새봄 1호", "zone_id": "PZ001", "zone_name": "새봄 구역",
        "bin_type": "종이팩", "threshold_pct": "80", "file_id": loaded["master.csv"], "row_no": 2,
        "loaded_at": "2026-12-03 09:00:00", "first_loaded_at": "2026-12-03 09:00:00",
    }  # fmt: skip
    # 순서는 파일의 줄 순서
    assert [row["row_no"] for row in body["items"]] == list(range(2, 22))
    page2 = get(admin, "/bins", page=2).json()
    assert (page2["page"], page2["total"], ids_of(page2, "bin_id")) == (2, 25, ["B021", "B022", "B023", "B024", "B025"])
    assert [row["threshold_pct"] for row in page2["items"]] == ["75.5", "0", "100", "99.99999999", "85"]
    assert get(admin, "/bins", page=3).json() == {**EMPTY, "total": 25, "page": 3}  # 끝을 넘은 쪽은 빈 목록


def ids_of(body, column: str) -> list[str]:
    return [row[column] for row in body["items"]]


def test_수거함_조건(admin, loaded):
    assert ids(get(admin, "/bins", bin_id="B021"), "bin_id") == ["B021"]
    assert get(admin, "/bins", zone_id="PZ002").json()["total"] == 5
    assert get(admin, "/bins", bin_type="종이팩").json()["total"] == 20
    # 이름은 일부. %와 _는 글자 그대로
    assert ids(get(admin, "/bins", bin_name="1호"), "bin_id") == ["B001", "B011", "B021"]
    assert ids(get(admin, "/bins", bin_name="_"), "bin_id") == ["B021"]
    assert ids(get(admin, "/bins", bin_name="%"), "bin_id") == ["B022"]
    assert get(admin, "/bins", zone_name="가람_").json()["total"] == 5
    assert get(admin, "/bins", zone_name="봄 구").json()["total"] == 20
    # 경보 기준: 최소 이상, 최대 이하. 0~100의 소수를 받는다
    assert ids(get(admin, "/bins", threshold_min="85"), "bin_id") == ["B023", "B024", "B025"]
    assert ids(get(admin, "/bins", threshold_max="75.5"), "bin_id") == ["B021", "B022"]
    assert ids(get(admin, "/bins", threshold_min="0", threshold_max="0"), "bin_id") == ["B022"]
    assert ids(get(admin, "/bins", threshold_min="99.99999999", threshold_max="100"), "bin_id") == ["B023", "B024"]
    assert ids(get(admin, "/bins", threshold_min="75.5", threshold_max="75.5"), "bin_id") == ["B021"]
    # 함께 건 조건
    found = get(admin, "/bins", zone_id="PZ002", bin_type="투명페트병", bin_name="가람", threshold_min="80", threshold_max="99.9")
    assert ids(found, "bin_id") == ["B025"]
    assert get(admin, "/bins", zone_id="PZ001", bin_type="투명페트병").json() == EMPTY
    # 빈 칸은 조건으로 보지 않는다
    assert get(admin, "/bins", bin_id="", bin_name="", zone_id="").json()["total"] == 25


def test_Q166_글자_조건의_빈칸과_대소문자(admin, loaded):
    def total(**params) -> int:
        return get(admin, "/bins", **params).json()["total"]

    # 이름은 대소문자를 구분하지 않는다
    for text in ("park", "PARK", "Park", "pArK", "람 park", " park ", "\tPark\n"):
        assert ids(get(admin, "/bins", bin_name=text), "bin_id") == ["B023", "B024"], text
    assert ids(get(admin, "/bins", bin_name="PARK 4"), "bin_id") == ["B024"]
    for text in ("east", "EAST", " 숲 east ", "가람_숲 EAST"):
        assert total(zone_name=text) == 5, text
    # 앞뒤 빈칸만 뺀다. 가운데 빈칸은 그대로
    assert ids(get(admin, "/bins", bin_name=" 새봄 1호 "), "bin_id") == ["B001"]
    assert total(bin_name="새봄  1호") == 0
    # 빈칸만 있는 값은 조건이 아니다
    assert total(bin_name="   ", zone_name=" ", bin_id="  ", zone_id="\t", bin_type=" ") == 25
    # %·_는 대소문자를 무시해도 글자 그대로
    assert ids(get(admin, "/bins", bin_name=" _ "), "bin_id") == ["B021"]
    assert ids(get(admin, "/bins", bin_name="%숲"), "bin_id") == ["B022"]
    # ID·유형은 앞뒤 빈칸을 빼고 대소문자까지 똑같아야 한다
    assert ids(get(admin, "/bins", bin_id=" B001 "), "bin_id") == ["B001"]
    assert total(bin_id="b001") == 0
    assert total(zone_id=" PZ002 ") == 5
    assert total(zone_id="pz002") == 0
    assert total(bin_type=" 종이팩 ") == 20
    assert total(bin_type="종이") == 0  # 유형은 일부가 아니라 똑같은 것
    # 측정·수거의 ID도 같다
    assert ids(get(admin, "/measurements", measurement_id=" ME01 "), "measurement_id") == ["ME01"]
    assert ids(get(admin, "/measurements", bin_id=" B002 "), "measurement_id") == ["ME04"]
    assert get(admin, "/measurements", measurement_id="me01").json() == EMPTY
    assert get(admin, "/measurements", bin_id="b001").json() == EMPTY
    assert get(admin, "/measurements", measurement_id=" ").json()["total"] == 7
    assert ids(get(admin, "/collections", collection_id=" CO04 "), "collection_id") == ["CO04"]
    assert ids(get(admin, "/collections", bin_id=" B002"), "collection_id") == ["CO03"]
    assert get(admin, "/collections", collection_id="co04").json() == EMPTY
    assert get(admin, "/collections", bin_id="b001").json() == EMPTY
    assert get(admin, "/collections", collection_id=" ", bin_id=" ").json()["total"] == 4


def test_수거함_적재일(admin, loaded):
    def total(**params) -> int:
        return get(admin, "/bins", **params).json()["total"]

    # 적재일은 날짜만 뜻한다(설계 4.1절). 넣은 시각은 2026-12-03 09:00:00
    assert total(date_from="2026-12-03 00:00:00", date_to="2026-12-04 00:00:00") == 25
    assert total(date_from="2026-12-03 00:00:00") == 25  # 이상
    assert total(date_from="2026-12-04 00:00:00") == 0
    assert total(date_to="2026-12-03 00:00:00") == 0  # 미만
    assert total(date_to="2026-12-04 00:00:00") == 25


@pytest.mark.parametrize("value", ["2026-12-03 09:00:00", "2026-12-03 00:00:01", "2026-12-03 23:59:59", "2026-12-03 12:00:00"])
@pytest.mark.parametrize("field", ["date_from", "date_to"])
def test_수거함_적재일은_00시만_받는다(admin, loaded, field, value):
    answer = get(admin, "/bins", **{field: value})
    assert (answer.status_code, answer.json()) == (
        400, {"code": "INVALID_DATETIME", "message": "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.", "field": field},
    )  # fmt: skip
    # 측정·수거의 날짜 조건은 시각까지 받는다(바뀌지 않음)
    for path in ("/measurements", "/collections"):
        assert get(admin, path, **{field: value}).status_code == 200


@pytest.mark.parametrize(
    "params",
    [{"bin_id": "B999"}, {"bin_id": "b001"}, {"zone_id": "없는 구역"}, {"bin_type": "캔"}, {"bin_name": "없는 이름"},
     {"zone_name": "없음"}, {"zone_id": "pz002"}],
)  # fmt: skip
def test_Q163_원본에_없는_값은_0건(admin, loaded, params):
    answer = get(admin, "/bins", **params)
    assert (answer.status_code, answer.json()) == (200, EMPTY)


# ---------- 측정 ----------


def test_측정_전체와_한_줄의_칸(admin, loaded):
    body = get(admin, "/measurements").json()
    assert body["total"] == 7
    assert body["items"][0] == {
        "measurement_id": "ME03", "bin_id": "B001", "measured_at": "2026-11-29 00:00:00", "fill_pct": "100",
        "file_id": loaded["measurements.csv"], "row_no": 4, "loaded_at": "2026-12-03 09:00:00",
    }  # fmt: skip
    assert list(body["items"][0]) == ["measurement_id", "bin_id", "measured_at", "fill_pct", "file_id", "row_no", "loaded_at"]
    # 측정 시각의 최근 것부터, 같으면 파일의 줄 순서(Q-199)
    assert [row["row_no"] for row in body["items"]] == [4, 3, 5, 8, 2, 6, 7]
    assert [row["fill_pct"] for row in body["items"]] == ["100", "0", "50.5", "99.9", "80.12", "75.5", "75.5"]


def test_측정_조건(admin, loaded):
    day = {"date_from": "2026-11-28 00:00:00", "date_to": "2026-11-29 00:00:00"}
    # 날짜는 이상·미만
    assert ids(get(admin, "/measurements", **day), "measurement_id") == ["ME02", "ME04", "ME06", "ME01"]
    assert ids(get(admin, "/measurements", measurement_id="ME05"), "row_no") == [6, 7]
    assert ids(get(admin, "/measurements", bin_id="B001"), "measurement_id") == ["ME03", "ME02", "ME01"]
    # 적재율: 최소 이상, 최대 이하
    assert ids(get(admin, "/measurements", fill_min="80.12"), "measurement_id") == ["ME03", "ME06", "ME01"]
    assert ids(get(admin, "/measurements", fill_max="0"), "measurement_id") == ["ME02"]
    assert ids(get(admin, "/measurements", fill_min="100", fill_max="100"), "measurement_id") == ["ME03"]
    assert ids(get(admin, "/measurements", fill_min="50.5", fill_max="80.11"), "measurement_id") == ["ME04", "ME05", "ME05"]
    # 함께 건 조건 (S-14의 모양: 날짜 + 수거함 + 적재율 범위)
    assert ids(get(admin, "/measurements", **day, bin_id="B001", fill_min="0.5", fill_max="100"), "measurement_id") == ["ME01"]
    assert get(admin, "/measurements", **day, bin_id="B021").json() == EMPTY
    assert get(admin, "/measurements", measurement_id="ME99").json() == EMPTY
    assert get(admin, "/measurements", bin_id="B999").json() == EMPTY


# ---------- 수거 ----------


def test_수거(admin, loaded):
    body = get(admin, "/collections").json()
    assert body["total"] == 4
    assert body["items"][0] == {
        "collection_id": "CO04", "bin_id": "B021", "collected_at": "2026-11-29 00:00:00",
        "file_id": loaded["collections.csv"], "row_no": 5, "loaded_at": "2026-12-03 09:00:00",
    }  # fmt: skip
    # 수거 시각의 최근 것부터(Q-199)
    assert [row["collection_id"] for row in body["items"]] == ["CO04", "CO03", "CO02", "CO01"]
    day = {"date_from": "2026-11-28 00:00:00", "date_to": "2026-11-29 00:00:00"}
    assert ids(get(admin, "/collections", **day), "collection_id") == ["CO03", "CO02"]
    assert ids(get(admin, "/collections", bin_id="B001"), "collection_id") == ["CO02", "CO01"]
    assert ids(get(admin, "/collections", collection_id="CO04"), "collection_id") == ["CO04"]
    assert ids(get(admin, "/collections", **day, bin_id="B002"), "collection_id") == ["CO03"]
    assert get(admin, "/collections", collection_id="CO99").json() == EMPTY
    assert get(admin, "/collections", **day, bin_id="B021").json() == EMPTY


def test_원본을_넣기_전에는_0건(admin, raw_clean):
    for path in PATHS:
        assert get(admin, path).json() == EMPTY


# ---------- 잘못된 조건 ----------


def invalid_filter(field: str, item: str) -> dict:
    return {"code": "INVALID_FILTER", "message": f"조회 조건을 확인해 주세요: {item}", "field": field}


@pytest.mark.parametrize("value", ["-0.01", "100.01", "-1", "101", "1000", "abc", "1e2", "NaN", " 5", "", "50."])
@pytest.mark.parametrize(
    "path,field,item",
    [("/measurements", "fill_min", "적재율 최소"), ("/measurements", "fill_max", "적재율 최대"),
     ("/bins", "threshold_min", "경보 기준 최소"), ("/bins", "threshold_max", "경보 기준 최대")],
)  # fmt: skip
def test_Q164_0에서_100_밖이면_400(admin, loaded, path, field, item, value):
    answer = get(admin, path, **{field: value})
    assert (answer.status_code, answer.json()) == (400, invalid_filter(field, item))


@pytest.mark.parametrize("value", ["0", "100", "0.0", "100.00", "50.123456789", "-0"])
def test_Q164_0에서_100_사이는_받는다(admin, loaded, value):
    for path, field in (("/measurements", "fill_min"), ("/measurements", "fill_max"), ("/bins", "threshold_min"), ("/bins", "threshold_max")):
        assert get(admin, path, **{field: value}).status_code == 200


def test_최소가_최대보다_크면_400(admin, loaded):
    answer = get(admin, "/measurements", fill_min="80", fill_max="79.99")
    assert (answer.status_code, answer.json()) == (400, invalid_filter("fill_min", "적재율 범위"))
    answer = get(admin, "/bins", threshold_min="90", threshold_max="80")
    assert (answer.status_code, answer.json()) == (400, invalid_filter("threshold_min", "경보 기준 범위"))


@pytest.mark.parametrize("path", PATHS)
def test_날짜(admin, loaded, path):
    reversed_ = {"code": "INVALID_PERIOD", "message": "시작은 끝보다 빨라야 합니다", "field": "date_from"}
    late = "2026-11-27 00:00:00" if path == "/bins" else "2026-11-27 23:59:59"  # 적재일은 00시만 받는다
    for date_to in ("2026-11-28 00:00:00", late):  # 같거나 늦음
        answer = get(admin, path, date_from="2026-11-28 00:00:00", date_to=date_to)
        assert (answer.status_code, answer.json()) == (400, reversed_)
    wrong = {"code": "INVALID_DATETIME", "message": "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요."}
    for field in ("date_from", "date_to"):
        for value in ("2026-11-28", "2026-02-30 00:00:00", "2026/11/28 00:00:00", ""):
            answer = get(admin, path, **{field: value})
            assert (answer.status_code, answer.json()) == (400, {**wrong, "field": field})


def test_여러_칸이_틀리면_모두_알린다(admin, loaded):
    answer = get(admin, "/measurements", fill_min="-1", fill_max="101", date_from="2026-11-28")
    body = answer.json()
    assert (answer.status_code, body["code"], body["field"]) == (400, "VALIDATION_ERROR", "date_from")
    assert {line["field"] for line in body["errors"]} == {"date_from", "fill_min", "fill_max"}
    # 칸 하나로는 알 수 없는 오류 둘
    answer = get(admin, "/measurements", fill_min="90", fill_max="10", date_from="2026-11-29 00:00:00", date_to="2026-11-28 00:00:00")
    assert (answer.status_code, answer.json()) == (400, {
        "code": "VALIDATION_ERROR", "message": "시작은 끝보다 빨라야 합니다", "field": "date_from",
        "errors": [{"field": "date_from", "message": "시작은 끝보다 빨라야 합니다"},
                   {"field": "fill_min", "message": "조회 조건을 확인해 주세요: 적재율 범위"}],
    })  # fmt: skip


@pytest.mark.parametrize("path", PATHS)
def test_쪽_번호와_모르는_값(admin, loaded, path):
    for page in ("0", "-1", "a", ""):
        answer = get(admin, path, page=page)
        assert (answer.status_code, answer.json()) == (400, invalid_filter("page", "쪽 번호"))
    assert get(admin, path, page="99").json()["items"] == []
    # 주소의 모르는 값은 무시한다(Q-119)
    assert get(admin, path, unknown="x").json()["total"] == get(admin, path).json()["total"]


def test_설명서에_적힌_상태(app):
    paths = app.openapi()["paths"]
    for path in PATHS:
        responses = paths[BASE + path]["get"]["responses"]
        assert set(responses) == {"200", "400", "401", "403", "500"}, path
        assert "422" not in str(paths[BASE + path])


# ---------- S-14: 진짜 원본 ----------


def count_csv(name: str, keep) -> list[dict[str, str]]:
    with open(SAMPLE / name, encoding="utf-8-sig", newline="") as source:
        return [line for line in csv.DictReader(source) if keep(line)]


@pytest.mark.skipif(not SAMPLE.is_dir(), reason="원본 폴더가 없음")
def test_S14_원본을_직접_센_건수와_같다(admin, raw_clean):
    assert cli.main(["load-raw", str(SAMPLE)]) == 0
    cases = [
        ("2026-11-01 00:00:00", "2026-11-15 00:00:00", "B042", "50", "90"),
        ("2026-09-01 00:00:00", "2026-12-01 00:00:00", "B001", "80", "100"),
        ("2026-10-10 00:00:00", "2026-10-11 00:00:00", "B115", "0", "30.5"),
    ]
    for date_from, date_to, bin_id, low, high in cases:
        expected = count_csv(
            "measurements.csv",
            lambda line: date_from <= line["measured_at"] < date_to  # 같은 모양의 글자라 글자 비교가 시각 비교와 같다
            and line["bin_id"] == bin_id
            and Decimal(low) <= Decimal(line["fill_pct"]) <= Decimal(high),
        )
        params = {"date_from": date_from, "date_to": date_to, "bin_id": bin_id, "fill_min": low, "fill_max": high}
        first = get(admin, "/measurements", **params).json()
        assert first["total"] == len(expected) > 0, (params, first["total"], len(expected))
        got = []
        for page in range(1, (first["total"] + 19) // 20 + 1):
            got += get(admin, "/measurements", **params, page=page).json()["items"]
        # 측정 시각의 최근 것부터, 같으면 파일의 줄 순서(Q-199). sorted는 같은 값의 순서를 지킨다
        newest_first = sorted(expected, key=lambda line: line["measured_at"], reverse=True)
        assert [(row["measurement_id"], row["fill_pct"]) for row in got] == [
            (line["measurement_id"], format(Decimal(line["fill_pct"]).normalize(), "f")) for line in newest_first
        ]
    # 날짜와 적재율만 건 조건, 수거 날짜도 원본과 같다
    day = ("2026-11-28 00:00:00", "2026-11-29 00:00:00")
    expected = count_csv("measurements.csv", lambda line: day[0] <= line["measured_at"] < day[1] and Decimal(line["fill_pct"]) >= 80)
    assert get(admin, "/measurements", date_from=day[0], date_to=day[1], fill_min="80").json()["total"] == len(expected)
    expected = count_csv("collections.csv", lambda line: day[0] <= line["collected_at"] < day[1])
    assert get(admin, "/collections", date_from=day[0], date_to=day[1]).json()["total"] == len(expected)
    assert get(admin, "/bins", bin_type="투명페트병").json()["total"] == len(count_csv("master.csv", lambda line: line["bin_type"] == "투명페트병"))


@pytest.mark.skipif(not SAMPLE.is_dir(), reason="원본 폴더가 없음")
def test_NFR11_원본_찾기는_3초_이하(admin, raw_clean):
    assert cli.main(["load-raw", str(SAMPLE)]) == 0
    slowest = 0.0
    for params in (
        {},
        {"page": "2500"},  # 마지막 쪽
        {"fill_min": "0", "fill_max": "100"},
        {"date_from": "2026-09-01 00:00:00", "date_to": "2026-12-01 00:00:00", "fill_min": "50", "page": "1000"},
        {"bin_id": "B042", "date_from": "2026-11-01 00:00:00", "date_to": "2026-11-15 00:00:00"},
        {"measurement_id": "ME049999"},
    ):
        started = time.perf_counter()
        assert get(admin, "/measurements", **params).status_code == 200
        slowest = max(slowest, time.perf_counter() - started)
    for path, params in (("/collections", {"page": "250"}), ("/bins", {"bin_name": "실습"})):
        started = time.perf_counter()
        assert get(admin, path, **params).status_code == 200
        slowest = max(slowest, time.perf_counter() - started)
    assert slowest <= 3.0, slowest
