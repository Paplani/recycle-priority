"""2단계 조회: 기간 비교, 구역 상세, 목록, 수거함 상세(FR-07~12, S-03의 구역 상세, S-08)"""

from datetime import datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import delete, update

from app.core.db import transaction
from app.models import InspectionRequest, Menu
from tests.test_dashboard import (  # noqa: F401  (me, day28은 시험 준비)
    DAY28, FORBIDDEN, NO_RESULT, START, bin_row, dashboard, day28, hour_row, me, read_csv, round2,
)  # fmt: skip

DAY29 = datetime(2026, 11, 29)
START29 = "2026-11-29 00:00:00"
LINE_KEYS = {
    "rank", "bin_id", "bin_name", "zone_id", "zone_name", "bin_type", "fill_pct", "threshold_pct",
    "over_by", "measured_at", "days_ago", "last_collected_at", "state",
}  # fmt: skip
PATHS = {
    "compare": f"/api/dashboard/compare?period_start={START}&compare_start={START29}",
    "zone": f"/api/zones/all?period_start={START}",
    "bins": f"/api/bins?period_start={START}",
    "bin": f"/api/bins/B001?period_start={START}",
}


def get(who, path: str, status: int = 200, **params) -> dict:
    answer = who.client.get(path, params=params)
    assert answer.status_code == status, answer.text
    return answer.json()


def bins(who, **params) -> dict:
    return get(who, "/api/bins", period_start=START, **params)


def ids(body: dict) -> list[str]:
    return [line["bin_id"] for line in body["items"]]


def invalid(field: str, item: str) -> dict:
    return {"code": "INVALID_FILTER", "message": f"조회 조건을 확인해 주세요: {item}", "field": field}


NOT_FOUND = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다"}


# ---------- 구역 상세 ----------


def test_S03_전체_구역의_구역_상세는_11월28일의_숫자(day28):
    body = get(day28, "/api/zones/all", period_start=START)
    assert body["result_state"] == "OK"
    assert body["period"] == {"start": START, "end": "2026-11-28 12:00:00"}
    assert body["uploaded_at"] == "2026-12-03 10:05:00"
    assert (body["zone_id"], body["zone_name"]) == ("all", None)
    assert (body["measurement_count"], body["over_count"]) == (392, 21)
    assert isinstance(body["over_rate"], str) and round2(body["over_rate"]) == "5.36"
    assert len(body["bins"]) == 120
    assert [line["rank"] for line in body["bins"]] == list(range(1, 121))
    assert [line["bin_id"] for line in body["bins"][:5]] == ["B034", "B054", "B080", "B082", "B049"]
    assert set(body["bins"][0]) == LINE_KEYS


def test_구역_상세는_대시보드와_숫자가_같다(day28):
    for zone in dashboard(day28)["zones"]:
        body = get(day28, f"/api/zones/{zone['zone_id']}", period_start=START)
        part = dashboard(day28, zone_id=zone["zone_id"])
        assert (body["zone_id"], body["zone_name"]) == (zone["zone_id"], zone["zone_name"])
        assert (body["over_count"], body["measurement_count"], body["over_rate"]) == (
            part["kpi"]["over_count"], part["measurement_count"], part["over_rate"],
        )  # fmt: skip
        assert len(body["bins"]) == part["states"]["total"] == 8
        assert all(line["zone_id"] == zone["zone_id"] for line in body["bins"])
        ranks = [line["rank"] for line in body["bins"]]
        assert ranks == sorted(ranks)  # 번호는 전체에서의 순서(Q-144)


def test_구역_상세의_빈_구역(me, save_result):
    save_result(
        DAY28,
        [bin_row("B1", "Z1", "90"), bin_row("B2", "Z2", None)],
        [hour_row("B1", "Z1", count=4, over=1), hour_row("B9", "Z9", count=5, over=2)],
    )
    only_latest = get(me, "/api/zones/Z2", period_start=START)  # 시간대 줄이 없음
    assert (only_latest["over_count"], only_latest["measurement_count"], only_latest["over_rate"]) == (0, 0, None)
    unknown = only_latest["bins"][0]
    assert (unknown["state"], unknown["fill_pct"], unknown["over_by"], unknown["measured_at"], unknown["days_ago"]) == (
        "UNKNOWN", None, None, None, None,
    )  # fmt: skip
    only_hourly = get(me, "/api/zones/Z9", period_start=START)  # 최신 상태에 수거함이 없음(Q-106)
    assert (only_hourly["over_count"], only_hourly["measurement_count"], only_hourly["bins"]) == (2, 5, [])
    whole = get(me, "/api/zones/all", period_start=START)
    assert (whole["over_count"], whole["measurement_count"], whole["over_rate"]) == (3, 9, "33.33333333333333333333333333")


