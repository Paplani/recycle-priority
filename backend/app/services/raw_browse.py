"""원본 조회(설계.md 4.6절, FR-20). 원본 표만 읽는다. 대시보드 숫자와는 따로 움직인다.

- 날짜는 `date_from` 이상, `date_to` 미만(Q-16). 수거함은 적재일(`raw_files.first_loaded_at`)로 찾는다.
- ID·유형은 똑같은 것, 이름은 일부, 숫자는 최소 이상·최대 이하. 없는 값은 오류가 아니라 0건(Q-163).
- 글자 조건은 앞뒤 빈칸을 빼고, 비면 거르지 않는다. 이름은 대소문자를 구분하지 않고(Q-153과 같게),
  ID·유형은 대소문자까지 똑같아야 한다(Q-166).
- 순서: 측정은 `measured_at`, 수거는 `collected_at`의 최근 것부터이고 같으면 파일의 줄 순서(`file_id`, `row_no`).
  수거함은 시각 칸이 없어 파일의 줄 순서(설계.md 4.6절, 2026-12-09 사용자 결정 Q-199, 사용자 입장 QA P-28).
  시각 칸에는 따로 인덱스가 있다(measured_at, collected_at). 한 쪽 20줄.
"""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.core.error_codes import ERRORS
from app.core.errors import AppError
from app.models import RawBin, RawBinCollection, RawBinMeasurement, RawFile
from app.schemas.common import PAGE_SIZE


@dataclass(frozen=True)
class Period:
    date_from: datetime | None = None
    date_to: datetime | None = None


def _check(period: Period, ranges: list[tuple[str, str, Decimal | None, Decimal | None]]) -> None:
    """칸 하나로는 알 수 없는 오류. 시작 ≥ 끝이면 INVALID_PERIOD, 최소 > 최대면 INVALID_FILTER.
    둘 이상이면 칸 목록을 단 VALIDATION_ERROR(설계.md 4.1절, Q-112)."""
    wrong: list[tuple[str, str, str]] = []  # (코드, 칸, 문구)
    if period.date_from is not None and period.date_to is not None and period.date_from >= period.date_to:
        wrong.append(("INVALID_PERIOD", "date_from", ERRORS["INVALID_PERIOD"].message))
    for field, item, low, high in ranges:
        if low is not None and high is not None and low > high:
            wrong.append(("INVALID_FILTER", field, ERRORS["INVALID_FILTER"].message.format(item=item)))
    if not wrong:
        return
    code, field, message = wrong[0]
    if len(wrong) == 1:
        raise AppError(code, message=message, field=field)
    lines = [{"field": f, "message": m} for _, f, m in wrong]
    raise AppError("VALIDATION_ERROR", message=message, field=field, errors=lines)


def _text(value: str | None) -> str | None:
    """글자 조건. 앞뒤 빈칸을 빼고, 비면 조건이 아니다(Q-166)."""
    text = (value or "").strip()
    return text or None


def _same(column, value: str | None) -> list[Any]:
    """ID·유형. 표의 비교 규칙(utf8mb4_bin) 그대로라 대소문자까지 똑같아야 한다."""
    text = _text(value)
    return [] if text is None else [column == text]


def _contains(column, value: str | None) -> list[Any]:
    """이름의 일부. 대소문자를 구분하지 않는다(Q-166, 회원 목록 검색과 같게 양쪽을 소문자로).
    %와 _와 \\는 글자 그대로 찾는다."""
    text = _text(value)
    if text is None:
        return []
    escaped = text.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return [func.lower(column).like(f"%{escaped}%", escape="\\")]


def _when(column, period: Period) -> list[Any]:
    conditions = []
    if period.date_from is not None:
        conditions.append(column >= period.date_from)
    if period.date_to is not None:
        conditions.append(column < period.date_to)
    return conditions


def _page(db: Session, query: Select, model, page: int, newest_first=None) -> tuple[int, list[Any]]:
    """건수와 그 쪽의 줄. 건수는 같은 FROM·조건으로 센다.
    newest_first(시각 칸)를 주면 그 시각의 최근 것부터, 같으면 파일의 줄 순서다(Q-199)."""
    total = db.scalar(query.with_only_columns(func.count(), maintain_column_froms=True)) or 0
    order = [model.file_id, model.row_no, model.id]
    if newest_first is not None:
        order.insert(0, newest_first.desc())
    rows = db.execute(query.order_by(*order).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE)).all()
    return total, rows


def _out(total: int, items: list[Any], page: int) -> dict[str, Any]:
    return {"items": items, "total": total, "page": page, "size": PAGE_SIZE}


def list_bins(
    db: Session,
    period: Period,
    *,
    bin_id: str | None = None,
    bin_name: str | None = None,
    zone_id: str | None = None,
    zone_name: str | None = None,
    bin_type: str | None = None,
    threshold_min: Decimal | None = None,
    threshold_max: Decimal | None = None,
    page: int = 1,
) -> dict[str, Any]:
    _check(period, [("threshold_min", "경보 기준 범위", threshold_min, threshold_max)])
    conditions = _when(RawFile.first_loaded_at, period)
    for column, value in ((RawBin.bin_id, bin_id), (RawBin.zone_id, zone_id), (RawBin.bin_type, bin_type)):
        conditions += _same(column, value)
    for column, value in ((RawBin.bin_name, bin_name), (RawBin.zone_name, zone_name)):
        conditions += _contains(column, value)
    if threshold_min is not None:
        conditions.append(RawBin.threshold_pct >= threshold_min)
    if threshold_max is not None:
        conditions.append(RawBin.threshold_pct <= threshold_max)
    query = select(RawBin, RawFile.first_loaded_at).join(RawFile, RawFile.id == RawBin.file_id).where(*conditions)
    total, rows = _page(db, query, RawBin, page)
    items = [
        {**{name: getattr(row, name) for name in _BIN_FIELDS}, "first_loaded_at": first_loaded_at}
        for row, first_loaded_at in rows
    ]
    return _out(total, items, page)


_BIN_FIELDS = ("bin_id", "bin_name", "zone_id", "zone_name", "bin_type", "threshold_pct", "file_id", "row_no", "loaded_at")


def list_measurements(
    db: Session,
    period: Period,
    *,
    measurement_id: str | None = None,
    bin_id: str | None = None,
    fill_min: Decimal | None = None,
    fill_max: Decimal | None = None,
    page: int = 1,
) -> dict[str, Any]:
    _check(period, [("fill_min", "적재율 범위", fill_min, fill_max)])
    model = RawBinMeasurement
    conditions = _when(model.measured_at, period)
    for column, value in ((model.measurement_id, measurement_id), (model.bin_id, bin_id)):
        conditions += _same(column, value)
    if fill_min is not None:
        conditions.append(model.fill_pct >= fill_min)
    if fill_max is not None:
        conditions.append(model.fill_pct <= fill_max)
    total, rows = _page(db, select(model).where(*conditions), model, page, newest_first=model.measured_at)
    return _out(total, [row for (row,) in rows], page)


def list_collections(
    db: Session,
    period: Period,
    *,
    collection_id: str | None = None,
    bin_id: str | None = None,
    page: int = 1,
) -> dict[str, Any]:
    _check(period, [])
    model = RawBinCollection
    conditions = _when(model.collected_at, period)
    for column, value in ((model.collection_id, collection_id), (model.bin_id, bin_id)):
        conditions += _same(column, value)
    total, rows = _page(db, select(model).where(*conditions), model, page, newest_first=model.collected_at)
    return _out(total, [row for (row,) in rows], page)
