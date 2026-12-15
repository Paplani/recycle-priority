"""결과를 읽는 주소의 출력(설계.md 4.1·4.3절)"""

from collections.abc import Callable, Iterable
from typing import Annotated, Any, Literal

from fastapi import Query
from pydantic import BaseModel, BeforeValidator, ConfigDict

from app.core.error_codes import ERRORS, MSG_MISSING
from app.core.errors import input_error
from app.schemas.common import PAGE_SIZE, DecimalText, KstDateTime
from app.services.metrics import ORDERS, SORT_KEYS, STATES


class OutModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class NoResultOut(BaseModel):
    result_state: Literal["NO_RESULT"]


class PeriodOut(OutModel):
    start: KstDateTime
    end: KstDateTime


class PeriodItem(PeriodOut):
    uploaded_at: KstDateTime


class ResultHead(OutModel):
    result_state: Literal["OK"]
    period: PeriodOut
    uploaded_at: KstDateTime


class ZoneRef(OutModel):
    zone_id: str
    zone_name: str


class BinRef(OutModel):
    bin_id: str
    bin_name: str


class ZoneCountOut(ZoneRef):
    over_count: int
    measurement_count: int
    over_rate: DecimalText | None


class RepeatPeriodOut(OutModel):
    start: KstDateTime
    rate: str  # 초과 비율. 소수 둘째 자리로 반올림한 글자("11.11")


class RepeatOut(OutModel):
    """반복 초과(설계.md 4.9절)"""

    state: Literal["REPEAT", "NOT_REPEAT", "FEW_PERIODS", "FEW_OBS"]
    periods: list[RepeatPeriodOut]  # 10% 이상인 기간만 오래된 것부터


class ZoneLineOut(ZoneCountOut):
    repeat: RepeatOut


class BinLineOut(OutModel):
    """수거함 한 줄"""

    rank: int
    bin_id: str
    bin_name: str
    zone_id: str
    zone_name: str
    bin_type: str
    fill_pct: DecimalText | None
    threshold_pct: DecimalText
    over_by: DecimalText | None
    measured_at: KstDateTime | None
    days_ago: int | None
    last_collected_at: KstDateTime | None
    state: Literal["OVER", "NORMAL", "UNKNOWN"]


class KpiOut(OutModel):
    over_bins: int
    over_count: int


class StatesOut(OutModel):
    over: int
    normal: int
    unknown: int
    total: int


class HourPointOut(OutModel):
    hour_start: KstDateTime
    measurement_count: int
    over_count: int
    avg_fill_pct: DecimalText | None


class ZonesOut(ResultHead):
    zones: list[ZoneRef]


class PrevDayDiffOut(OutModel):
    over_bins: int | None  # 고른 기간 − 견준 기간
    over_count: int | None


class PrevDayBlankOut(OutModel):
    """차이를 비운 까닭. 차이가 있으면 비어 있다."""

    over_bins: Literal["NO_PREV_PERIOD"] | None
    over_count: Literal["NO_PREV_PERIOD", "NO_PREV_ZONE", "BASE_ZERO", "PREV_ZERO", "BOTH_ZERO"] | None


class PrevDayOut(OutModel):
    """전날 같은 시각과의 차이(설계.md 4.9절). 기간과 세 숫자는 견준 기간 쪽이다."""

    period: PeriodOut | None  # 견준 기간이 반영되지 않았으면 비어 있다(아래 셋도 같다)
    over_bins: int | None
    over_count: int | None  # 고른 구역이 견준 기간 시간대 결과에 없어도 비어 있다(아래도 같다)
    measurement_count: int | None
    diff: PrevDayDiffOut
    blank_reason: PrevDayBlankOut