@pytest.mark.parametrize("zone_id", ["NOPE", "pz001", "PZ001 ", "ALL", "' OR 1=1 --"])
def test_없는_구역은_404(day28, zone_id):
    answer = day28.client.get(f"/api/zones/{zone_id}", params={"period_start": START})
    assert (answer.status_code, answer.json()) == (404, NOT_FOUND)


# ---------- 목록 ----------


def test_목록의_처음은_수거_순서이고_20줄씩(day28):
    first = bins(day28)
    assert (first["result_state"], first["uploaded_at"]) == ("OK", "2026-12-03 10:05:00")
    assert (first["total"], first["page"], first["size"], len(first["items"])) == (120, 1, 20, 20)
    assert ids(first)[:5] == ["B034", "B054", "B080", "B082", "B049"]
    assert [line["rank"] for line in first["items"]] == list(range(1, 21))
    assert set(first["items"][0]) == LINE_KEYS | {"queued"}
    assert {line["queued"] for line in first["items"]} == {None}  # 사용자는 대기 목록을 볼 수 없다
    last = bins(day28, page=6)
    assert [line["rank"] for line in last["items"]] == list(range(101, 121))
    beyond = bins(day28, page=7)
    assert (beyond["items"], beyond["total"], beyond["page"]) == ([], 120, 7)
    # 대시보드의 수거 권장 앞 5개와 같은 줄이다.
    assert [{k: line[k] for k in LINE_KEYS} for line in first["items"][:5]] == dashboard(day28)["recommended"]


def test_수거_권장과_미확인(day28):
    over = bins(day28, state="OVER")
    assert over["total"] == 10
    assert ids(over)[:5] == ["B034", "B054", "B080", "B082", "B049"]
    unknown = bins(day28, state="UNKNOWN")
    assert unknown["total"] == 12
    assert all(line[key] is None for line in unknown["items"] for key in ("fill_pct", "over_by", "measured_at", "days_ago"))
    assert bins(day28, state="NORMAL")["total"] == 98


def test_검색은_ID와_이름의_일부(me, save_result):
    save_result(
        DAY28,
        [
            bin_row("B001", bin_name="금촌 실습 1호"),
            bin_row("B010", bin_name="문산 실습 2호"),
            bin_row("C100", bin_name="금촌 B01 옆"),
            bin_row("D5", bin_name="파주 실습 3호"),
        ],
        [],
    )
    assert sorted(ids(bins(me, q="B01"))) == ["B010", "C100"]
    assert sorted(ids(bins(me, q="금촌"))) == ["B001", "C100"]
    assert ids(bins(me, q="  문산 ")) == ["B010"]  # 앞뒤 빈칸은 뺀다
    assert bins(me, q="")["total"] == bins(me, q="   ")["total"] == 4
    # 대소문자를 구분하지 않는다(설계 4.3절, Q-153).
    assert ids(bins(me, q="b001")) == ids(bins(me, q="B001")) == ["B001"]
    assert sorted(ids(bins(me, q="b01"))) == ["B010", "C100"]  # 이름 속 영문도 같다
    assert ids(bins(me, q="d5")) == ["D5"]
    assert ids(bins(me, q="실습 1")) == ["B001"]  # 한글 이름 일부는 그대로 찾는다
    assert bins(me, q="%")["total"] == bins(me, q="_")["total"] == 0
    none = bins(me, q="없는 것")
    assert (none["result_state"], none["items"], none["total"]) == ("OK", [], 0)


def test_검색은_대소문자를_구분하지_않는다(day28):
    assert ids(bins(day28, q="b034")) == ["B034"]
    assert ids(bins(day28, q="B034")) == ["B034"]
    assert ids(bins(day28, q=" b034 ")) == ["B034"]


