"""별도 데이터 관리: 원본 조회(설계.md 4.6절, FR-20). 규칙은 services/raw_browse.py에 있다."""

from typing import Annotated, Any

from fastapi import Depends

from app.core.auth import require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import KstDate, KstDateTime, PageNumber
from app.schemas.raw import (
    FillMax, FillMin, RawBinPage, RawCollectionPage, RawMeasurementPage, ThresholdMax, ThresholdMin,
)  # fmt: skip
from app.services import raw_browse
from app.services.raw_browse import Period
from app.services.sessions import CurrentLogin

router = new_router("/api/admin/raw", "원본 조회")

CanRead = Annotated[CurrentLogin, Depends(require_permission("RAW", "READ"))]

_ERRORS = error_responses(
    "VALIDATION_ERROR", "INVALID_DATETIME", "INVALID_PERIOD", "INVALID_FILTER",
    "UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR",
)  # fmt: skip


@router.get("/bins", response_model=RawBinPage, responses=_ERRORS)
def list_bins(
    login: CanRead,
    db: DbSession,
    date_from: KstDate | None = None,
    date_to: KstDate | None = None,
    bin_id: str | None = None,
    bin_name: str | None = None,
    zone_id: str | None = None,
    zone_name: str | None = None,
    bin_type: str | None = None,
    threshold_min: ThresholdMin = None,
    threshold_max: ThresholdMax = None,
    page: PageNumber = 1,
) -> Any:
    """master.csv. 날짜 조건은 적재일(처음 넣은 시각). 날짜만 뜻하므로 `00:00:00`만 받는다(다르면 400 INVALID_DATETIME)."""
    return raw_browse.list_bins(
        db, Period(date_from, date_to), bin_id=bin_id, bin_name=bin_name, zone_id=zone_id,
        zone_name=zone_name, bin_type=bin_type, threshold_min=threshold_min, threshold_max=threshold_max,
        page=page,
    )  # fmt: skip


@router.get("/measurements", response_model=RawMeasurementPage, responses=_ERRORS)
def list_measurements(
    login: CanRead,
    db: DbSession,
    date_from: KstDateTime | None = None,
    date_to: KstDateTime | None = None,
    measurement_id: str | None = None,
    bin_id: str | None = None,
    fill_min: FillMin = None,
    fill_max: FillMax = None,
    page: PageNumber = 1,
) -> Any:
    """measurements.csv. 날짜 조건은 measured_at"""
    return raw_browse.list_measurements(
        db, Period(date_from, date_to), measurement_id=measurement_id, bin_id=bin_id,
        fill_min=fill_min, fill_max=fill_max, page=page,
    )  # fmt: skip


@router.get("/collections", response_model=RawCollectionPage, responses=_ERRORS)
def list_collections(
    login: CanRead,
    db: DbSession,
    date_from: KstDateTime | None = None,
    date_to: KstDateTime | None = None,
    collection_id: str | None = None,
    bin_id: str | None = None,
    page: PageNumber = 1,
) -> Any:
    """collections.csv. 날짜 조건은 collected_at"""
    return raw_browse.list_collections(
        db, Period(date_from, date_to), collection_id=collection_id, bin_id=bin_id, page=page
    )
