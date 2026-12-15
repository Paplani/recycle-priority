"""대시보드: 숫자, 순서, 권한, 오류(요구사항 1.3절, S-03, S-09, S-15, 더-05)"""

import csv
from datetime import datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import event, select, update
from sqlalchemy.exc import OperationalError

from app.core.config import BACKEND_DIR
from app.core.db import transaction
from app.models import ActivePeriod, LoginSession, Menu
from app.services import metrics, periods
from tests.conftest import lock_wait_session

CSV_DIR = BACKEND_DIR.parent / "docs" / "syncbox" / "2026-11-28"
DAY28 = datetime(2026, 11, 28)
START = "2026-11-28 00:00:00"
FORBIDDEN = {"code": "FORBIDDEN", "message": "권한이 없습니다"}
NO_RESULT = {"result_state": "NO_RESULT"}
PATHS = {
    "periods": "/api/periods",
    "zones": f"/api/zones?period_start={START}",
    "dashboard": f"/api/dashboard?period_start={START}",
    "trend": f"/api/dashboard/trend?period_start={START}&bin_id=B001",
}


def read_csv(name: str) -> list[dict]:
    with open(CSV_DIR / name, encoding="utf-8", newline="") as file:
        rows = [{key: value or None for key, value in row.items()} for row in csv.DictReader(file)]
    for row in rows:
        for key, value in row.items():
            if value is None:
                continue
            if key in ("fill_pct", "threshold_pct", "avg_fill_pct"):
                row[key] = Decimal(value)
            elif key == "is_over_threshold":
                row[key] = value == "1"
            elif key in ("measurement_count", "over_count"):
                row[key] = int(value)
            elif key.endswith("_at") or key in ("hour_start", "period_start", "period_end"):
                row[key] = datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
    return rows


def bin_row(bin_id: str, zone: str = "Z1", fill: str | None = "50", limit: str = "80", **values) -> dict:
    over = None if fill is None else Decimal(fill) > Decimal(limit)
    return {
        "zone_id": zone, "zone_name": f"{zone} 이름", "bin_id": bin_id, "bin_name": f"{bin_id} 이름",
        "bin_type": "종이팩", "measured_at": None if fill is None else DAY28 + timedelta(hours=1),
        "last_collected_at": None, "fill_pct": None if fill is None else Decimal(fill),
        "threshold_pct": Decimal(limit), "is_over_threshold": over, **values,
    }  # fmt: skip


def hour_row(bin_id: str, zone: str = "Z1", hour: int = 0, count: int = 0, over: int = 0, avg=None) -> dict:
    return {
        "zone_id": zone, "zone_name": f"{zone} 이름", "bin_id": bin_id, "bin_name": f"{bin_id} 이름",
        "hour_start": DAY28 + timedelta(hours=hour), "measurement_count": count, "over_count": over,
        "avg_fill_pct": None if avg is None else Decimal(avg),
    }  # fmt: skip


@pytest.fixture
def me(make_user, browser):
    make_user()
    return browser("kim01")


@pytest.fixture
def day28(me, save_result):
    """SYNCBOX에서 받은 11/28의 진짜 결과를 넣은 뒤의 로그인한 사람"""
    latest, hourly = read_csv("bin_latest.csv"), read_csv("bin_hourly.csv")
    assert (len(latest), len(hourly)) == (120, 1440)
    save_result(DAY28, latest, hourly, uploaded=datetime(2026, 12, 3, 10, 5, 0))
    return me


def dashboard(who, **params) -> dict:
    response = who.client.get("/api/dashboard", params={"period_start": START, **params})
    assert response.status_code == 200, response.text
    return response.json()


def trend(who, bin_id: str) -> dict:
    response = who.client.get("/api/dashboard/trend", params={"period_start": START, "bin_id": bin_id})
    assert response.status_code == 200, response.text
    return response.json()


