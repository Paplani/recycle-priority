"""전날 같은 시각과의 차이(FR-35, 요구사항 1.2·1.3절, 더-51·52의 서버 쪽)"""

from datetime import datetime

import pytest

from tests.test_dashboard import bin_row, me  # noqa: F401  (me는 시험 준비)
from tests.test_repeat_over import (  # noqa: F401  (real_days는 시험 준비)
    DAY28, DAY29, DAY30, NOON29, board, hours, real_days, real_rows,
)  # fmt: skip

P28 = {"start": "2026-11-28 00:00:00", "end": "2026-11-28 12:00:00"}
P29 = {"start": "2026-11-29 00:00:00", "end": "2026-11-29 12:00:00"}


def blank(over_bins: str | None = None, over_count: str | None = None) -> dict:
    return {"over_bins": over_bins, "over_count": over_count}


NO_PREV_DAY = {
    "period": None, "over_bins": None, "over_count": None, "measurement_count": None,
    "diff": {"over_bins": None, "over_count": None}, "blank_reason": blank("NO_PREV_PERIOD", "NO_PREV_PERIOD"),
}  # fmt: skip


def prev(period: dict, over_bins, over_count, count, diff: tuple, reason: str | None = None) -> dict:
    return {
        "period": period, "over_bins": over_bins, "over_count": over_count, "measurement_count": count,
        "diff": {"over_bins": diff[0], "over_count": diff[1]}, "blank_reason": blank(None, reason),
    }  # fmt: skip


# ---------- 진짜 결과(요구사항 1.3절, 더-51) ----------


def test_더51_11월29일(real_days):  # noqa: F811
    body = board(real_days(DAY28, DAY29), DAY29)
    assert (body["kpi"], body["measurement_count"]) == ({"over_bins": 9, "over_count": 30}, 343)
    assert body["prev_day"] == prev(P28, 10, 21, 392, (-1, 9))


def test_더51_11월30일_갱신(real_days):  # noqa: F811
    body = board(real_days(DAY28, DAY29, DAY30), DAY30)
    assert (body["kpi"], body["measurement_count"]) == ({"over_bins": 20, "over_count": 1}, 5)
    assert body["prev_day"] == prev(P29, 9, 30, 343, (11, -29))


def test_더51_전날_기간이_반영되지_않음(real_days):  # noqa: F811
    body = board(real_days(DAY28), DAY28)
    assert (body["kpi"], body["measurement_count"]) == ({"over_bins": 10, "over_count": 21}, 392)
    assert body["prev_day"] == NO_PREV_DAY


def test_더51_고른_구역의_고른_기간에_잰_값이_없음(real_days):  # noqa: F811
    body = board(real_days(DAY29, DAY30), DAY30, "PZ014")
    assert (body["kpi"]["over_bins"], body["measurement_count"]) == (4, 0)
    found = body["prev_day"]
    assert (found["period"], found["over_bins"], found["measurement_count"]) == (P29, 2, 31)
    assert found["diff"] == {"over_bins": 2, "over_count": None}
    assert found["blank_reason"] == blank(None, "BASE_ZERO")


def test_차이는_기간_비교와_같고_구역을_더하면_전체와_같다(real_days):  # noqa: F811
    who = real_days(DAY28, DAY29)
    whole = board(who, DAY29)
    assert len(whole["zones"]) == 15
    parts = []
    for line in whole["zones"]:
        found = board(who, DAY29, line["zone_id"])["prev_day"]
        params = {"period_start": str(DAY29), "compare_start": str(DAY28), "zone_id": line["zone_id"]}
        compared = who.client.get("/api/dashboard/compare", params=params).json()
        assert found["over_count"] == compared["compare"]["over_count"]
        assert found["measurement_count"] == compared["compare"]["measurement_count"]
        assert found["diff"]["over_count"] == compared["diff"]["over_count"]
        parts.append(found["diff"])
    for key in ("over_bins", "over_count"):
        assert sum(part[key] for part in parts) == whole["prev_day"]["diff"][key]


# ---------- 시험 자료(더-52) ----------


def test_더52_12시_기간이_있어도_24시간_앞과_견준다(real_days, save_result):  # noqa: F811
    who = real_days(DAY28, DAY29, DAY30)
    save_result(NOON29, [bin_row("B1", "Z1", "90")], [hours(NOON29, count=7, over=1)])
    assert board(who, DAY30)["prev_day"] == prev(P29, 9, 30, 343, (11, -29))
    body = board(who, NOON29)  # 11/28 12:00이 반영되지 않음
    assert (body["measurement_count"], body["prev_day"]) == (7, NO_PREV_DAY)


@pytest.fixture
def two(me, save_result):  # noqa: F811
    """11/28과 11/29. 각각 (최신 상태의 줄, 시간대 줄)"""

    def save(day28: tuple[list[dict], list[dict]], day29: tuple[list[dict], list[dict]]):
        save_result(DAY28, *day28)
        save_result(DAY29, *day29)
        return me

    return save


OVER, NORMAL = "90", "50"