class DashboardOut(ResultHead):
    kpi: KpiOut
    measurement_count: int
    over_rate: DecimalText | None
    states: StatesOut
    zones: list[ZoneLineOut]
    recommended: list[BinLineOut]
    bins: list[BinRef]
    default_bin_id: str | None
    prev_day: PrevDayOut
    repeat_state: Literal["OK", "FEW_PERIODS"]  # FEW_PERIODS: 같은 시각 반영 기간이 2개 미만


class TrendOut(ResultHead):
    bin: BinRef
    threshold_pct: DecimalText
    points: list[HourPointOut]


# ---------- 기간 비교 ----------


class TotalsOut(OutModel):
    over_count: int
    measurement_count: int
    over_rate: DecimalText | None


class CompareSideOut(OutModel):
    period: PeriodOut
    uploaded_at: KstDateTime
    has_data: bool  # 그 기간 시간대 결과에 고른 구역 줄이 있는지(전체 구역이면 true)
    over_count: int | None  # has_data가 false면 null(아래 둘도 같다)
    measurement_count: int | None
    over_rate: DecimalText | None


class DiffOut(OutModel):
    over_count: int  # 고른 기간 − 비교 기간


class CompareOut(ResultHead):
    zone: ZoneRef | None  # 없으면 전체 구역
    base: CompareSideOut
    compare: CompareSideOut | None  # 비교 기간에 반영된 결과가 없을 때만 비어 있다
    diff: DiffOut | None  # 두 쪽이 모두 있고 둘 다 has_data일 때만


# ---------- 구역 상세, 목록, 수거함 상세 ----------


class ZoneDetailOut(ResultHead, TotalsOut):
    zone_id: str  # 전체 구역이면 "all"
    zone_name: str | None  # 전체 구역이면 비어 있다
    bins: list[BinLineOut]  # 수거 순서대로
    repeat: RepeatOut | None  # 전체 구역이면 비어 있다


class BinListLineOut(BinLineOut):
    """목록의 한 줄. 대기 목록 조회 권한(QUEUE.READ)이 있으면 이미 대기 중인지 알려 준다. 없으면 비어 있다."""

    queued: bool | None


class BinPageOut(ResultHead):
    result_version: str  # 지금 결과의 표시. 내용이 바뀌어 다시 반영되면 달라진다. CSV를 받을 때 그대로 보낸다
    items: list[BinListLineOut]
    total: int
    page: int
    size: int = PAGE_SIZE


class MyRequestOut(OutModel):
    id: int
    status: str
    result: str | None
    reason: str  # 요청할 때 쓴 사유
    handle_reason: str | None  # 처리 이유
    created_at: KstDateTime
    handled_at: KstDateTime | None


class BinDetailOut(ResultHead, BinLineOut):
    points: list[HourPointOut]
    is_latest_period: bool
    my_request: MyRequestOut | None  # 사용자가 아니거나 낸 요청이 없으면 비어 있다


def _one_of(item: str, allowed: Iterable[str]) -> Callable[[Any], Any]:
    allowed = tuple(allowed)

    def check(value: Any) -> Any:
        if value is None or value in allowed:
            return value
        raise input_error(ERRORS["INVALID_FILTER"].message.format(item=item), "INVALID_FILTER")

    return check


# 목록의 조건. 정한 값이 아니면 400 INVALID_FILTER와 field(설계.md 4.3절)
StateFilter = Annotated[str | None, BeforeValidator(_one_of("상태", STATES)), Query()]
SortFilter = Annotated[str, BeforeValidator(_one_of("정렬", SORT_KEYS)), Query()]
OrderFilter = Annotated[str, BeforeValidator(_one_of("정렬 방향", ORDERS)), Query()]


def _check_version(value: Any) -> Any:
    if not value:  # 빈 글자도 빠진 것으로 본다
        raise input_error(MSG_MISSING)
    return value


# 목록에서 받은 result_version. 모양은 보지 않고 지금 값과 같은지만 본다(다르면 409 RESULT_CHANGED)
ResultVersion = Annotated[str, BeforeValidator(_check_version), Query()]