def round2(value: str) -> str:
    """화면처럼 둘째 자리에서 5부터 올린다."""
    return str(Decimal(value).quantize(Decimal("0.01"), "ROUND_HALF_UP"))


# ---------- 11/28의 진짜 결과 ----------


def test_S03_11월28일의_숫자(day28):
    body = dashboard(day28)
    assert body["result_state"] == "OK"
    assert body["period"] == {"start": START, "end": "2026-11-28 12:00:00"}
    assert body["uploaded_at"] == "2026-12-03 10:05:00"
    assert body["kpi"] == {"over_bins": 10, "over_count": 21}
    assert body["states"] == {"over": 10, "normal": 98, "unknown": 12, "total": 120}
    assert body["measurement_count"] == 392
    assert isinstance(body["over_rate"], str) and round2(body["over_rate"]) == "5.36"
    assert [line["bin_id"] for line in body["recommended"]] == ["B034", "B054", "B080", "B082", "B049"]
    assert [line["rank"] for line in body["recommended"]] == [1, 2, 3, 4, 5]
    assert body["default_bin_id"] == "B034"
    assert len(body["bins"]) == 120


def test_11월28일의_응답_모양(day28):
    body = dashboard(day28)
    assert set(body) == {
        "result_state", "period", "uploaded_at", "kpi", "measurement_count", "over_rate", "states",
        "zones", "recommended", "bins", "default_bin_id", "prev_day", "repeat_state",
    }  # fmt: skip
    assert body["bins"][0] == {"bin_id": "B034", "bin_name": next(
        row["bin_name"] for row in read_csv("bin_latest.csv") if row["bin_id"] == "B034"
    )}  # fmt: skip
    row = next(row for row in read_csv("bin_latest.csv") if row["bin_id"] == "B034")
    line = body["recommended"][0]
    assert line == {
        "rank": 1, "bin_id": "B034", "bin_name": row["bin_name"], "zone_id": row["zone_id"],
        "zone_name": row["zone_name"], "bin_type": row["bin_type"], "fill_pct": str(row["fill_pct"]),
        "threshold_pct": str(row["threshold_pct"]),
        "over_by": str(row["fill_pct"] - row["threshold_pct"]),
        "measured_at": str(row["measured_at"]), "days_ago": (datetime(2026, 11, 28, 12) - row["measured_at"]).days,
        "last_collected_at": str(row["last_collected_at"]), "state": "OVER",
    }  # fmt: skip


def test_11월28일의_구역(day28):
    body = dashboard(day28)
    sums: dict[str, list[int]] = {}
    for row in read_csv("bin_hourly.csv"):
        total = sums.setdefault(row["zone_id"], [0, 0])
        total[0] += row["over_count"]
        total[1] += row["measurement_count"]
    assert len(body["zones"]) == 15
    assert {z["zone_id"]: [z["over_count"], z["measurement_count"]] for z in body["zones"]} == sums
    order = [(-z["over_count"], -Decimal(z["over_rate"]), z["zone_id"]) for z in body["zones"]]
    assert order == sorted(order)
    zones = day28.get(PATHS["zones"]).json()
    assert (zones["result_state"], zones["uploaded_at"]) == ("OK", "2026-12-03 10:05:00")
    assert [z["zone_id"] for z in zones["zones"]] == sorted(sums)
    assert set(zones["zones"][0]) == {"zone_id", "zone_name"}


def test_구역을_더하면_전체와_같다(day28):
    whole = dashboard(day28)
    parts = [dashboard(day28, zone_id=zone["zone_id"]) for zone in whole["zones"]]
    for key in ("over_bins", "over_count"):
        assert sum(part["kpi"][key] for part in parts) == whole["kpi"][key]
    for key in ("over", "normal", "unknown", "total"):
        assert sum(part["states"][key] for part in parts) == whole["states"][key]
    assert sum(part["measurement_count"] for part in parts) == whole["measurement_count"]


