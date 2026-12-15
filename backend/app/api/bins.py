"""구역 상세, 목록, 수거함 상세(설계.md 4.3절)"""

from typing import Annotated, Any

from fastapi import Depends, Response

from app.api.csv_response import CSV_OR_NO_ROWS, csv_response
from app.core.auth import require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import KstDateTime, PageNumber
from app.schemas.result import (
    BinDetailOut, BinPageOut, NoResultOut, OrderFilter, ResultVersion, SortFilter, StateFilter,
    ZoneDetailOut,
)  # fmt: skip
from app.services import bins
from app.services.sessions import CurrentLogin

router = new_router("/api", "목록과 상세")

CanRead = Annotated[CurrentLogin, Depends(require_permission("BINS", "READ"))]

_COMMON = ("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
_INPUT = ("VALIDATION_ERROR", "INVALID_DATETIME")


@router.get(
    "/zones/{zone_id}",
    response_model=ZoneDetailOut | NoResultOut,
    responses=error_responses(*_INPUT, "NOT_FOUND", *_COMMON),
)
def get_zone(zone_id: str, period_start: KstDateTime, login: CanRead, db: DbSession) -> Any:
    """zone_id가 all이면 전체 구역"""
    return bins.get_zone(db, period_start, zone_id)


@router.get(
    "/bins",
    response_model=BinPageOut | NoResultOut,
    responses=error_responses(*_INPUT, "INVALID_FILTER", *_COMMON),
)
def list_bins(
    period_start: KstDateTime,
    login: CanRead,
    db: DbSession,
    q: str | None = None,
    zone_id: str | None = None,
    bin_type: str | None = None,
    state: StateFilter = None,
    sort: SortFilter = "priority",
    order: OrderFilter = "asc",
    page: PageNumber = 1,
) -> Any:
    rule = bins.BinFilter(q=q, zone_id=zone_id, bin_type=bin_type, state=state, sort=sort, order=order)
    """한 줄의 `queued`: 그 수거함이 대기 목록에 대기 중인지(QUEUE.READ가 없으면 비어 있음)."""
    return bins.list_bins(db, period_start, rule, page, login)


# /bins/{bin_id}보다 먼저 둔다(아니면 export를 수거함 ID로 본다).
@router.get(
    "/bins/export",
    response_class=Response,
    dependencies=[Depends(require_permission("BINS", "READ")), Depends(require_permission("BINS", "DOWNLOAD"))],
    responses={**CSV_OR_NO_ROWS, **error_responses(*_INPUT, "INVALID_FILTER", "NOT_FOUND", "RESULT_CHANGED", *_COMMON)},
)
def export_bins(
    period_start: KstDateTime,
    result_version: ResultVersion,
    db: DbSession,
    q: str | None = None,
    zone_id: str | None = None,
    bin_type: str | None = None,
    state: StateFilter = None,
    sort: SortFilter = "priority",
    order: OrderFilter = "asc",
) -> Response:
    """목록 CSV(FR-33). 조건에 맞는 줄 전부(쪽은 없음). `result_version`은 `/api/bins`에서 받은 값."""
    rule = bins.BinFilter(q=q, zone_id=zone_id, bin_type=bin_type, state=state, sort=sort, order=order)
    return csv_response(bins.export_bins(db, period_start, rule, result_version))


@router.get(
    "/bins/{bin_id}",
    response_model=BinDetailOut | NoResultOut,
    responses=error_responses(*_INPUT, "NOT_FOUND", *_COMMON),
)
def get_bin(bin_id: str, period_start: KstDateTime, login: CanRead, db: DbSession) -> Any:
    return bins.get_bin(db, period_start, bin_id, login)
