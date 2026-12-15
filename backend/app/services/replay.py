"""지난 자료 재생의 자료 (설계.md 3.6·4.9절, FR-32).

원본을 읽어 거르기, 초과 0/1, 빈 구간만 정한다. 시각 t의 상태는 화면(src/lib/replay.ts)이 정한다.
"""

from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import RawBin, RawBinCollection, RawBinMeasurement

# 재생 범위는 고정이다(Q-238). 끝 시각의 기록은 넣지 않는다.
RANGE_START = datetime(2026, 9, 1, 0, 0, 0)
RANGE_END = datetime(2026, 11, 30, 12, 0, 0)
STEP_MINUTES = 5  # Q-235
GAP = timedelta(hours=6)  # 이만큼 이상 기록이 없으면 빈 구간(Q-266)
_SECOND = timedelta(seconds=1)


def read(db: Session) -> dict[str, Any] | None:
    """재생할 자료. 원본 측정·수거가 모두 0줄이면 None"""
    if not any(db.scalar(select(model.id).limit(1)) for model in (RawBinMeasurement, RawBinCollection)):
        return None

    bins = db.execute(
        select(RawBin.bin_id, RawBin.bin_name, RawBin.zone_id, RawBin.zone_name, RawBin.threshold_pct)
        .order_by(RawBin.zone_id, RawBin.bin_id)
    ).all()  # fmt: skip
    zones: dict[str, dict[str, Any]] = {}
    for row in bins:
        zone = zones.setdefault(row.zone_id, {"zone_id": row.zone_id, "zone_name": row.zone_name, "bins": []})
        zone["bins"].append({"bin_id": row.bin_id, "bin_name": row.bin_name, "threshold_pct": row.threshold_pct})
    thresholds = {row.bin_id: row.threshold_pct for row in bins}

    # 기록이 없는 수거함도 빈 목록으로 준다
    measurements: dict[str, list[tuple[int, Any, int]]] = {bin_id: [] for bin_id in thresholds}
    collections: dict[str, list[int]] = {bin_id: [] for bin_id in thresholds}
    times: set[datetime] = set()

    # 같은 수거함·같은 시각은 큰 값 하나(Q-76). 똑같은 줄이 겹친 것도 여기서 하나가 된다
    measured = RawBinMeasurement
    for bin_id, at, fill_pct in db.execute(
        select(measured.bin_id, measured.measured_at, func.max(measured.fill_pct))
        .where(measured.measured_at < RANGE_END)
        .group_by(measured.bin_id, measured.measured_at)
        .order_by(measured.bin_id, measured.measured_at)
    ):
        measurements[bin_id].append((_seconds(at), fill_pct, int(fill_pct > thresholds[bin_id])))
        times.add(at)

    collected = RawBinCollection
    for bin_id, at in db.execute(
        select(collected.bin_id, collected.collected_at)
        .where(collected.collected_at < RANGE_END)
        .distinct()
        .order_by(collected.bin_id, collected.collected_at)
    ):
        collections[bin_id].append(_seconds(at))
        times.add(at)

    return {
        "range": {"start": RANGE_START, "end": RANGE_END},
        "step_minutes": STEP_MINUTES,
        "base": RANGE_START,
        "zones": list(zones.values()),
        "measurements": measurements,
        "collections": collections,
        "gaps": [{"start": start, "end": end} for start, end in find_gaps(times)],
    }


def _seconds(at: datetime) -> int:
    return (at - RANGE_START) // _SECOND


def find_gaps(times: Iterable[datetime]) -> list[tuple[datetime, datetime]]:
    """측정·수거가 6시간 이상 없는 곳. `times`는 범위 끝보다 앞인 기록의 시각이다.

    범위 처음~첫 기록과 마지막 기록~범위 끝도 본다(Q-280). 범위 앞에 기록이 있으면 그 기록부터 본다.
    범위 처음보다 앞에서 끝난 곳은 빼고, 범위 처음과 같은 시각에 끝난 곳은 넣는다(Q-302).
    """
    points = sorted(times)
    if not points or points[0] >= RANGE_START:
        points.insert(0, RANGE_START)
    points.append(RANGE_END)
    return [
        (start, end)
        for start, end in zip(points, points[1:], strict=False)
        if end - start >= GAP and end >= RANGE_START
    ]
