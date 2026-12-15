"""숫자 계산(설계.md 3.6절). 비율, 구역 순위, 수거 순서는 여기서만 정한다."""

from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import ActivePeriod, BinHourlyRow, BinLatestRow
from app.services.periods import PERIOD_HOURS

OVER, NORMAL, UNKNOWN = "OVER", "NORMAL", "UNKNOWN"
_STATE_ORDER = {OVER: 0, NORMAL: 1, UNKNOWN: 2}


@dataclass(frozen=True)
class ZoneCount:
    """구역 하나의 시간대 합계"""

    zone_id: str
    zone_name: str
    over_count: int
    measurement_count: int

    @property
    def over_rate(self) -> Decimal | None:
        return over_rate(self.over_count, self.measurement_count)


@dataclass(frozen=True)
class BinLine:
    """수거함 한 줄. 목록과 상세도 이 모양을 쓴다."""

    rank: int  # 수거 순서. 구역을 골라도 전체에서 몇 번째인지다
    bin_id: str
    bin_name: str
    zone_id: str
    zone_name: str
    bin_type: str
    fill_pct: Decimal | None
    threshold_pct: Decimal
    over_by: Decimal | None
    measured_at: datetime | None
    days_ago: int | None
    last_collected_at: datetime | None
    state: str


@dataclass(frozen=True)
class States:
    over: int
    normal: int
    unknown: int
    total: int


@dataclass(frozen=True)
class HourPoint:
    hour_start: datetime
    measurement_count: int
    over_count: int
    avg_fill_pct: Decimal | None


@dataclass(frozen=True)
class Totals:
    """구역 여럿(또는 전체)의 시간대 합계"""

    over_count: int
    measurement_count: int

    @property
    def over_rate(self) -> Decimal | None:
        return over_rate(self.over_count, self.measurement_count)


def over_rate(over_count: int, measurement_count: int) -> Decimal | None:
    """초과 비율(%). 유효 관측이 0이면 None(“계산 불가”). 반올림하지 않는다."""
    if measurement_count == 0:
        return None
    return Decimal(over_count * 100) / Decimal(measurement_count)


def round2(value: Decimal) -> str:
    """소수 둘째 자리 글자. 서버가 반올림한 글자를 줄 때는 늘 이것을 쓴다(설계.md 4.1절).

    화면 `frontend/src/lib/format.ts`의 roundDecimal과 같다: 5부터 올리고(음수는 0에서 먼 쪽으로),
    0이 되면 부호를 떼어 `0.00`이다.
    """
    rounded = value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return format(abs(rounded) if rounded == 0 else rounded, "f")


# ---------- 구역 ----------


def zone_counts(db: Session, period: ActivePeriod) -> list[ZoneCount]:
    """시간대 결과의 구역별 합계. 최신 상태에 빠진 수거함의 값도 넣는다(Q-106). 순서는 구역 차트와 같다."""
    rows = db.execute(
        select(
            BinHourlyRow.zone_id,
            func.min(BinHourlyRow.zone_name),
            func.sum(BinHourlyRow.over_count),
            func.sum(BinHourlyRow.measurement_count),
        )
        .where(
            BinHourlyRow.period_start == period.period_start,
            BinHourlyRow.period_end == period.period_end,
        )
        .group_by(BinHourlyRow.zone_id)
    )
    zones = [ZoneCount(zone_id, name, int(over), int(count)) for zone_id, name, over, count in rows]
    return sorted(zones, key=_chart_order)


def totals(zones: Iterable[ZoneCount]) -> Totals:
    """초과 건수와 유효 관측의 합. 대시보드, 구역 상세, 기간 비교가 모두 이것을 쓴다."""
    zones = list(zones)
    return Totals(
        over_count=sum(zone.over_count for zone in zones),
        measurement_count=sum(zone.measurement_count for zone in zones),
    )


def zone_names(zones: Iterable[ZoneCount], bins: Iterable["BinLine"]) -> dict[str, str]:
    """기간에 있는 구역. 두 결과 가운데 하나라도 있으면 있다."""
    names = {line.zone_id: line.zone_name for line in bins}
    names.update((zone.zone_id, zone.zone_name) for zone in zones)
    return names


def _chart_order(zone: ZoneCount) -> tuple[int, Fraction, str]:
    """초과 건수 큰 순 → 초과 비율 큰 순(계산 불가는 뒤) → 구역 ID"""
    if zone.measurement_count == 0:
        return (-zone.over_count, Fraction(1), zone.zone_id)  # 비율은 0 이하로 바뀌므로 1은 늘 맨 뒤
    return (-zone.over_count, -Fraction(zone.over_count, zone.measurement_count), zone.zone_id)