def test_더52_전날_시간대_결과에_고른_구역이_없음(two):
    latest28 = [bin_row("B1", "Z1", OVER), bin_row("B2", "Z1", OVER), bin_row("B3", "Z2", OVER)]
    who = two(
        (latest28, [hours(DAY28, "B3", "Z2", count=9, over=9)]),
        ([bin_row("B1", "Z1", OVER), bin_row("B3", "Z2")], [hours(DAY29, count=4, over=3)]),
    )
    body = board(who, DAY29, "Z1")
    assert body["measurement_count"] == 4
    # 초과 수거함 수는 최신 상태로 견준다.
    assert body["prev_day"] == prev(P28, 2, None, None, (-1, None), "NO_PREV_ZONE")


@pytest.mark.parametrize("has_rows", [True, False])
def test_더52_고른_기간도_0건이면_전날_구역_없음이_앞선다(two, has_rows):
    rows29 = [hours(DAY29, count=0)] if has_rows else []
    who = two(([bin_row("B1", "Z1")], []), ([bin_row("B1", "Z1", OVER)], rows29))
    assert board(who, DAY29, "Z1")["prev_day"] == prev(P28, 0, None, None, (1, None), "NO_PREV_ZONE")


def test_더52_전날_기간_없음도_고른_기간_0건보다_앞선다(me, save_result):  # noqa: F811
    save_result(DAY29, [bin_row("B1", "Z1", OVER)], [hours(DAY29, count=0)])
    for zone_id in (None, "Z1"):
        assert board(me, DAY29, zone_id)["prev_day"] == NO_PREV_DAY


@pytest.mark.parametrize("zone_id", [None, "Z1"])
@pytest.mark.parametrize(
    ("day28", "day29", "diff", "reason"),
    [
        ((0, 0), (5, 2), None, "PREV_ZERO"),
        ((5, 2), (0, 0), None, "BASE_ZERO"),
        ((0, 0), (0, 0), None, "BOTH_ZERO"),
        ((5, 2), (8, 2), 0, None),  # 0건 같음
        ((1, 1), (1, 0), -1, None),  # 최소 관측 기준은 없다
    ],
)
def test_더52_유효_관측이_0인_쪽과_차이_0(two, zone_id, day28, day29, diff, reason):
    who = two(
        ([bin_row("B1", "Z1", OVER)], [hours(DAY28, count=day28[0], over=day28[1])]),
        ([bin_row("B1", "Z1", OVER)], [hours(DAY29, count=day29[0], over=day29[1])]),
    )
    found = board(who, DAY29, zone_id)["prev_day"]
    assert found == prev(P28, 1, day28[1], day28[0], (0, diff), reason)


def test_더52_고른_기간_시간대_결과에_고른_구역이_없음(two):
    who = two(
        ([bin_row("B1", "Z1")], [hours(DAY28, count=5, over=2)]),
        ([bin_row("B1", "Z1", OVER)], []),
    )
    assert board(who, DAY29, "Z1")["prev_day"] == prev(P28, 0, 2, 5, (1, None), "BASE_ZERO")


def test_고른_기간에_구역_줄이_없고_전날은_0건이면_둘_다_0(two):
    who = two(([bin_row("B1", "Z1")], [hours(DAY28, count=0)]), ([bin_row("B1", "Z1")], []))
    assert board(who, DAY29, "Z1")["prev_day"] == prev(P28, 0, 0, 0, (0, None), "BOTH_ZERO")


def test_더52_전날_최신_상태에_고른_구역_수거함이_없음(two):
    who = two(
        ([bin_row("B3", "Z2", OVER)], [hours(DAY28, count=5, over=2)]),
        ([bin_row("B1", "Z1", OVER)], [hours(DAY29, count=5, over=3)]),
    )
    assert board(who, DAY29, "Z1")["prev_day"] == prev(P28, 0, 2, 5, (1, 1))


def test_더52_고른_기간_최신_상태에서_PZ014_수거함이_빠짐(me, save_result):  # noqa: F811
    latest30 = [row for row in real_rows(DAY30, "bin_latest") if row["zone_id"] != "PZ014"]
    assert len(latest30) == 112
    save_result(DAY29, real_rows(DAY29, "bin_latest"), real_rows(DAY29, "bin_hourly"))
    save_result(DAY30, latest30, real_rows(DAY30, "bin_hourly"))
    body = board(me, DAY30, "PZ014")
    assert body["states"]["total"] == 0
    assert (body["prev_day"]["over_bins"], body["prev_day"]["diff"]["over_bins"]) == (2, -2)
    assert body["prev_day"]["blank_reason"] == blank(None, "BASE_ZERO")


def test_달이_바뀌어도_24시간_앞이다(me, save_result):  # noqa: F811
    for start in (DAY30, datetime(2026, 12, 1)):
        save_result(start, [bin_row("B1", "Z1", OVER)], [hours(start, count=2, over=1)])
    found = board(me, datetime(2026, 12, 1))["prev_day"]
    assert found["period"] == {"start": "2026-11-30 00:00:00", "end": "2026-11-30 12:00:00"}
    assert found["diff"] == {"over_bins": 0, "over_count": 0}
