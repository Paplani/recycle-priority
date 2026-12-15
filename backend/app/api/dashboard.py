"""기간, 구역 목록, 대시보드(설계.md 4.3절)"""

from typing import Annotated, Any

from fastapi import Depends, Query

from app.core.auth import require_any_permission, require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import KstDateTime
from app.schemas.result import CompareOut, DashboardOut, NoResultOut, PeriodItem, TrendOut, ZonesOut
from app.services import dashboard

router = new_router("/api", "대시보드")

_can_read_dashboard = Depends(require_permission("DASHBOARD", "READ"))
_can_read_results = Depends(require_any_permission(("DASHBOARD", "READ"), ("BINS", "READ")))

# 1이면 저절로 하는 새로고침이다. 로그인 시간을 늘리지 않는 일은 core/auth.py가 한다.
Auto = Annotated[str | None, Query(description="1이면 로그인 시간을 늘리지 않는다")]

_COMMON = ("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
_INPUT = ("VALIDATION_ERROR", "INVALID_DATETIME")


@router.get(
    "/periods",
    response_model=list[PeriodItem],
    dependencies=[_can_read_results],
    responses=error_responses(*_COMMON),
)
def list_periods(db: DbSession) -> Any:
    return dashboard.list_periods(db)


@router.get(
    "/zones",
    response_model=ZonesOut | NoResultOut,
    dependencies=[_can_read_results],
    responses=error_responses(*_INPUT, *_COMMON),
)
def list_zones(period_start: KstDateTime, db: DbSession) -> Any:
    return dashboard.list_zones(db, period_start)


@router.get(
    "/dashboard",
    response_model=DashboardOut | NoResultOut,
    dependencies=[_can_read_dashboard],
    responses=error_responses(*_INPUT, "INVALID_FILTER", *_COMMON),
)
def get_dashboard(
    period_start: KstDateTime, db: DbSession, zone_id: str | None = None, auto: Auto = None
) -> Any:
    return dashboard.get_dashboard(db, period_start, zone_id)


@router.get(
    "/dashboard/trend",
    response_model=TrendOut | NoResultOut,
    dependencies=[_can_read_dashboard],
    responses=error_responses(*_INPUT, "INVALID_FILTER", *_COMMON),
)
def get_trend(period_start: KstDateTime, bin_id: str, db: DbSession, auto: Auto = None) -> Any:
    return dashboard.get_trend(db, period_start, bin_id)


@router.get(
    "/dashboard/compare",
    response_model=CompareOut | NoResultOut,
    dependencies=[_can_read_dashboard],
    responses=error_responses(*_INPUT, "INVALID_FILTER", "SAME_PERIOD", *_COMMON),
)
def compare_periods(
    period_start: KstDateTime, compare_start: KstDateTime, db: DbSession, zone_id: str | None = None
) -> Any:
    """고른 기간(period_start) − 비교 기간(compare_start)의 초과 관측 건수. zone_id가 없으면 전체 구역"""
    return dashboard.compare_periods(db, period_start, compare_start, zone_id)
