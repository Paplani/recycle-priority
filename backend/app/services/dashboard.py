"""대시보드에 보일 값을 모은다. 숫자와 순서는 metrics가 정한다."""

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.core.error_codes import ERRORS
from app.core.errors import AppError
from app.models import ActivePeriod
from app.services import metrics, periods, repeat_over

NO_RESULT: dict[str, Any] = {"result_state": "NO_RESULT"}
RECOMMENDED_COUNT = 5

# 전날 같은 시각과의 차이를 비우는 까닭(설계.md 4.9절). 화면이 코드로 문구를 고른다.
NO_PREV_PERIOD, NO_PREV_ZONE = "NO_PREV_PERIOD", "NO_PREV_ZONE"
BASE_ZERO, PREV_ZERO, BOTH_ZERO = "BASE_ZERO", "PREV_ZERO", "BOTH_ZERO"


def invalid_filter(field: str, item: str) -> AppError:
    message = ERRORS["INVALID_FILTER"].message.format(item=item)
    return AppError("INVALID_FILTER", message=message, field=field)


def filter_errors(wrong: list[tuple[str, str]]) -> AppError | None:
    """틀린 조회 조건들. 하나면 INVALID_FILTER, 둘 이상이면 칸 목록을 단 VALIDATION_ERROR(설계.md 4.1절, Q-112)."""
    if not wrong:
        return None
    if len(wrong) == 1:
        return invalid_filter(*wrong[0])
    lines = [
        {"field": field, "message": ERRORS["INVALID_FILTER"].message.format(item=item)} for field, item in wrong
    ]
    return AppError("VALIDATION_ERROR", message=lines[0]["message"], field=lines[0]["field"], errors=lines)


def period_head(period: ActivePeriod) -> dict[str, Any]:
    """결과를 읽는 모든 응답의 앞부분(설계.md 4.1절)"""
    return {
        "result_state": "OK",
        "period": {"start": period.period_start, "end": period.period_end},
        "uploaded_at": period.ordered_at,  # 두 번째 파일이 들어온 시각
    }


def list_periods(db: Session) -> list[dict[str, Any]]:
    return [
        {"start": period.period_start, "end": period.period_end, "uploaded_at": period.ordered_at}
        for period in periods.list_all(db)
    ]


def list_zones(db: Session, period_start: datetime) -> dict[str, Any]:
    period = periods.find(db, period_start)
    if period is None:
        return NO_RESULT
    zones = metrics.zone_counts(db, period)
    names = metrics.zone_names(zones, metrics.ranked_bins(db, period, zones))
    return {
        **period_head(period),
        "zones": [{"zone_id": zone_id, "zone_name": names[zone_id]} for zone_id in sorted(names)],
    }


def get_dashboard(db: Session, period_start: datetime, zone_id: str | None) -> dict[str, Any]:
    period = periods.find(db, period_start)
    if period is None:
        return NO_RESULT
    zones = metrics.zone_counts(db, period)
    bins = metrics.ranked_bins(db, period, zones)  # 순서는 전체에서 정한 뒤에 구역을 거른다
    if zone_id is not None:
        if zone_id not in metrics.zone_names(zones, bins):
            raise invalid_filter("zone_id", "구역")
        zones = [zone for zone in zones if zone.zone_id == zone_id]
        bins = [line for line in bins if line.zone_id == zone_id]

    states = metrics.count_states(bins)
    total = metrics.totals(zones)
    over_bins = [line for line in bins if line.state == metrics.OVER]
    repeat = repeat_over.read(db, period)
    return {
        **period_head(period),
        "kpi": {"over_bins": states.over, "over_count": total.over_count},
        "measurement_count": total.measurement_count,
        "over_rate": total.over_rate,
        "states": states,
        "zones": [metrics.ZoneLine(**vars(zone), repeat=repeat.judge(zone.zone_id)) for zone in zones],
        "recommended": over_bins[:RECOMMENDED_COUNT],
        "bins": bins,
        "default_bin_id": _default_bin_id(db, period, bins),
        "prev_day": _prev_day(db, period, zone_id, states.over, total.measurement_count),
        "repeat_state": repeat.state,
    }


def _default_bin_id(db: Session, period: ActivePeriod, bins: list[metrics.BinLine]) -> str | None:
    """시간대 차트에 처음 보일 수거함(설계.md 4.3절, Q-200). 구역으로 거른 bins를 수거 순서대로 보아 이 기간에
    잰 값(시간대 줄의 measurement_count 합 ≥ 1)이 있는 첫 수거함. 없으면 수거 순서 1위, bins가 비면 None."""
    if not bins:
        return None
    measured = metrics.measured_bin_ids(db, period)
    return next((line.bin_id for line in bins if line.bin_id in measured), bins[0].bin_id)