def test_구역_유형_상태로_거른다(me, save_result):
    save_result(
        DAY28,
        [
            bin_row("A1", "Z1", "90"), bin_row("A2", "Z1", "50", bin_type="투명페트병"),
            bin_row("B1", "Z2", "95", bin_type="투명페트병"), bin_row("B2", "Z2", None),
        ],
        [hour_row("A1", "Z1", count=2, over=1), hour_row("B9", "Z9", count=1)],
    )  # fmt: skip
    assert ids(bins(me, zone_id="Z1")) == ["A1", "A2"]
    assert ids(bins(me, bin_type="투명페트병")) == ["B1", "A2"]
    assert ids(bins(me, zone_id="Z2", bin_type="투명페트병", state="OVER")) == ["B1"]
    assert ids(bins(me, zone_id="Z2", state="NORMAL")) == []
    assert bins(me, zone_id="Z9")["total"] == 0  # 시간대에만 있는 구역도 고를 수 있다


def test_정렬과_빈_값은_맨_뒤(me, save_result):
    end = DAY28 + timedelta(hours=12)
    save_result(
        DAY28,
        [
            bin_row("B3", "Z2", "90", "80", bin_name="다", measured_at=end - timedelta(hours=2),
                    last_collected_at=end - timedelta(days=1)),
            bin_row("B1", "Z1", "70", "80", bin_name="가", measured_at=end - timedelta(hours=1)),
            bin_row("B2", "Z1", None, "80", bin_name="나", last_collected_at=end - timedelta(days=3)),
            bin_row("B4", "Z2", "85", "80", bin_name="라", zone_name="A 구역", measured_at=end - timedelta(hours=5),
                    last_collected_at=end - timedelta(days=2)),
        ],
        [hour_row("B3", "Z2", count=2, over=2)],
    )  # fmt: skip
    assert ids(bins(me)) == ["B3", "B4", "B1", "B2"]
    assert ids(bins(me, sort="priority", order="desc")) == ["B2", "B1", "B4", "B3"]
    cases = {
        ("bin_id", "asc"): ["B1", "B2", "B3", "B4"],
        ("bin_id", "desc"): ["B4", "B3", "B2", "B1"],
        ("bin_name", "asc"): ["B1", "B2", "B3", "B4"],
        ("bin_name", "desc"): ["B4", "B3", "B2", "B1"],
        # 구역은 이름 → ID. 같은 Z2라도 이름이 다르면 이름으로 나뉜다
        ("zone", "asc"): ["B4", "B1", "B2", "B3"],
        ("fill_pct", "asc"): ["B1", "B4", "B3", "B2"],
        ("fill_pct", "desc"): ["B3", "B4", "B1", "B2"],
        ("over_by", "asc"): ["B1", "B4", "B3", "B2"],
        ("over_by", "desc"): ["B3", "B4", "B1", "B2"],
        ("measured_at", "asc"): ["B4", "B3", "B1", "B2"],
        ("measured_at", "desc"): ["B1", "B3", "B4", "B2"],
        ("last_collected_at", "asc"): ["B2", "B4", "B3", "B1"],
        ("last_collected_at", "desc"): ["B3", "B4", "B2", "B1"],
    }
    for (sort, order), expected in cases.items():
        assert ids(bins(me, sort=sort, order=order)) == expected, (sort, order)
    assert ids(bins(me, sort="fill_pct")) == ids(bins(me, sort="fill_pct", order="asc"))


def test_같은_값은_수거_순서대로(me, save_result):
    save_result(
        DAY28,
        [bin_row("B1", "Z1", "90"), bin_row("B2", "Z2", "90"), bin_row("B3", "Z1", "90")],
        [hour_row("B2", "Z2", count=3, over=3)],
    )
    assert ids(bins(me)) == ["B2", "B1", "B3"]
    for order in ("asc", "desc"):
        assert ids(bins(me, sort="fill_pct", order=order)) == ["B2", "B1", "B3"]


def test_쪽을_넘겨도_거른_것을_센다(me, save_result):
    save_result(DAY28, [bin_row(f"B{n:03d}", "Z1", "90" if n % 2 else "10") for n in range(1, 46)], [])
    over = [bins(me, state="OVER", page=page) for page in (1, 2)]
    assert [(body["total"], len(body["items"])) for body in over] == [(23, 20), (23, 3)]
    assert len(set(ids(over[0]) + ids(over[1]))) == 23