def test_11월28일의_시간대_추이(day28):
    for bin_id in ("B034", "B080", "B001"):
        rows = [row for row in read_csv("bin_hourly.csv") if row["bin_id"] == bin_id]
        body = trend(day28, bin_id)
        assert set(body) == {"result_state", "period", "uploaded_at", "bin", "threshold_pct", "points"}
        assert body["bin"] == {"bin_id": bin_id, "bin_name": rows[0]["bin_name"]}
        assert [
            (p["hour_start"], p["measurement_count"], p["over_count"], p["avg_fill_pct"] and Decimal(p["avg_fill_pct"]))
            for p in body["points"]
        ] == [
            (str(row["hour_start"]), row["measurement_count"], row["over_count"], row["avg_fill_pct"])
            for row in sorted(rows, key=lambda row: row["hour_start"])
        ]
        assert len(body["points"]) == 12


def test_결과_파일의_초과_표시는_기준보다_클_때만이다():
    rows = [row for row in read_csv("bin_latest.csv") if row["fill_pct"] is not None]
    assert len(rows) == 108
    assert all(row["is_over_threshold"] == (row["fill_pct"] > row["threshold_pct"]) for row in rows)


# ---------- 계산 규칙 ----------


def test_기준과_똑같으면_초과가_아니다(me, save_result):
    save_result(
        DAY28,
        [bin_row("B1", fill="80", limit="80"), bin_row("B2", fill="80.00000001", limit="80")],
        [hour_row("B1", count=1, over=0, avg="80"), hour_row("B2", count=1, over=1, avg="80.00000001")],
    )
    body = dashboard(me)
    assert body["kpi"] == {"over_bins": 1, "over_count": 1}
    assert body["states"] == {"over": 1, "normal": 1, "unknown": 0, "total": 2}
    assert [(line["bin_id"], line["over_by"]) for line in body["recommended"]] == [("B2", "0.00000001")]
    assert body["over_rate"] == "50"


def ranked(start: datetime = DAY28) -> list[metrics.BinLine]:
    with transaction() as db:
        period = periods.find(db, start)
        return metrics.ranked_bins(db, period, metrics.zone_counts(db, period))


def test_수거_순서(me, save_result):
    save_result(
        DAY28,
        [
            # 구역 Z2와 Z3은 초과 건수가 같아 섞인다. Z1은 초과 건수가 적어 뒤다.
            bin_row("A1", "Z1", "100", "75"),  # 넘은 폭이 가장 커도 구역이 먼저
            bin_row("C9", "Z2", "90", "80"),
            bin_row("C2", "Z3", "95", "80"),
            bin_row("C3", "Z2", "85", "75"),  # C9와 넘은 폭이 같고 덜 참
            bin_row("C5", "Z3", "90", "80"),  # C9와 모두 같고 ID가 앞
            bin_row("N1", "Z1", "74", "75"),
            bin_row("N2", "Z2", "10", "80"),
            bin_row("N3", "Z2", "80", "80"),
            bin_row("U1", "Z1", None),
            bin_row("U3", "Z3", None),
            bin_row("U2", "Z2", None, limit="75"),
        ],
        [hour_row("A1", "Z1", count=9, over=1), hour_row("C9", "Z2", count=9, over=5),
         hour_row("C2", "Z3", count=5, over=5)],
    )  # fmt: skip
    lines = ranked()
    assert [line.bin_id for line in lines] == [
        "C2", "C5", "C9", "C3", "A1", "N3", "N2", "N1", "U2", "U3", "U1",
    ]  # fmt: skip
    assert [line.rank for line in lines] == list(range(1, 12))
    unknown = lines[-1]
    assert (unknown.state, unknown.fill_pct, unknown.over_by, unknown.measured_at, unknown.days_ago) == (
        "UNKNOWN", None, None, None, None,
    )  # fmt: skip
    body = dashboard(me)
    assert [line["bin_id"] for line in body["recommended"]] == ["C2", "C5", "C9", "C3", "A1"]
    # 구역 차트: 5건끼리는 비율이 높은 Z3이 먼저
    assert [zone["zone_id"] for zone in body["zones"]] == ["Z3", "Z2", "Z1"]


