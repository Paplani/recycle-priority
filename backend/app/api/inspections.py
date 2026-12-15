"""점검 요청과 내 점검 요청(설계.md 4.4절, FR-13). 사용자만 한다(Q-95): 관리자에게는 INSPECTIONS 권한 줄이 없다."""

from typing import Annotated, Any

from fastapi import Depends, Path

from app.core.auth import require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import PageNumber
from app.schemas.inspection import CancelIn, InspectionIn, InspectionItemOut, InspectionPage, RequestStatusFilter
from app.services import inspections
from app.services.sessions import CurrentLogin

router = new_router("/api/inspections", "점검 요청")

CanRead = Annotated[CurrentLogin, Depends(require_permission("INSPECTIONS", "READ"))]
# 취소도 “등록” 권한으로 본다(Q-105)
CanCreate = Annotated[CurrentLogin, Depends(require_permission("INSPECTIONS", "CREATE"))]
RequestId = Annotated[int, Path(ge=1, le=2**63 - 1)]

_READ = ("VALIDATION_ERROR", "UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
_SAVE = ("VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "FORBIDDEN", "INTERNAL_ERROR")


@router.post(
    "",
    status_code=201,
    response_model=InspectionItemOut,
    responses=error_responses(
        *_SAVE, "REASON_REQUIRED", "INVALID_DATETIME", "NOT_FOUND", "DUPLICATE_REQUEST", "NEWER_RESULT"
    ),
)
def create_inspection(body: InspectionIn, login: CanCreate, db: DbSession) -> Any:
    """가장 최근 기간의 수거함에만. 요청할 때 값은 서버가 그 기간의 최신 상태에서 읽는다.
    지난 기간이면 409 NEWER_RESULT, 같은 수거함에 접수·검토 중인 자기 요청이 있으면 409 DUPLICATE_REQUEST(`current`)."""
    return inspections.create(db, login, body.bin_id, body.period_start, body.reason)


@router.get("", response_model=InspectionPage, responses=error_responses("INVALID_FILTER", *_READ))
def list_inspections(
    login: CanRead, db: DbSession, status: RequestStatusFilter = None, page: PageNumber = 1
) -> Any:
    """자기 것만. 최근 것부터 20줄."""
    return inspections.list_mine(db, login, status, page)


@router.get(
    "/{request_id}", response_model=InspectionItemOut, responses=error_responses("NOT_FOUND", *_READ)
)
def get_inspection(request_id: RequestId, login: CanRead, db: DbSession) -> Any:
    """남의 요청은 403."""
    return inspections.get_mine(db, login, request_id)


@router.post(
    "/{request_id}/cancel",
    response_model=InspectionItemOut,
    responses=error_responses(*_SAVE, "NOT_FOUND", "STATUS_NOT_ALLOWED", "VERSION_CONFLICT"),
)
def cancel_inspection(request_id: RequestId, body: CancelIn, login: CanCreate, db: DbSession) -> Any:
    """접수일 때만(Q-83). 남의 요청은 403. 상태를 먼저 보고(409 STATUS_NOT_ALLOWED), 다음에 version(409 VERSION_CONFLICT).
    두 409에는 `current`(지금 상태)가 있다."""
    return inspections.cancel(db, login, request_id, body.version)
