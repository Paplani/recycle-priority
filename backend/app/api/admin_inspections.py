"""조치 요청 관리(설계.md 4.4절, FR-14). 관리자가 점검 요청을 검토하고 완료나 보류로 끝낸다."""

from typing import Annotated, Any

from fastapi import Depends, Path

from app.core.auth import require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import PageNumber
from app.schemas.inspection import (
    AdminInspectionOut,
    AdminInspectionPage,
    HandleIn,
    ReceivedCountOut,
    RequestStatusFilter,
)
from app.services import inspections
from app.services.sessions import CurrentLogin

router = new_router("/api/admin/inspections", "조치 요청 관리")

CanRead = Annotated[CurrentLogin, Depends(require_permission("ACTIONS", "READ"))]
CanUpdate = Annotated[CurrentLogin, Depends(require_permission("ACTIONS", "UPDATE"))]
RequestId = Annotated[int, Path(ge=1, le=2**63 - 1)]

_READ = ("VALIDATION_ERROR", "UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")


@router.get("", response_model=AdminInspectionPage, responses=error_responses("INVALID_FILTER", *_READ))
def list_requests(
    login: CanRead,
    db: DbSession,
    q: str | None = None,
    status: RequestStatusFilter = None,
    page: PageNumber = 1,
) -> Any:
    """모든 요청(취소된 것도). 최근 것부터 20줄. q는 수거함 ID·이름의 일부(대소문자 구분 없음)."""
    return inspections.list_all(db, q, status, page)


@router.get(
    "/count", response_model=ReceivedCountOut, responses=error_responses("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
)
def count_received(login: CanRead, db: DbSession) -> Any:
    """할 일 수(FR-34): 접수 상태인 요청 수. 정확한 수를 준다. `/{request_id}`보다 먼저 둔다."""
    return {"received": inspections.count_received(db)}


@router.get("/{request_id}", response_model=AdminInspectionOut, responses=error_responses("NOT_FOUND", *_READ))
def get_request(request_id: RequestId, login: CanRead, db: DbSession) -> Any:
    """요청할 때 값(`requested`), 지금 값(`current`, 가장 최근 기간), 처리 기록(`logs`)."""
    return inspections.get_one(db, request_id)


@router.patch(
    "/{request_id}",
    response_model=AdminInspectionOut,
    responses=error_responses(
        "VALIDATION_ERROR", "REASON_REQUIRED", "RESULT_REQUIRED", "RESULT_MISMATCH", "UNAUTHENTICATED",
        "CSRF_INVALID", "FORBIDDEN", "NOT_FOUND", "VERSION_CONFLICT", "STATUS_NOT_ALLOWED", "INTERNAL_ERROR",
    ),  # fmt: skip
)
def handle_request(request_id: RequestId, body: HandleIn, login: CanUpdate, db: DbSession) -> Any:
    """접수 → 검토 중, 검토 중 → 완료(수거 필요·현장 확인 필요) 또는 보류(보류 중). 완료·보류는 이유가 있어야 한다.
    version을 먼저 보고(409 VERSION_CONFLICT), 다음에 상태(409 STATUS_NOT_ALLOWED). 두 409에는 `current`가 있다."""
    return inspections.handle(db, login, request_id, body.version, body.status, body.result, body.reason)