@pytest.mark.parametrize(
    ("params", "field", "item"),
    [
        ({"zone_id": "NOPE"}, "zone_id", "구역"),
        ({"zone_id": ""}, "zone_id", "구역"),
        ({"zone_id": "all"}, "zone_id", "구역"),
        ({"bin_type": "캔"}, "bin_type", "유형"),
        ({"state": "over"}, "state", "상태"),
        ({"state": ""}, "state", "상태"),
        ({"sort": "rank"}, "sort", "정렬"),
        ({"sort": "zone_id"}, "sort", "정렬"),
        ({"order": "DESC"}, "order", "정렬 방향"),
        ({"page": "0"}, "page", "쪽 번호"),
    ],
)
def test_잘못된_조건은_400(day28, params, field, item):
    answer = day28.client.get("/api/bins", params={"period_start": START, **params})
    assert (answer.status_code, answer.json()) == (400, invalid(field, item))


def test_조건이_여럿_틀리면_모두_알린다(day28):
    body = get(day28, "/api/bins", 400, period_start=START, zone_id="NOPE", bin_type="캔")
    assert body == {
        "code": "VALIDATION_ERROR",
        "message": "조회 조건을 확인해 주세요: 구역",
        "field": "zone_id",
        "errors": [
            {"field": "zone_id", "message": "조회 조건을 확인해 주세요: 구역"},
            {"field": "bin_type", "message": "조회 조건을 확인해 주세요: 유형"},
        ],
    }
    body = get(day28, "/api/bins", 400, period_start=START, state="x", sort="y")
    assert [line["field"] for line in body["errors"]] == ["state", "sort"]


def test_모르는_조건은_무시한다_목록(day28):
    assert bins(day28, foo="bar", auto="x", rank="1") == bins(day28)


# ---------- 수거함 상세 ----------


def test_수거함_상세(day28):
    body = get(day28, "/api/bins/B034", period_start=START)
    assert set(body) == {"result_state", "period", "uploaded_at", "points", "is_latest_period", "my_request", *LINE_KEYS}
    line = bins(day28)["items"][0]
    assert {key: body[key] for key in LINE_KEYS} == {key: line[key] for key in LINE_KEYS}
    assert body["is_latest_period"] is True
    assert body["my_request"] is None
    rows = sorted((r for r in read_csv("bin_hourly.csv") if r["bin_id"] == "B034"), key=lambda r: r["hour_start"])
    assert [(p["hour_start"], p["measurement_count"], p["over_count"]) for p in body["points"]] == [
        (str(r["hour_start"]), r["measurement_count"], r["over_count"]) for r in rows
    ]
    assert len(body["points"]) == 12


def test_미확인_수거함의_상세(day28):
    unknown = bins(day28, state="UNKNOWN")["items"][0]
    body = get(day28, f"/api/bins/{unknown['bin_id']}", period_start=START)
    assert body["state"] == "UNKNOWN"
    assert all(body[key] is None for key in ("fill_pct", "over_by", "measured_at", "days_ago"))
    assert body["threshold_pct"] is not None


def test_가장_최근_기간인지(me, save_result):
    save_result(DAY28, [bin_row("B1")], [])
    save_result(DAY29, [bin_row("B1")], [])
    assert get(me, "/api/bins/B1", period_start=START)["is_latest_period"] is False
    assert get(me, "/api/bins/B1", period_start=START29)["is_latest_period"] is True


@pytest.mark.parametrize("bin_id", ["NOPE", "b001", "B001 ", "' OR 1=1 --"])
def test_없는_수거함은_404(day28, bin_id):
    answer = day28.client.get(f"/api/bins/{bin_id}", params={"period_start": START})
    assert (answer.status_code, answer.json()) == (404, NOT_FOUND)


def test_최신_상태에_빠진_수거함의_상세는_404(me, save_result):
    save_result(DAY28, [bin_row("B1")], [hour_row("B2", count=3, over=1)])
    assert get(me, "/api/bins/B2", 404, period_start=START) == NOT_FOUND


@pytest.fixture
def requests_db():
    yield
    with transaction() as db:
        db.execute(delete(InspectionRequest))


def add_request(user_id: int, bin_id: str, status: str, created_at: datetime, **values) -> int:
    with transaction() as db:
        request = InspectionRequest(
            user_id=user_id, bin_id=bin_id, bin_name=f"{bin_id} 이름", zone_id="Z1", zone_name="Z1 이름",
            period_start=DAY28, reason=values.pop("reason", "넘쳐 보임"), req_state="OVER",
            req_threshold_pct=Decimal(80), status=status, created_at=created_at, **values,
        )  # fmt: skip
        db.add(request)
        db.flush()
        return request.id


