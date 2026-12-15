"""반복 초과(FR-36, 요구사항 1.2·1.3절, 더-53·54·59의 서버 쪽)와 서버 반올림 함수"""

from datetime import datetime, timedelta
from decimal import Decimal
from functools import cache

import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from app.core.db import transaction
from app.models import ActivePeriod
from app.services import bins, metrics
from app.services import dashboard as dashboard_service
from app.services import result_excel as rx
from tests.conftest import lock_wait_session
from tests.test_dashboard import CSV_DIR, bin_row, hour_row, me  # noqa: F401  (me는 시험 준비)

DAY27, DAY28, DAY29, DAY30 = (datetime(2026, 11, day) for day in (27, 28, 29, 30))
NOON29 = datetime(2026, 11, 29, 12)
FOLDERS = {DAY28: "2026-11-28", DAY29: "2026-11-29", DAY30: "2026-11-30갱신"}
FEW_PERIODS = {"state": "FEW_PERIODS", "periods": []}
FEW_OBS = {"state": "FEW_OBS", "periods": []}
NOT_REPEAT = {"state": "NOT_REPEAT", "periods": []}
PZ005 = {
    "state": "REPEAT",
    "periods": [{"start": "2026-11-28 00:00:00", "rate": "11.11"}, {"start": "2026-11-29 00:00:00", "rate": "12.50"}],
}
PZ011 = {
    "state": "REPEAT",
    "periods": [{"start": "2026-11-28 00:00:00", "rate": "10.71"}, {"start": "2026-11-29 00:00:00", "rate": "18.18"}],
}


@cache
def real_rows(start: datetime, kind: str) -> list[dict]:
    """SYNCBOX에서 받아 제출한 결과 Excel의 줄. 11/30은 갱신 파일이다."""
    content = (CSV_DIR.parent / FOLDERS[start] / f"{kind}.xlsx").read_bytes()
    sheet = rx.check_file(f"{kind}.xlsx", len(content), content, kind, kind, None)
    assert sheet.period_start == start
    return sheet.rows


@pytest.fixture
def real_days(me, save_result):  # noqa: F811
    """고른 날의 진짜 결과를 넣은 뒤의 로그인한 사람"""

    def save(*starts: datetime):
        for start in starts:
            save_result(start, real_rows(start, "bin_latest"), real_rows(start, "bin_hourly"))
        return me

    return save