def test_구역_차트의_순서(me, save_result):
    save_result(
        DAY28,
        [bin_row("B1", "Z1")],
        [
            hour_row("B1", "Z1", count=0),  # 계산 불가
            hour_row("B2", "Z2", count=4),  # 0건, 0%
            hour_row("B3", "Z3", count=30, over=10),
            hour_row("B4", "Z4", count=20, over=10),
            hour_row("B5", "Z5", count=10, over=5),
            hour_row("B6", "Z6", count=20, over=10),
            hour_row("B7", "Z0", count=0),
        ],
    )
    zones = dashboard(me)["zones"]
    assert [zone["zone_id"] for zone in zones] == ["Z4", "Z6", "Z3", "Z5", "Z2", "Z0", "Z1"]
    assert [zone["over_rate"] for zone in zones][3:] == ["50", "0", None, None]


def test_구역은_ID로_나눈다(me, save_result):
    same = {"zone_name": "같은 이름"}
    save_result(
        DAY28,
        [{**bin_row("B1", "Z1"), **same}, {**bin_row("B2", "Z2"), **same}],
        [{**hour_row("B1", "Z1", count=2, over=1), **same}, {**hour_row("B2", "Z2", count=3, over=1), **same}],
    )
    assert [(z["zone_id"], z["measurement_count"]) for z in dashboard(me)["zones"]] == [("Z1", 2), ("Z2", 3)]


def test_구역을_골라도_순서는_전체에서_정한다(me, save_result):
    save_result(
        DAY28,
        [bin_row("A1", "Z1", "90"), bin_row("B1", "Z2", "85"), bin_row("B2", "Z2", "99"), bin_row("B3", "Z2", None)],
        [hour_row("A1", "Z1", count=3, over=3), hour_row("B1", "Z2", count=4, over=2)],
    )
    body = dashboard(me, zone_id="Z2")
    assert body["kpi"] == {"over_bins": 2, "over_count": 2}
    assert body["states"] == {"over": 2, "normal": 0, "unknown": 1, "total": 3}
    assert (body["measurement_count"], body["over_rate"]) == (4, "50")
    assert [zone["zone_id"] for zone in body["zones"]] == ["Z2"]
    assert [(line["bin_id"], line["rank"]) for line in body["recommended"]] == [("B2", 2), ("B1", 3)]
    assert [item["bin_id"] for item in body["bins"]] == ["B2", "B1", "B3"]
    assert body["default_bin_id"] == "B1"  # B2는 이 기간에 잰 값이 없다(Q-200)


def test_Q200_처음_수거함은_잰_값이_있는_수거함_중_수거_순서가_가장_앞(me, save_result):
    """설계.md 4.3절 default_bin_id(사용자 입장 QA P-9): 시간대 줄의 measurement_count 합이 1 이상인 첫 수거함"""
    other = datetime(2026, 11, 27, 12)
    save_result(other, [bin_row("B1", "Z1", "99")], [hour_row("B1", "Z1", count=5) | {"hour_start": other}])
    save_result(
        DAY28,
        [bin_row("B1", "Z1", "99"), bin_row("B2", "Z2", "95"), bin_row("B3", "Z1", "90"), bin_row("B4", "Z2", "10")],
        [
            hour_row("B1", "Z1", hour=0, count=0), hour_row("B1", "Z1", hour=1, count=0),  # 줄은 있어도 0건
            hour_row("B3", "Z1", hour=2, count=1, over=1, avg="91"),
            hour_row("B4", "Z2", hour=3, count=2, avg="10"),
        ],
    )  # fmt: skip
    body = dashboard(me)
    assert [item["bin_id"] for item in body["bins"]] == ["B1", "B3", "B2", "B4"]
    assert body["default_bin_id"] == "B3"  # 다른 기간(11/27)에 잰 B1은 세지 않는다
    zone2 = dashboard(me, zone_id="Z2")  # 구역을 고르면 그 구역 안에서
    assert ([item["bin_id"] for item in zone2["bins"]], zone2["default_bin_id"]) == (["B2", "B4"], "B4")