def test_내_점검_요청은_가장_나중_것(make_user, browser, save_result, requests_db):
    me_id = make_user("kim01")
    other_id = make_user("lee02")
    admin_id = make_user("boss01", "GENERAL")
    save_result(DAY28, [bin_row("B1"), bin_row("B2")], [])
    me = browser("kim01")
    assert get(me, "/api/bins/B1", period_start=START)["my_request"] is None
    add_request(me_id, "B1", "CANCELLED", datetime(2026, 12, 1, 9))
    newest = add_request(
        me_id, "B1", "DONE", datetime(2026, 12, 2, 9), result="NEED_COLLECT", handler_id=admin_id,
        handled_at=datetime(2026, 12, 2, 10), handle_reason="수거함", reason="가득 참",
    )  # fmt: skip
    add_request(other_id, "B1", "RECEIVED", datetime(2026, 12, 3, 9))  # 남의 것
    add_request(me_id, "B2", "RECEIVED", datetime(2026, 12, 3, 9))  # 다른 수거함
    assert get(me, "/api/bins/B1", period_start=START)["my_request"] == {
        "id": newest, "status": "DONE", "result": "NEED_COLLECT", "reason": "가득 참",
        "handle_reason": "수거함", "created_at": "2026-12-02 09:00:00", "handled_at": "2026-12-02 10:00:00",
    }  # fmt: skip
    # 관리자는 요청을 내지 않는다(사용자일 때만).
    add_request(admin_id, "B1", "RECEIVED", datetime(2026, 12, 3, 9))
    assert get(browser("boss01"), "/api/bins/B1", period_start=START)["my_request"] is None


# ---------- 기간 비교 ----------


@pytest.fixture
def two_days(me, save_result):
    """11/28은 진짜 결과, 11/29는 만든 결과(PZ001에 초과 3건/관측 10건, PZ002에 초과 7건/관측 20건)"""
    save_result(DAY28, read_csv("bin_latest.csv"), read_csv("bin_hourly.csv"), uploaded=datetime(2026, 12, 3, 10, 5))
    head29 = {"period_start": DAY29, "period_end": DAY29 + timedelta(hours=12)}
    day29 = [{**row, **head29, "hour_start": row["hour_start"] + timedelta(days=1)} for row in read_csv("bin_hourly.csv")]
    for row in day29:
        row.update(measurement_count=0, over_count=0, avg_fill_pct=None)
    pz001 = next(row for row in day29 if row["zone_id"] == "PZ001")
    pz002 = next(row for row in day29 if row["zone_id"] == "PZ002")
    pz001.update(measurement_count=10, over_count=3, avg_fill_pct=Decimal("70"))
    pz002.update(measurement_count=20, over_count=7, avg_fill_pct=Decimal("90"))
    latest29 = [{**row, **head29} for row in read_csv("bin_latest.csv")]
    save_result(DAY29, latest29, day29, uploaded=datetime(2026, 12, 3, 11))
    return me


def zone_sums(zone_id: str) -> tuple[int, int]:
    rows = [row for row in read_csv("bin_hourly.csv") if row["zone_id"] == zone_id]
    return sum(row["over_count"] for row in rows), sum(row["measurement_count"] for row in rows)


def side(start: str, uploaded: str, over=None, count=None, rate=None) -> dict:
    """기간 비교의 한쪽. 값을 주지 않으면 데이터 없음(has_data false)이다."""
    has_data = count is not None
    return {
        "period": {"start": start, "end": start[:11] + "12:00:00"}, "uploaded_at": uploaded,
        "has_data": has_data, "over_count": over, "measurement_count": count, "over_rate": rate,
    }  # fmt: skip


UP28 = "2026-12-03 10:00:00"  # save_result의 올린 시각 기본값


