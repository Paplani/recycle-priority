"""조회 조건 저장(설계.md 4.7절, FR-25). 목록 화면 안에서 쓴다. 자기 것만 보고 지운다."""

from typing import Annotated, Any

from fastapi import Depends, Path

from app.core.auth import require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import NoFields
from app.schemas.preset import PresetIn, PresetListOut, PresetOut
from app.services import presets
from app.services.sessions import CurrentLogin

router = new_router("/api/presets", "조회 조건 저장")

CanRead = Annotated[CurrentLogin, Depends(require_permission("PRESETS", "READ"))]
CanCreate = Annotated[CurrentLogin, Depends(require_permission("PRESETS", "CREATE"))]
PresetId = Annotated[int, Path(ge=1, le=2**63 - 1)]

_SAVE = ("VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "FORBIDDEN", "INTERNAL_ERROR")


@router.get("", response_model=PresetListOut, responses=error_responses("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR"))
def list_presets(login: CanRead, db: DbSession) -> Any:
    """자기 것만. 저장한 순서대로."""
    return presets.list_mine(db, login)


@router.post(
    "",
    status_code=201,
    response_model=PresetOut,
    responses=error_responses(*_SAVE, "INVALID_FILTER", "PRESET_LIMIT", "DUPLICATE_PRESET"),
)
def create_preset(body: PresetIn, login: CanCreate, db: DbSession) -> Any:
    """이름은 1~30자(앞뒤 빈칸을 뺌). 상태·정렬·정렬 방향이 정한 값이 아니거나, 반영된 결과에 없는 구역·유형이면
    400 INVALID_FILTER(`field`). 같은 이름은 409 DUPLICATE_PRESET, 11개째는 409 PRESET_LIMIT."""
    return presets.create(db, login, body)


@router.delete("/{preset_id}", status_code=204, responses=error_responses(*_SAVE, "NOT_FOUND"))
def delete_preset(preset_id: PresetId, login: CanCreate, db: DbSession, body: NoFields = None) -> None:
    """남의 것은 403, 없으면 404."""
    presets.delete(db, login, preset_id)