def test_Q200_잰_값이_있는_수거함이_없으면_수거_순서_1위(me, save_result):
    save_result(DAY28, [bin_row("B1", "Z1", "70"), bin_row("B2", "Z1", "99")], [hour_row("B1", "Z1", count=0)])
    body = dashboard(me)
    assert ([item["bin_id"] for item in body["bins"]], body["default_bin_id"]) == (["B2", "B1"], "B2")


def test_지난_날(me, save_result):
    end = DAY28 + timedelta(hours=12)
    save_result(
        DAY28,
        [
            bin_row("B1", fill="99", measured_at=end - timedelta(seconds=1)),
            bin_row("B2", fill="98", measured_at=end - timedelta(hours=23, minutes=59, seconds=59)),
            bin_row("B3", fill="97", measured_at=end - timedelta(days=1)),
            bin_row("B4", fill="96", measured_at=end - timedelta(days=2, seconds=-1)),
            bin_row("B5", fill="95", measured_at=end - timedelta(days=65)),
        ],
        [],
    )
    assert [line["days_ago"] for line in dashboard(me)["recommended"]] == [0, 0, 1, 1, 65]


def test_Q106_최신_상태에_빠진_수거함의_값도_더한다(me, save_result):
    save_result(
        DAY28,
        [bin_row("B1", "Z1", "90")],
        [hour_row("B1", "Z1", count=2, over=1), hour_row("B2", "Z1", count=3, over=2), hour_row("B9", "Z9", count=5)],
    )
    body = dashboard(me)
    assert (body["kpi"], body["measurement_count"]) == ({"over_bins": 1, "over_count": 3}, 10)
    assert body["bins"] == [{"bin_id": "B1", "bin_name": "B1 이름"}]
    only = dashboard(me, zone_id="Z9")
    assert (only["states"]["total"], only["measurement_count"]) == (0, 5)
    assert (only["recommended"], only["bins"], only["default_bin_id"]) == ([], [], None)
    answer = me.client.get("/api/dashboard/trend", params={"period_start": START, "bin_id": "B2"})
    assert (answer.status_code, answer.json()["code"]) == (400, "INVALID_FILTER")


def test_최신_상태에만_있는_구역도_고를_수_있다(me, save_result):
    save_result(DAY28, [bin_row("B1", "Z1"), bin_row("B2", "Z2", "90")], [hour_row("B1", "Z1", count=2)])
    assert [zone["zone_id"] for zone in me.get(PATHS["zones"]).json()["zones"]] == ["Z1", "Z2"]
    body = dashboard(me, zone_id="Z2")
    assert (body["kpi"], body["over_rate"], body["zones"]) == ({"over_bins": 1, "over_count": 0}, None, [])


def test_더05_0건인_줄만_있는_기간(me, save_result):
    save_result(
        DAY28,
        [bin_row("B1", "Z1", "90"), bin_row("B2", "Z2", "50")],
        [hour_row(b, z, hour=h) for b, z in (("B1", "Z1"), ("B2", "Z2")) for h in range(12)],
    )
    body = dashboard(me)
    assert body["result_state"] == "OK"
    assert body["over_rate"] is None
    assert (body["kpi"]["over_count"], body["measurement_count"]) == (0, 0)
    assert [(z["over_count"], z["over_rate"]) for z in body["zones"]] == [(0, None), (0, None)]
    assert dashboard(me, zone_id="Z2")["over_rate"] is None
    points = trend(me, "B1")["points"]
    assert len(points) == 12
    assert {(p["measurement_count"], p["over_count"], p["avg_fill_pct"]) for p in points} == {(0, 0, None)}