# ---------- 반복 초과 ----------

# 판정 상태(설계.md 4.9절). OK는 대시보드 맨 위 repeat_state에만 쓴다.
OK, REPEAT, NOT_REPEAT, FEW_PERIODS, FEW_OBS = "OK", "REPEAT", "NOT_REPEAT", "FEW_PERIODS", "FEW_OBS"
REPEAT_MIN_PERIODS = 2  # 판정에 쓸 기간도, 10% 이상이어야 하는 기간도 2개 이상(Q-261, Q-262)
REPEAT_MIN_MEASUREMENTS = 20  # 유효 관측이 이보다 적은 기간은 쓰지 않는다(Q-262)


@dataclass(frozen=True)
class RepeatPeriod:
    """초과 비율이 10% 이상인 기간"""

    start: datetime
    rate: str  # 소수 둘째 자리 글자


@dataclass(frozen=True)
class Repeat:
    state: str
    periods: list[RepeatPeriod]  # 10% 이상인 기간만 오래된 것부터. 판정하지 못하면 비어 있다


@dataclass(frozen=True)
class ZoneLine(ZoneCount):
    """대시보드의 구역 한 줄: 구역 합계와 반복 초과"""

    repeat: Repeat


def repeat_state(period_count: int) -> str:
    """같은 시각 반영 기간 수로 본 판정 상태"""
    return OK if period_count >= REPEAT_MIN_PERIODS else FEW_PERIODS


def judge_repeat(sums: Sequence[tuple[datetime, ZoneCount | None]]) -> Repeat:
    """한 구역의 반복 초과. sums는 오래된 기간부터의 구역 합계이고, 그 기간에 구역 줄이 없으면 None이다."""
    if repeat_state(len(sums)) == FEW_PERIODS:  # FEW_OBS보다 앞선다(Q-270)
        return Repeat(FEW_PERIODS, [])
    usable = [
        (start, zone)
        for start, zone in sums
        if zone is not None and zone.measurement_count >= REPEAT_MIN_MEASUREMENTS
    ]
    if len(usable) < REPEAT_MIN_PERIODS:
        return Repeat(FEW_OBS, [])
    # 10% 이상인지는 반올림하기 전의 값으로 본다. 나누지 않고 정수로 견준다.
    over = [
        RepeatPeriod(start, round2(zone.over_rate))
        for start, zone in usable
        if zone.over_count * 10 >= zone.measurement_count
    ]
    return Repeat(REPEAT if len(over) >= REPEAT_MIN_PERIODS else NOT_REPEAT, over)


# ---------- 수거함 ----------


def days_ago(period_end: datetime, measured_at: datetime | None) -> int | None:
    """기간 끝에서 측정 시각을 뺀 날 수(버림)"""
    return None if measured_at is None else (period_end - measured_at).days


def state_of(row: BinLatestRow) -> str:
    if row.is_over_threshold is None:
        return UNKNOWN
    return OVER if row.is_over_threshold else NORMAL


def ranked_bins(db: Session, period: ActivePeriod, zones: Iterable[ZoneCount]) -> list[BinLine]:
    """모든 수거함을 수거 순서대로. zones에는 전체 구역의 합계를 준다."""
    over_counts = {zone.zone_id: zone.over_count for zone in zones}
    rows = db.scalars(
        select(BinLatestRow).where(
            BinLatestRow.period_start == period.period_start,
            BinLatestRow.period_end == period.period_end,
        )
    ).all()

    def order(row: BinLatestRow) -> tuple[int, int, Decimal, Decimal, str]:
        # 초과 건수가 같은 구역은 같은 순위라서 섞인다(Q-02). 시간대 결과에 없는 구역은 0건이다.
        fill = row.fill_pct
        over_by = Decimal(0) if fill is None else fill - row.threshold_pct
        return (
            _STATE_ORDER[state_of(row)],
            -over_counts.get(row.zone_id, 0),
            -over_by,
            -(fill or Decimal(0)),
            row.bin_id,
        )

    return [
        BinLine(
            rank=rank,
            bin_id=row.bin_id,
            bin_name=row.bin_name,
            zone_id=row.zone_id,
            zone_name=row.zone_name,
            bin_type=row.bin_type,
            fill_pct=row.fill_pct,
            threshold_pct=row.threshold_pct,
            over_by=None if row.fill_pct is None else row.fill_pct - row.threshold_pct,
            measured_at=row.measured_at,
            days_ago=days_ago(period.period_end, row.measured_at),
            last_collected_at=row.last_collected_at,
            state=state_of(row),
        )
        for rank, row in enumerate(sorted(rows, key=order), start=1)
    ]