def _prev_day(
    db: Session, period: ActivePeriod, zone_id: str | None, over_bins: int, measurement_count: int
) -> dict[str, Any]:
    """전날 같은 시각과의 차이(FR-35, 설계.md 4.9절). 견준 기간은 24시간 앞에 시작한 반영 기간이다.

    over_bins와 measurement_count는 고른 기간의 값이다. 고른 구역이 고른 기간에 없으면 0으로 온다(Q-278, Q-291).
    초과 건수의 차이는 기간 비교와 같은 함수로 낸다(Q-258).
    """
    prev_start = period.period_start - timedelta(hours=24)
    compared = compare_periods(db, period.period_start, prev_start, zone_id)
    prev = compared["compare"]
    if prev is None:
        return {
            "period": None, "over_bins": None, "over_count": None, "measurement_count": None,
            "diff": {"over_bins": None, "over_count": None},
            "blank_reason": {"over_bins": NO_PREV_PERIOD, "over_count": NO_PREV_PERIOD},
        }  # fmt: skip
    # 초과 수거함 수는 최신 상태로 견준다. compare_periods가 견준 기간 줄을 이미 잠갔다.
    prev_period = periods.find(db, prev_start)
    prev_over_bins = metrics.over_bin_count(db, prev_period, zone_id)
    reason = _blank_reason(prev, measurement_count)
    return {
        "period": prev["period"],
        "over_bins": prev_over_bins,
        "over_count": prev["over_count"],
        "measurement_count": prev["measurement_count"],
        "diff": {
            "over_bins": over_bins - prev_over_bins,
            "over_count": compared["diff"]["over_count"] if reason is None else None,
        },
        "blank_reason": {"over_bins": None, "over_count": reason},
    }


def _blank_reason(prev: dict[str, Any], measurement_count: int) -> str | None:
    """초과 건수의 차이를 비우는 까닭. 견준 기간에 구역 줄이 없는 것이 유효 관측 0보다 앞선다(Q-277)."""
    if not prev["has_data"]:
        return NO_PREV_ZONE
    if measurement_count == 0:
        return BOTH_ZERO if prev["measurement_count"] == 0 else BASE_ZERO
    return PREV_ZERO if prev["measurement_count"] == 0 else None


def get_trend(db: Session, period_start: datetime, bin_id: str) -> dict[str, Any]:
    period = periods.find(db, period_start)
    if period is None:
        return NO_RESULT
    row = metrics.find_bin(db, period, bin_id)
    if row is None:  # 최신 상태에 없는 수거함은 화면에 없다(Q-35)
        raise invalid_filter("bin_id", "수거함")
    return {
        **period_head(period),
        "bin": row,
        "threshold_pct": row.threshold_pct,
        "points": metrics.hour_points(db, period, bin_id),
    }


# ---------- 기간 비교 ----------


def _compare_side(db: Session, period: ActivePeriod, zone_id: str | None) -> tuple[dict[str, Any], list[Any]]:
    """한 기간의 초과 건수와 유효 관측. 함께 그 기간 시간대 결과의 구역별 합계(거르기 전)를 준다.

    has_data는 그 기간 시간대 결과에 고른 구역 줄이 있는지다(전체 구역이면 늘 true). 최신 상태에만 있는
    구역은 없는 것이고(Q-152, Q-185), 그때 세 값은 null이며 기간과 올린 시각은 그대로 준다(Q-186, 설계.md 4.3절).
    """
    zones = metrics.zone_counts(db, period)
    picked = zones if zone_id is None else [zone for zone in zones if zone.zone_id == zone_id]
    has_data = zone_id is None or bool(picked)
    total = metrics.totals(picked)
    side = {
        "period": {"start": period.period_start, "end": period.period_end},
        "uploaded_at": period.ordered_at,
        "has_data": has_data,
        "over_count": total.over_count if has_data else None,
        "measurement_count": total.measurement_count if has_data else None,
        "over_rate": total.over_rate if has_data else None,
    }
    return side, zones


def compare_periods(
    db: Session, period_start: datetime, compare_start: datetime, zone_id: str | None
) -> dict[str, Any]:
    """고른 기간 − 비교 기간의 초과 관측 건수(FR-11, Q-12). zone_id가 없으면 전체 구역이다."""
    if period_start == compare_start:
        raise AppError("SAME_PERIOD", field="compare_start")
    period = periods.find(db, period_start)
    if period is None:
        return NO_RESULT
    base, zones = _compare_side(db, period, zone_id)
    # 고른 기간의 구역은 두 결과 가운데 하나라도 있으면 고를 수 있다(Q-148).
    names = metrics.zone_names(zones, metrics.ranked_bins(db, period, zones))
    if zone_id is not None and zone_id not in names:
        raise invalid_filter("zone_id", "구역")
    # 비교 기간에 반영된 결과가 없을 때만 compare가 null이다.
    other = periods.find(db, compare_start)
    compare = None if other is None else _compare_side(db, other, zone_id)[0]
    # 차이는 두 쪽이 모두 있고 둘 다 구역 줄이 있을 때만 준다.
    both = compare is not None and base["has_data"] and compare["has_data"]
    return {
        **period_head(period),
        "zone": None if zone_id is None else {"zone_id": zone_id, "zone_name": names[zone_id]},
        "base": base,
        "compare": compare,
        "diff": {"over_count": base["over_count"] - compare["over_count"]} if both else None,
    }