def test_파일에_없는_시간도_12개로_준다(me, save_result):
    save_result(DAY28, [bin_row("B1", limit="85")], [hour_row("B1", hour=3, count=2, over=1, avg="63.875")])
    body = trend(me, "B1")
    assert body["threshold_pct"] == "85"
    assert [p["hour_start"] for p in body["points"]] == [f"2026-11-28 {h:02d}:00:00" for h in range(12)]
    assert body["points"][3] == {
        "hour_start": "2026-11-28 03:00:00", "measurement_count": 2, "over_count": 1, "avg_fill_pct": "63.875",
    }  # fmt: skip
    assert [p["avg_fill_pct"] for p in body["points"]].count(None) == 11


@pytest.mark.parametrize(
    ("over", "count", "expected"),
    [(21, 392, "5.36"), (30, 343, "8.75"), (1, 4, "25.00"), (3, 28, "10.71"), (1, 800, "0.13"), (0, 5, "0.00")],
)
def test_초과_비율(over, count, expected):
    assert round2(metrics.over_rate(over, count)) == expected


def test_초과_비율은_관측이_0이면_없다():
    assert metrics.over_rate(0, 0) is None


# ---------- 기간 ----------


def test_기간은_최근_것부터(me, save_result):
    assert me.get("/api/periods").json() == []
    # 나중에 반영한 것이 아니라 시작이 늦은 것이 최근이다.
    save_result(datetime(2026, 11, 29), [bin_row("B1")], [], uploaded=datetime(2026, 12, 1))
    save_result(DAY28, [bin_row("B2")], [], uploaded=datetime(2026, 12, 2))
    save_result(datetime(2026, 11, 29, 12), [bin_row("B3")], [], uploaded=datetime(2026, 11, 30))
    assert me.get("/api/periods").json() == [
        {"start": "2026-11-29 12:00:00", "end": "2026-11-30 00:00:00", "uploaded_at": "2026-11-30 00:00:00"},
        {"start": "2026-11-29 00:00:00", "end": "2026-11-29 12:00:00", "uploaded_at": "2026-12-01 00:00:00"},
        {"start": START, "end": "2026-11-28 12:00:00", "uploaded_at": "2026-12-02 00:00:00"},
    ]
    # 다른 기간의 줄이 섞이지 않는다.
    assert [item["bin_id"] for item in dashboard(me)["bins"]] == ["B2"]
    assert [item["bin_id"] for item in dashboard(me, period_start="2026-11-29 00:00:00")["bins"]] == ["B1"]


@pytest.mark.parametrize("start", ["2026-11-27 00:00:00", "2026-11-28 00:30:00", "9999-12-31 23:59:59", "0001-01-01 00:00:00"])
def test_S15_결과_없음(day28, start):
    for path in ("/api/zones", "/api/dashboard", "/api/dashboard/trend"):
        # 결과가 없으면 구역과 수거함은 보지 않는다.
        answer = day28.client.get(path, params={"period_start": start, "zone_id": "없음", "bin_id": "없음"})
        assert (answer.status_code, answer.json()) == (200, NO_RESULT)


def test_S15_결과_없음과_0은_다르다(me, save_result):
    assert dashboard(me) == NO_RESULT
    save_result(DAY28, [bin_row("B1")], [hour_row("B1", count=1, avg="50")])
    body = dashboard(me)
    assert (body["result_state"], body["kpi"], body["over_rate"]) == ("OK", {"over_bins": 0, "over_count": 0}, "0")
    assert (body["recommended"], body["default_bin_id"]) == ([], "B1")


# ---------- 오류 ----------


@pytest.mark.parametrize(
    "start", ["2026-11-28", "2026-11-28T00:00:00", "2026-02-30 00:00:00", "2026-11-28 24:00:00", "", "0000-01-01 00:00:00", "1"]
)
@pytest.mark.parametrize("path", ["/api/zones", "/api/dashboard", "/api/dashboard/trend"])
def test_시각_형식이_틀리면_400(me, path, start):
    answer = me.client.get(path, params={"period_start": start, "bin_id": "B001"})
    assert answer.status_code == 400
    assert answer.json() == {
        "code": "INVALID_DATETIME",
        "message": "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.",
        "field": "period_start",
    }