def test_S08_같은_구역의_두_기간(two_days):
    over28, count28 = zone_sums("PZ001")
    body = get(two_days, "/api/dashboard/compare", period_start=START, compare_start=START29, zone_id="PZ001")
    assert body["result_state"] == "OK"
    assert body["period"] == {"start": START, "end": "2026-11-28 12:00:00"}
    assert body["zone"]["zone_id"] == "PZ001" and body["zone"]["zone_name"]
    assert (body["base"]["over_count"], body["base"]["measurement_count"]) == (over28, count28)
    assert body["base"]["period"] == {"start": START, "end": "2026-11-28 12:00:00"}
    assert body["base"]["has_data"] is True
    assert body["compare"] == side(START29, "2026-12-03 11:00:00", 3, 10, "30")
    assert body["diff"] == {"over_count": over28 - 3}  # 고른 기간 − 비교 기간(Q-12)
    # 거꾸로 고르면 차이의 부호가 바뀐다.
    back = get(two_days, "/api/dashboard/compare", period_start=START29, compare_start=START, zone_id="PZ001")
    assert back["diff"] == {"over_count": 3 - over28}
    # 구역 숫자는 대시보드와 같다.
    part = dashboard(two_days, zone_id="PZ001")
    assert (body["base"]["over_count"], body["base"]["over_rate"]) == (part["kpi"]["over_count"], part["over_rate"])


def test_전체_구역의_두_기간(two_days):
    body = get(two_days, "/api/dashboard/compare", period_start=START, compare_start=START29)
    assert body["zone"] is None
    assert (body["base"]["has_data"], body["compare"]["has_data"]) == (True, True)
    assert (body["base"]["over_count"], body["base"]["measurement_count"]) == (21, 392)
    assert round2(body["base"]["over_rate"]) == "5.36"
    assert (body["compare"]["over_count"], body["compare"]["measurement_count"]) == (10, 30)
    assert body["diff"] == {"over_count": 11}


def test_전체_구역은_시간대_줄이_없어도_데이터가_있다(me, save_result):
    # 전체 구역이면 has_data는 늘 true다(설계.md 4.3절). 줄이 없으면 0건으로 비교한다.
    save_result(DAY28, [bin_row("B1", "Z1")], [hour_row("B1", "Z1", count=2, over=1)])
    save_result(DAY29, [bin_row("B1", "Z1")], [])
    body = get(me, "/api/dashboard/compare", period_start=START, compare_start=START29)
    assert body["base"] == side(START, UP28, 1, 2, "50")
    assert body["compare"] == side(START29, UP28, 0, 0, None)
    assert body["diff"] == {"over_count": 1}


def test_비교_기간의_결과가_없으면_비운다(day28):
    body = get(day28, "/api/dashboard/compare", period_start=START, compare_start=START29)
    assert (body["result_state"], body["compare"], body["diff"]) == ("OK", None, None)
    assert (body["base"]["has_data"], body["base"]["over_count"]) == (True, 21)
    # 구역을 골라도 같다.
    body = get(day28, "/api/dashboard/compare", period_start=START, compare_start=START29, zone_id="PZ001")
    assert (body["compare"], body["diff"], body["base"]["has_data"]) == (None, None, True)


def test_고른_기간의_결과가_없으면_NO_RESULT(day28):
    # 구역은 보지 않는다.
    body = get(day28, "/api/dashboard/compare", period_start=START29, compare_start=START, zone_id="없음")
    assert body == NO_RESULT


def test_고른_구역이_비교_기간에_없으면_비교_쪽만_데이터_없음(me, save_result):
    # 비교 기간에 결과는 있으므로 compare는 객체이고, 기간과 올린 시각은 그대로 준다(Q-152, Q-186).
    save_result(DAY28, [bin_row("B1", "Z1")], [hour_row("B1", "Z1", count=2, over=1)])
    save_result(DAY29, [bin_row("B2", "Z2")], [], uploaded=datetime(2026, 12, 4, 9, 30))
    body = get(me, "/api/dashboard/compare", period_start=START, compare_start=START29, zone_id="Z1")
    assert body["base"] == side(START, UP28, 1, 2, "50")
    assert body["compare"] == side(START29, "2026-12-04 09:30:00")
    assert body["diff"] is None


def test_Q152_비교_기간의_최신_상태에만_있는_구역은_없는_것(me, save_result):
    # 비교 기간에 Z1 수거함이 최신 상태에는 있지만 시간대 줄은 다른 구역뿐이다.
    save_result(DAY28, [bin_row("B1", "Z1")], [hour_row("B1", "Z1", count=2, over=1)])
    save_result(DAY29, [bin_row("B1", "Z1"), bin_row("B2", "Z2")], [hour_row("B2", "Z2", count=3, over=2)])
    body = get(me, "/api/dashboard/compare", period_start=START, compare_start=START29, zone_id="Z1")
    assert (body["base"]["over_count"], body["diff"]) == (1, None)
    assert body["compare"] == side(START29, UP28)
    assert body["zone"]["zone_id"] == "Z1"
    # 거꾸로: 11/29의 Z2는 줄이 있고 11/28에는 Z2가 아예 없다(구역 고르기는 11/29 기준이라 고를 수 있음).
    body = get(me, "/api/dashboard/compare", period_start=START29, compare_start=START, zone_id="Z2")
    assert body["base"] == side(START29, UP28, 2, 3, body["base"]["over_rate"])
    assert body["base"]["has_data"] is True
    assert (body["compare"], body["diff"]) == (side(START, UP28), None)
    body = get(me, "/api/dashboard/compare", period_start=START, compare_start=START29)
    assert (body["compare"]["over_count"], body["diff"]) == (2, {"over_count": -1})