# 목록의 정렬(설계.md 4.3절). 값이 비면 늘 맨 뒤다. 값이 같으면 수거 순서대로 둔다.
SORT_KEYS: dict[str, Callable[[BinLine], Any]] = {
    "priority": lambda line: line.rank,
    "bin_id": lambda line: line.bin_id,
    "bin_name": lambda line: line.bin_name,
    "zone": lambda line: (line.zone_name, line.zone_id),
    "fill_pct": lambda line: line.fill_pct,
    "over_by": lambda line: line.over_by,
    "measured_at": lambda line: line.measured_at,
    "last_collected_at": lambda line: line.last_collected_at,
}
ORDERS = ("asc", "desc")
STATES = (OVER, NORMAL, UNKNOWN)


def sort_bins(lines: Iterable[BinLine], sort: str = "priority", order: str = "asc") -> list[BinLine]:
    key = SORT_KEYS[sort]
    by_rank = sorted(lines, key=lambda line: line.rank)
    filled = [line for line in by_rank if key(line) is not None]
    empty = [line for line in by_rank if key(line) is None]
    # 파이썬의 정렬은 거꾸로 해도 같은 값끼리의 앞뒤를 지킨다. 그래서 같은 값은 늘 수거 순서대로다.
    return sorted(filled, key=key, reverse=order == "desc") + empty


def over_bin_count(db: Session, period: ActivePeriod, zone_id: str | None) -> int:
    """최신 상태의 초과 수거함 수. zone_id가 없으면 전체 구역이고, 그 구역 수거함이 없으면 0이다."""
    zone_ids = db.scalars(
        select(BinLatestRow.zone_id).where(
            BinLatestRow.period_start == period.period_start,
            BinLatestRow.period_end == period.period_end,
            BinLatestRow.is_over_threshold.is_(True),
        )
    )
    # DB는 끝의 빈칸을 무시하고 견준다. 구역은 여기서 글자까지 본다.
    return sum(1 for found in zone_ids if zone_id in (None, found))


def find_bin(db: Session, period: ActivePeriod, bin_id: str) -> BinLatestRow | None:
    row = db.get(BinLatestRow, (period.period_start, period.period_end, bin_id))
    # DB는 끝의 빈칸을 무시하고 견준다. 글자까지 같은지 다시 본다.
    return row if row is not None and row.bin_id == bin_id else None


def count_states(bins: Iterable[BinLine]) -> States:
    states = [line.state for line in bins]
    return States(
        over=states.count(OVER),
        normal=states.count(NORMAL),
        unknown=states.count(UNKNOWN),
        total=len(states),
    )


def result_version(db: Session, period: ActivePeriod) -> str:
    """지금 결과의 표시: 두 결과의 saved_file_id를 이은 글자(설계.md 4.9절). 한 종류의 줄은 모두 값이 같다.

    내용이 같은 결과를 다시 반영하면 줄을 그대로 두므로 값도 그대로고, 한 종류라도 바뀌면 달라진다(Q-267).
    """
    ids = (
        db.scalar(
            select(func.max(model.saved_file_id)).where(
                model.period_start == period.period_start, model.period_end == period.period_end
            )
        )
        for model in (BinLatestRow, BinHourlyRow)
    )
    return "-".join(str(file_id or 0) for file_id in ids)


def measured_bin_ids(db: Session, period: ActivePeriod) -> set[str]:
    """이 기간 시간대 결과에서 measurement_count 합이 1 이상인 수거함(대시보드 처음 수거함, Q-200)."""
    rows = db.scalars(
        select(BinHourlyRow.bin_id)
        .where(
            BinHourlyRow.period_start == period.period_start,
            BinHourlyRow.period_end == period.period_end,
        )
        .group_by(BinHourlyRow.bin_id)
        .having(func.sum(BinHourlyRow.measurement_count) >= 1)
    )
    return set(rows)


# ---------- 시간대 추이 ----------


def hour_points(db: Session, period: ActivePeriod, bin_id: str) -> list[HourPoint]:
    """늘 12개. 결과 파일에 없는 시간은 0건, 평균 없음이다."""
    rows = db.scalars(
        select(BinHourlyRow).where(
            BinHourlyRow.period_start == period.period_start,
            BinHourlyRow.period_end == period.period_end,
            BinHourlyRow.bin_id == bin_id,
        )
    )
    by_hour = {row.hour_start: row for row in rows}
    points = []
    for index in range(PERIOD_HOURS):
        hour = period.period_start + timedelta(hours=index)
        row = by_hour.get(hour)
        if row is None:
            points.append(HourPoint(hour, 0, 0, None))
        else:
            points.append(HourPoint(hour, row.measurement_count, row.over_count, row.avg_fill_pct))
    return points