def test_시작_시각이나_수거함을_안_보내면_400(me):
    for path in ("/api/zones", "/api/dashboard"):
        answer = me.get(path)
        assert (answer.status_code, answer.json()) == (
            400, {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "period_start"},
        )  # fmt: skip
    both = me.get("/api/dashboard/trend").json()
    assert [error["field"] for error in both["errors"]] == ["period_start", "bin_id"]


@pytest.mark.parametrize("zone_id", ["NOPE", "", "pz001", "PZ001 ", "' OR 1=1 --", "all"])
def test_없는_구역은_400(day28, zone_id):
    answer = day28.client.get("/api/dashboard", params={"period_start": START, "zone_id": zone_id})
    assert (answer.status_code, answer.json()) == (
        400, {"code": "INVALID_FILTER", "message": "조회 조건을 확인해 주세요: 구역", "field": "zone_id"},
    )  # fmt: skip


@pytest.mark.parametrize("bin_id", ["NOPE", "", "b001", "B001 ", "B001\x00", "' OR 1=1 --"])
def test_없는_수거함은_400(day28, bin_id):
    answer = day28.client.get("/api/dashboard/trend", params={"period_start": START, "bin_id": bin_id})
    assert (answer.status_code, answer.json()) == (
        400, {"code": "INVALID_FILTER", "message": "조회 조건을 확인해 주세요: 수거함", "field": "bin_id"},
    )  # fmt: skip


def test_모르는_조건은_무시한다(day28):
    assert dashboard(day28, bin_type="종이팩", state="OVER", auto="abc") == dashboard(day28)


@pytest.mark.parametrize(
    "broken", ["active_periods", "bin_latest_rows", "bin_hourly_rows"], ids=["기간", "최신 상태", "시간대"]
)
def test_S15_조회에_실패하면_500이고_0으로_보이지_않는다(day28, engine, broken):
    def fail(_conn, _cursor, statement, *_rest):
        if f"FROM {broken}" in statement:
            raise OperationalError("비밀 SQL", None, Exception("비밀 까닭"))

    event.listen(engine, "before_cursor_execute", fail)
    try:
        answers = {name: day28.get(path) for name, path in PATHS.items()}
    finally:
        event.remove(engine, "before_cursor_execute", fail)
    for name in {"active_periods": ("periods", "zones", "dashboard", "trend")}.get(broken, ("zones", "dashboard", "trend")):
        answer = answers[name]
        assert answer.status_code == 500, name
        assert set(answer.json()) == {"code", "message", "trace_id"}
        assert answer.json()["code"] == "INTERNAL_ERROR"
        assert answer.json()["message"] == "데이터를 불러오지 못했습니다"
        assert "비밀" not in answer.text
    assert dashboard(day28)["kpi"] == {"over_bins": 10, "over_count": 21}  # 다시 시도하면 된다


# ---------- 권한 ----------


def statuses(who) -> dict[str, int]:
    return {name: who.get(path).status_code for name, path in PATHS.items()}


def test_로그인_안_하면_401(browser):
    for path in [*PATHS.values(), "/api/dashboard", "/api/dashboard?period_start=x"]:
        assert browser().get(path).status_code == 401


@pytest.mark.parametrize("role", ["SUPER", "MIDDLE", "GENERAL", "USER"])
def test_모든_역할이_처음부터_본다(make_user, browser, role):
    make_user("anyone", role)
    assert set(statuses(browser("anyone")).values()) == {200}


