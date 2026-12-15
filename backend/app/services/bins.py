"""구역 상세, 목록, 수거함 상세(설계.md 4.3절). 숫자와 순서는 metrics가 정한다."""

from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import ActivePeriod, InspectionRequest
from app.schemas.common import PAGE_SIZE
from app.services import export_csv, metrics, periods, permissions, queue, repeat_over
from app.services.dashboard import NO_RESULT, filter_errors, period_head
from app.services.sessions import CurrentLogin

ALL_ZONES = "all"  # 구역 상세에서 전체 구역


@dataclass(frozen=True)
class BinFilter:
    """목록의 조건. state·sort·order는 받을 때 이미 확인했다."""

    q: str | None = None
    zone_id: str | None = None
    bin_type: str | None = None
    state: str | None = None
    sort: str = "priority"
    order: str = "asc"


def _ranked(db: Session, period: ActivePeriod) -> tuple[list[metrics.ZoneCount], list[metrics.BinLine]]:
    """구역 합계와 수거 순서. 순서는 늘 전체에서 정한 뒤에 거른다(Q-144)."""
    zones = metrics.zone_counts(db, period)
    return zones, metrics.ranked_bins(db, period, zones)


# ---------- 구역 상세 ----------


def get_zone(db: Session, period_start: datetime, zone_id: str) -> dict[str, Any]:
    period = periods.find(db, period_start)
    if period is None:
        return NO_RESULT
    zones, lines = _ranked(db, period)
    zone_name = repeat = None
    if zone_id != ALL_ZONES:
        names = metrics.zone_names(zones, lines)
        if zone_id not in names:
            raise AppError("NOT_FOUND")
        zone_name = names[zone_id]
        zones = [zone for zone in zones if zone.zone_id == zone_id]
        lines = [line for line in lines if line.zone_id == zone_id]
        repeat = repeat_over.read(db, period).judge(zone_id)  # 전체 구역에는 없다(Q-288)
    total = metrics.totals(zones)
    return {
        **period_head(period),
        "zone_id": zone_id,
        "zone_name": zone_name,
        "over_count": total.over_count,
        "measurement_count": total.measurement_count,
        "over_rate": total.over_rate,
        "bins": lines,
        "repeat": repeat,
    }


# ---------- 목록 ----------


def _matches(line: metrics.BinLine, rule: BinFilter, q: str) -> bool:
    return (
        (not q or q in line.bin_id.casefold() or q in line.bin_name.casefold())
        and rule.zone_id in (None, line.zone_id)
        and rule.bin_type in (None, line.bin_type)
        and rule.state in (None, line.state)
    )


def _found(db: Session, period: ActivePeriod, rule: BinFilter) -> list[metrics.BinLine]:
    """조건에 맞는 모든 줄을 화면 순서대로. 목록과 목록 CSV가 함께 쓴다."""
    zones, lines = _ranked(db, period)
    wrong = []
    if rule.zone_id is not None and rule.zone_id not in metrics.zone_names(zones, lines):
        wrong.append(("zone_id", "구역"))
    if rule.bin_type is not None and rule.bin_type not in {line.bin_type for line in lines}:
        wrong.append(("bin_type", "유형"))
    error = filter_errors(wrong)
    if error is not None:
        raise error
    # 앞뒤 빈칸은 뺀다. 비면 거르지 않는다. 대소문자는 구분하지 않는다(설계 4.3절, Q-153).
    # DB 비교 규칙(utf8mb4_bin)은 그대로 두고 여기서 맞춘다. %·_는 글자 그대로 찾는다.
    q = (rule.q or "").strip().casefold()
    return metrics.sort_bins([line for line in lines if _matches(line, rule, q)], rule.sort, rule.order)


def list_bins(
    db: Session, period_start: datetime, rule: BinFilter, page: int, login: CurrentLogin
) -> dict[str, Any]:
    period = periods.find(db, period_start)
    if period is None:
        return NO_RESULT
    found = _found(db, period, rule)
    first = (page - 1) * PAGE_SIZE
    # “대기 목록에 담기”를 보일지 가리는 칸. 대기 목록을 볼 수 없는 사람에게는 알리지 않는다.
    queued = queue.open_bin_ids(db) if permissions.can(db, login.role, "QUEUE", "READ") else None
    return {
        **period_head(period),
        "result_version": metrics.result_version(db, period),
        "items": [
            {**asdict(line), "queued": None if queued is None else line.bin_id in queued}
            for line in found[first : first + PAGE_SIZE]
        ],
        "total": len(found),
        "page": page,
        "size": PAGE_SIZE,
    }


def export_bins(
    db: Session, period_start: datetime, rule: BinFilter, result_version: str
) -> export_csv.CsvFile | None:
    """목록 CSV(FR-33). 쪽과 상관없이 조건에 맞는 줄 전부. 0줄이면 None.

    기간(404) → 목록을 본 뒤 내용이 바뀌었는지(409) → 구역·유형(400) 순서로 본다(설계.md 4.9절).
    """
    period = periods.find(db, period_start)
    if period is None:
        raise AppError("NOT_FOUND")
    if result_version != metrics.result_version(db, period):
        raise AppError("RESULT_CHANGED")
    found = _found(db, period, rule)
    return export_csv.bins_file(period, found, rule.state) if found else None


# ---------- 수거함 상세 ----------


def _my_request(db: Session, login: CurrentLogin, bin_id: str) -> InspectionRequest | None:
    """그 수거함에 낸 자기 요청 중 가장 나중 것(기간은 가리지 않음). 사용자만 요청을 낸다.
    점검 요청 메뉴를 쓸 수 없으면(`/api/inspections`가 403을 주는 조건과 같음) 비운다(사용자 결정 2026-12-05)."""
    if login.role != "USER" or not permissions.can(db, login.role, "INSPECTIONS", "READ"):
        return None
    found = db.scalars(
        select(InspectionRequest)
        .where(InspectionRequest.user_id == login.user_id, InspectionRequest.bin_id == bin_id)
        .order_by(InspectionRequest.created_at.desc(), InspectionRequest.id.desc())
    )
    # DB는 끝의 빈칸을 무시하고 견준다. 글자까지 같은 것만 쓴다.
    return next((request for request in found if request.bin_id == bin_id), None)


def get_bin(db: Session, period_start: datetime, bin_id: str, login: CurrentLogin) -> dict[str, Any]:
    period = periods.find(db, period_start)
    if period is None:
        return NO_RESULT
    _, lines = _ranked(db, period)
    line = next((line for line in lines if line.bin_id == bin_id), None)
    if line is None:  # 최신 상태에 없는 수거함은 화면에 없다(Q-35)
        raise AppError("NOT_FOUND")
    latest_start = db.scalar(select(func.max(ActivePeriod.period_start)))
    return {
        **period_head(period),
        **asdict(line),
        "points": metrics.hour_points(db, period, bin_id),
        "is_latest_period": period.period_start == latest_start,
        "my_request": _my_request(db, login, bin_id),
    }