def test_Q185_고른_기간의_최신_상태에만_있는_구역은_고른_쪽만_데이터_없음(me, save_result):
    # 고른 기간에 Z1은 최신 상태에만 있다. 고를 수는 있고(Q-148), 0건이 아니라 데이터 없음이다(Q-185).
    save_result(DAY28, [bin_row("B1", "Z1")], [], uploaded=datetime(2026, 12, 3, 8, 15))
    save_result(DAY29, [bin_row("B1", "Z1")], [hour_row("B1", "Z1", count=4, over=3)])
    body = get(me, "/api/dashboard/compare", period_start=START, compare_start=START29, zone_id="Z1")
    assert body["result_state"] == "OK"
    assert body["zone"]["zone_id"] == "Z1"
    assert body["base"] == side(START, "2026-12-03 08:15:00")  # 기간과 올린 시각은 그대로(Q-186)
    assert body["compare"] == side(START29, UP28, 3, 4, "75")
    assert body["diff"] is None


def test_두_기간_모두_고른_구역_줄이_없으면_둘_다_데이터_없음(me, save_result):
    save_result(DAY28, [bin_row("B1", "Z1"), bin_row("B2", "Z2")], [hour_row("B2", "Z2", count=1, over=1)])
    save_result(DAY29, [bin_row("B1", "Z1"), bin_row("B2", "Z2")], [hour_row("B2", "Z2", count=5, over=0)])
    body = get(me, "/api/dashboard/compare", period_start=START, compare_start=START29, zone_id="Z1")
    assert (body["base"], body["compare"], body["diff"]) == (side(START, UP28), side(START29, UP28), None)


def test_시간대_줄이_0건인_구역은_데이터가_있고_0건으로_비교(me, save_result):
    # 시간대 파일은 0건인 줄도 넣는다(Q-05, Q-77). 줄이 있으면 0건이어도 데이터가 있는 것이다.
    save_result(DAY28, [bin_row("B1", "Z1")], [hour_row("B1", "Z1", count=4, over=2)])
    save_result(DAY29, [bin_row("B1", "Z1")], [hour_row("B1", "Z1", count=0, over=0)])
    body = get(me, "/api/dashboard/compare", period_start=START, compare_start=START29, zone_id="Z1")
    assert body["base"] == side(START, UP28, 2, 4, "50")
    assert body["compare"] == side(START29, UP28, 0, 0, None)  # 비율은 계산 불가
    assert body["diff"] == {"over_count": 2}
    back = get(me, "/api/dashboard/compare", period_start=START29, compare_start=START, zone_id="Z1")
    assert (back["base"]["has_data"], back["base"]["over_count"], back["diff"]) == (True, 0, {"over_count": -2})


def test_같은_기간은_400(day28):
    for zone in ({}, {"zone_id": "PZ001"}, {"zone_id": "없음"}):
        body = get(day28, "/api/dashboard/compare", 400, period_start=START, compare_start=START, **zone)
        assert body == {"code": "SAME_PERIOD", "message": "서로 다른 기간을 골라 주세요", "field": "compare_start"}
    # 결과가 없는 기간이어도 같은 기간이면 막는다.
    body = get(day28, "/api/dashboard/compare", 400, period_start=START29, compare_start=START29)
    assert body["code"] == "SAME_PERIOD"


@pytest.mark.parametrize("zone_id", ["NOPE", "", "all", "pz001"])
def test_비교에서_없는_구역은_400(two_days, zone_id):
    answer = two_days.client.get(
        "/api/dashboard/compare", params={"period_start": START, "compare_start": START29, "zone_id": zone_id}
    )
    assert (answer.status_code, answer.json()) == (400, invalid("zone_id", "구역"))