@pytest.mark.parametrize("action", ["READ", "ACCESS"])
def test_S09_권한을_거두면_다음_요청부터_403(day28, set_permission, action):
    assert statuses(day28) == {"periods": 200, "zones": 200, "dashboard": 200, "trend": 200}
    set_permission("USER", "DASHBOARD", action, False)
    for path in (PATHS["dashboard"], PATHS["trend"], PATHS["dashboard"] + "&auto=1"):
        answer = day28.get(path)
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    # 기간과 구역 목록은 목록·상세 권한으로도 본다.
    assert statuses(day28) == {"periods": 200, "zones": 200, "dashboard": 403, "trend": 403}
    set_permission("USER", "BINS", action, False)
    assert set(statuses(day28).values()) == {403}
    set_permission("USER", "DASHBOARD", action, True)
    assert set(statuses(day28).values()) == {200}  # 대시보드 권한만 있어도 된다
    assert day28.get("/api/auth/me").status_code == 200


def test_접근과_조회가_서로_다른_메뉴에_있으면_403(me, set_permission):
    set_permission("USER", "DASHBOARD", "READ", False)
    set_permission("USER", "BINS", "ACCESS", False)
    assert set(statuses(me).values()) == {403}


def test_메뉴를_끄면_403(me):
    with transaction() as db:
        db.execute(update(Menu).where(Menu.code == "DASHBOARD").values(is_active=False))
    assert statuses(me) == {"periods": 200, "zones": 200, "dashboard": 403, "trend": 403}


def test_권한을_입력보다_먼저_본다(me, set_permission):
    set_permission("USER", "DASHBOARD", "READ", False)
    for path in ("/api/dashboard", "/api/dashboard?period_start=x", "/api/dashboard/trend"):
        assert me.get(path).json() == FORBIDDEN


def test_저절로_하는_새로고침은_로그인_시간을_늘리지_않는다(day28, fake_clock):
    # 로그인한 시각을 가짜 시각에 맞춘다.
    with transaction() as db:
        db.execute(update(LoginSession).values(expires_at=fake_clock.now + timedelta(hours=8)))

    def ends() -> datetime:
        with transaction() as db:
            return db.scalar(select(LoginSession.expires_at))

    before = ends()
    fake_clock.forward(hours=1)
    for name in ("dashboard", "trend"):
        answer = day28.get(PATHS[name] + "&auto=1")
        assert answer.status_code == 200 and "set-cookie" not in answer.headers
    assert ends() == before
    answer = day28.get(PATHS["dashboard"])
    assert "max-age=28800" in answer.headers["set-cookie"].lower()
    assert ends() == before + timedelta(hours=1)
    fake_clock.forward(hours=8)
    assert day28.get(PATHS["dashboard"] + "&auto=1").status_code == 401


# ---------- 반영과 겹칠 때 ----------


def test_읽는_동안에는_반영이_기다린다(day28, engine):
    """옛 숫자와 새 숫자가 한 응답에 섞이지 않는다."""
    lock = select(ActivePeriod).where(ActivePeriod.period_start == DAY28)
    with transaction() as reader:
        period = periods.find(reader, DAY28)
        with transaction() as other:  # 읽는 사람끼리는 막지 않는다
            assert periods.find(other, DAY28) is not None
        # 기다리다 시간이 다 됨. 1초 설정은 이 연결에만 쓰고 끝나면 되돌린다(conftest.lock_wait_session).
        with pytest.raises(OperationalError, match="1205"), lock_wait_session(engine, 1) as writer:
            writer.scalar(lock.with_for_update())
        assert sum(zone.over_count for zone in metrics.zone_counts(reader, period)) == 21
    with transaction() as writer:
        assert writer.scalar(lock.with_for_update()) is not None
        writer.rollback()


# ---------- 설명서 ----------


def test_받은_상태가_설명서에_있다(app):
    paths = app.openapi()["paths"]
    expected = {
        "/api/periods": {"200", "401", "403", "500"},
        "/api/zones": {"200", "400", "401", "403", "500"},
        "/api/dashboard": {"200", "400", "401", "403", "500"},
        "/api/dashboard/trend": {"200", "400", "401", "403", "500"},
    }
    for path, codes in expected.items():
        assert set(paths[path]["get"]["responses"]) == codes
