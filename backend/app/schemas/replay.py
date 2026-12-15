"""지난 자료 재생의 출력(설계.md 4.9절, FR-32)"""

from typing import Literal

from pydantic import BaseModel

from app.schemas.common import DecimalText, KstDateTime


class ReplayRange(BaseModel):
    start: KstDateTime
    end: KstDateTime


class ReplayBin(BaseModel):
    bin_id: str
    bin_name: str
    threshold_pct: DecimalText


class ReplayZone(BaseModel):
    zone_id: str
    zone_name: str
    bins: list[ReplayBin]


class ReplayOut(BaseModel):
    """측정·수거의 시각은 `base`부터 센 초다. `base`보다 앞이면 음수다(Q-297)."""

    has_raw: Literal[True] = True
    range: ReplayRange
    step_minutes: int
    base: KstDateTime
    zones: list[ReplayZone]
    measurements: dict[str, list[tuple[int, DecimalText, Literal[0, 1]]]]  # [초, 적재율, 초과]
    collections: dict[str, list[int]]
    gaps: list[ReplayRange]


class NoRawOut(BaseModel):
    """원본 측정·수거가 모두 0줄일 때"""

    has_raw: Literal[False] = False