def board(who, start: datetime, zone_id: str | None = None) -> dict:
    params = {"period_start": str(start)} | ({} if zone_id is None else {"zone_id": zone_id})
    answer = who.client.get("/api/dashboard", params=params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def zone(who, start: datetime, zone_id: str) -> dict:
    answer = who.client.get(f"/api/zones/{zone_id}", params={"period_start": str(start)})
    assert answer.status_code == 200, answer.text
    return answer.json()


def repeats(body: dict) -> dict[str, dict]:
    return {line["zone_id"]: line["repeat"] for line in body["zones"]}


def hours(start: datetime, bin_id: str = "B1", zone_id: str = "Z1", count: int = 0, over: int = 0) -> dict:
    return {**hour_row(bin_id, zone_id, count=count, over=over), "hour_start": start}


# ---------- 반올림 ----------


@pytest.mark.parametrize(
    ("value", "text"),
    [
        ("-0.004", "0.00"), ("-0.005", "-0.01"), ("9.995", "10.00"), ("0", "0.00"), ("-0", "0.00"),
        # 화면 frontend/tests/format.test.ts의 roundDecimal 예시와 같다.
        ("51.815", "51.82"), ("51.8149999", "51.81"), ("1.005", "1.01"), ("99.995", "100.00"),
        ("5.35714286", "5.36"), ("75", "75.00"), ("-1.005", "-1.01"), ("12.5", "12.50"),
    ],
)  # fmt: skip
def test_서버_반올림은_화면과_같다(value, text):
    assert metrics.round2(Decimal(value)) == text


# ---------- 진짜 결과(요구사항 1.3절, 더-53) ----------


def test_더53_11월28일은_같은_시각_기간이_하나라_판정하지_못한다(real_days):
    who = real_days(DAY28)
    body = board(who, DAY28)
    assert body["repeat_state"] == "FEW_PERIODS"
    assert len(body["zones"]) == 15
    assert all(repeat == FEW_PERIODS for repeat in repeats(body).values())
    # PZ001은 관측도 적지만 기간이 모자란 것이 앞선다(Q-270).
    assert zone(who, DAY28, "PZ001")["repeat"] == FEW_PERIODS


@pytest.mark.parametrize("start", [DAY29, DAY30])
def test_더53_11월29일과_30일은_PZ005와_PZ011만_반복_초과(real_days, start):
    who = real_days(DAY28, DAY29, DAY30)
    body = board(who, start)
    found = repeats(body)
    assert body["repeat_state"] == "OK"
    assert {zone_id for zone_id, repeat in found.items() if repeat["state"] == "REPEAT"} == {"PZ005", "PZ011"}
    assert (found["PZ005"], found["PZ011"]) == (PZ005, PZ011)
    assert {zone_id for zone_id, repeat in found.items() if repeat == FEW_OBS} == {"PZ001", "PZ006", "PZ010"}
    for zone_id, repeat in found.items():  # 구역 상세도 같은 값이다
        assert zone(who, start, zone_id)["repeat"] == repeat
        assert repeats(board(who, start, zone_id)) == {zone_id: repeat}  # 구역을 골라도 같다


@pytest.mark.parametrize("start", [DAY29, DAY30])
def test_관측이_적은_구역을_결과_Excel_값으로_다시_센다(start):
    counts: dict[str, list[int]] = {}
    for day in (DAY28, DAY29, DAY30):
        if day > start:
            continue
        sums: dict[str, int] = {}
        for row in real_rows(day, "bin_hourly"):
            sums[row["zone_id"]] = sums.get(row["zone_id"], 0) + row["measurement_count"]
        for zone_id, count in sums.items():
            counts.setdefault(zone_id, []).append(count)
    few = {zone_id for zone_id, found in counts.items() if sum(count >= 20 for count in found) < 2}
    assert few == {"PZ001", "PZ006", "PZ010"}
    # PZ007과 PZ009는 정확히 20건인 기간도 판정에 쓴다.
    assert 20 in counts["PZ007"] and 20 in counts["PZ009"]


def test_더53_수거_순서는_바뀌지_않는다(real_days):
    body = board(real_days(DAY28, DAY29, DAY30), DAY30)
    assert [line["bin_id"] for line in body["recommended"]] == ["B008", "B004", "B111", "B062", "B110"]


def test_더59_전체_구역_상세에는_반복_초과가_없다(real_days):
    who = real_days(DAY28, DAY29, DAY30)
    for start in (DAY28, DAY30):
        body = zone(who, start, "all")
        assert "repeat" in body and body["repeat"] is None


def test_더59_10퍼센트_이상이_한_기간뿐이면_반복_초과가_아니다(real_days):
    repeat = zone(real_days(DAY28, DAY29), DAY29, "PZ002")["repeat"]
    assert repeat == {"state": "NOT_REPEAT", "periods": [{"start": "2026-11-29 00:00:00", "rate": "18.18"}]}


# ---------- 경계(더-54, 더-59). 시험 자료 ----------


@pytest.fixture
def z1(me, save_result):  # noqa: F811
    """기간마다 구역 Z1의 (유효 관측, 초과)를 넣는다. None이면 그 기간에 Z1의 시간대 줄이 없다."""

    def save(sums: dict[datetime, tuple[int, int] | None]):
        for start, pair in sums.items():
            rows = [hours(start, "B2", "Z2", count=30)]
            if pair is not None:
                rows.append(hours(start, count=pair[0], over=pair[1]))
            save_result(start, [bin_row("B1", "Z1"), bin_row("B2", "Z2")], rows)
        return me

    return save


def period(start: datetime, rate: str) -> dict:
    return {"start": str(start), "rate": rate}


def test_더54_20건_중_2건은_10퍼센트라_넘는다(z1):
    who = z1({DAY28: (20, 2), DAY29: (20, 2)})
    expected = {"state": "REPEAT", "periods": [period(DAY28, "10.00"), period(DAY29, "10.00")]}
    assert zone(who, DAY29, "Z1")["repeat"] == expected
    assert repeats(board(who, DAY29)) == {"Z1": expected, "Z2": NOT_REPEAT}


def test_더54_유효_관측이_19건인_기간은_뺀다(z1):
    who = z1({DAY28: (19, 19), DAY29: (20, 2)})
    assert zone(who, DAY29, "Z1")["repeat"] == FEW_OBS
    assert board(who, DAY29)["repeat_state"] == "OK"  # 기간은 2개라 다른 구역은 판정한다


def test_더54_구역_줄이_없는_기간은_뺀다(z1):
    who = z1({DAY28: None, DAY29: (20, 2)})
    assert zone(who, DAY29, "Z1")["repeat"] == FEW_OBS


def test_고른_기간에_구역_줄이_없어도_앞_기간으로_판정한다(z1):
    who = z1({DAY28: (20, 2), DAY29: (20, 3), DAY30: None})
    expected = {"state": "REPEAT", "periods": [period(DAY28, "10.00"), period(DAY29, "15.00")]}
    assert zone(who, DAY30, "Z1")["repeat"] == expected
    assert set(repeats(board(who, DAY30))) == {"Z2"}  # zones[]는 고른 기간 시간대 결과의 구역뿐


def test_더54_00시_기간끼리만_센다(real_days, save_result):
    who = real_days(DAY28, DAY29, DAY30)
    noon = [{**row, "period_start": NOON29, "period_end": DAY30, "hour_start": row["hour_start"] + timedelta(hours=12)}
            for row in real_rows(DAY29, "bin_hourly")]  # fmt: skip
    head = {"period_start": NOON29, "period_end": DAY30}
    save_result(NOON29, [{**row, **head} for row in real_rows(DAY29, "bin_latest")], noon)
    body = board(who, NOON29)
    assert body["repeat_state"] == "FEW_PERIODS"
    assert all(repeat == FEW_PERIODS for repeat in repeats(body).values())
    assert zone(who, NOON29, "PZ005")["repeat"] == FEW_PERIODS
    found = repeats(board(who, DAY30))
    assert {zone_id for zone_id, repeat in found.items() if repeat["state"] == "REPEAT"} == {"PZ005", "PZ011"}
    assert (found["PZ005"], found["PZ011"]) == (PZ005, PZ011)


def test_더54_세_기간_모두_10퍼센트_이상이면_세_기간을_준다(z1):
    who = z1({DAY30: (20, 3), DAY28: (27, 3), DAY29: (24, 3)})  # 넣은 차례와 상관없이 오래된 것부터
    assert zone(who, DAY30, "Z1")["repeat"] == {
        "state": "REPEAT", "periods": [period(DAY28, "11.11"), period(DAY29, "12.50"), period(DAY30, "15.00")],
    }  # fmt: skip


def test_더59_최근_3개만_쓴다(z1):
    who = z1({DAY27: (20, 3), DAY28: (20, 3), DAY29: (20, 1), DAY30: (20, 1)})
    assert zone(who, DAY30, "Z1")["repeat"] == {"state": "NOT_REPEAT", "periods": [period(DAY28, "15.00")]}
    # 고른 기간보다 나중 기간은 보지 않는다.
    assert zone(who, DAY28, "Z1")["repeat"]["periods"] == [period(DAY27, "15.00"), period(DAY28, "15.00")]


def test_빠진_날이_있어도_반영된_기간_가운데_최근_3개다(z1):
    early = datetime(2026, 11, 10)
    who = z1({early: (20, 2), DAY27: (20, 0), DAY30: (20, 2)})
    expected = {"state": "REPEAT", "periods": [period(early, "10.00"), period(DAY30, "10.00")]}
    assert zone(who, DAY30, "Z1")["repeat"] == expected


def test_더59_반올림하기_전의_값으로_견준다(z1):
    who = z1({DAY28: (2001, 200), DAY29: (2001, 200)})
    assert metrics.round2(metrics.over_rate(200, 2001)) == "10.00"
    assert zone(who, DAY29, "Z1")["repeat"] == NOT_REPEAT


# ---------- 반영과 겹칠 때 ----------


@pytest.mark.parametrize("path", ["dashboard", "zone"])
def test_읽는_동안에는_앞_기간의_반영도_기다린다(z1, engine, path):
    z1({DAY28: (20, 2), DAY29: (20, 2), DAY30: (20, 2)})
    with transaction() as reader:
        if path == "dashboard":
            dashboard_service.get_dashboard(reader, DAY30, None)
        else:
            bins.get_zone(reader, DAY30, "Z1")
        for start in (DAY28, DAY29, DAY30):
            lock = select(ActivePeriod).where(ActivePeriod.period_start == start).with_for_update()
            with pytest.raises(OperationalError, match="1205"), lock_wait_session(engine, 1) as writer:
                writer.scalar(lock)