def test_비교의_입력_오류(me):
    answer = me.client.get("/api/dashboard/compare", params={"period_start": START, "compare_start": "2026-11-29"})
    assert answer.json() == {
        "code": "INVALID_DATETIME", "message": "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.", "field": "compare_start",
    }  # fmt: skip
    missing = me.get(f"/api/dashboard/compare?period_start={START}").json()
    assert (missing["code"], missing["field"]) == ("VALIDATION_ERROR", "compare_start")


# ---------- 결과 없음, 입력 오류 ----------


@pytest.mark.parametrize("start", ["2026-11-27 00:00:00", "2026-11-28 00:30:00"])
def test_결과가_없으면_NO_RESULT(day28, start):
    for path in ("/api/zones/all", "/api/zones/없음", "/api/bins", "/api/bins/없음"):
        answer = day28.client.get(path, params={"period_start": start, "zone_id": "없음", "bin_type": "없음"})
        assert (answer.status_code, answer.json()) == (200, NO_RESULT), path


@pytest.mark.parametrize("path", ["/api/zones/all", "/api/bins", "/api/bins/B001", "/api/dashboard/compare"])
def test_시작_시각이_틀리면_400(me, path):
    answer = me.client.get(path, params={"period_start": "2026-11-28", "compare_start": START29})
    assert answer.json() == {
        "code": "INVALID_DATETIME", "message": "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.", "field": "period_start",
    }  # fmt: skip
    missing = me.client.get(path, params={"compare_start": START29}).json()
    assert (missing["code"], missing["field"]) == ("VALIDATION_ERROR", "period_start")


# ---------- 권한 ----------


def statuses(who) -> dict[str, int]:
    return {name: who.get(path).status_code for name, path in PATHS.items()}


def test_로그인_안_하면_401(browser):
    for path in [*PATHS.values(), "/api/bins?period_start=x", "/api/zones/all"]:
        answer = browser().get(path)
        assert (answer.status_code, answer.json()["code"]) == (401, "UNAUTHENTICATED")


@pytest.mark.parametrize("role", ["SUPER", "MIDDLE", "GENERAL", "USER"])
def test_모든_역할이_처음부터_본다(make_user, browser, role, save_result):
    make_user("anyone", role)
    save_result(DAY28, [bin_row("B001")], [])
    assert set(statuses(browser("anyone")).values()) == {200}


@pytest.mark.parametrize("action", ["READ", "ACCESS"])
def test_권한을_거두면_403(day28, set_permission, action):
    set_permission("USER", "BINS", action, False)
    assert statuses(day28) == {"compare": 200, "zone": 403, "bins": 403, "bin": 403}
    for path in (PATHS["zone"], PATHS["bins"], PATHS["bin"]):
        assert day28.get(path).json() == FORBIDDEN
    set_permission("USER", "DASHBOARD", action, False)
    assert set(statuses(day28).values()) == {403}
    assert day28.get(PATHS["compare"]).json() == FORBIDDEN
    set_permission("USER", "BINS", action, True)
    assert statuses(day28) == {"compare": 403, "zone": 200, "bins": 200, "bin": 200}


def test_메뉴를_끄면_403(day28):
    with transaction() as db:
        db.execute(update(Menu).where(Menu.code == "BINS").values(is_active=False))
    assert statuses(day28) == {"compare": 200, "zone": 403, "bins": 403, "bin": 403}


def test_권한을_입력보다_먼저_본다(me, set_permission):
    set_permission("USER", "BINS", "READ", False)
    set_permission("USER", "DASHBOARD", "READ", False)
    for path in ("/api/bins?sort=x&page=0", "/api/zones/all", "/api/bins/B1", "/api/dashboard/compare"):
        assert me.get(path).json() == FORBIDDEN


# ---------- 설명서 ----------


def test_받은_상태가_설명서에_있다(app):
    paths = app.openapi()["paths"]
    expected = {
        "/api/dashboard/compare": {"200", "400", "401", "403", "500"},
        "/api/zones/{zone_id}": {"200", "400", "401", "403", "404", "500"},
        "/api/bins": {"200", "400", "401", "403", "500"},
        "/api/bins/{bin_id}": {"200", "400", "401", "403", "404", "500"},
    }
    for path, codes in expected.items():
        assert set(paths[path]["get"]["responses"]) == codes
        assert "422" not in paths[path]["get"]["responses"]
