"""권한·메뉴 관리: 권한 표, 메뉴, 위임, 바꾼 기록(설계.md 4.5절)"""

from typing import Annotated, Any

from fastapi import Depends, Path

from app.core.auth import require_permission, require_superadmin
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.admin import (
    DelegationIn, DelegationOut, DelegationPage, KindFilter, MenuIn, MenuOut, PermissionChangesIn,
    PermissionLogPage, PermissionTableOut, RoleFilter,
)  # fmt: skip
from app.schemas.common import NoFields, PageNumber
from app.services import permission_admin
from app.services.sessions import CurrentLogin

router = new_router("/api/admin", "권한·메뉴 관리")

CanRead = Annotated[CurrentLogin, Depends(require_permission("PERMISSIONS", "READ"))]
CanUpdate = Annotated[CurrentLogin, Depends(require_permission("PERMISSIONS", "UPDATE"))]
SuperOnly = Annotated[CurrentLogin, Depends(require_superadmin("PERMISSIONS"))]

_READ = ("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
_SAVE = ("VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "FORBIDDEN", "INTERNAL_ERROR")


@router.get("/permissions", response_model=PermissionTableOut, responses=error_responses(*_READ))
def get_permissions(login: CanRead, db: DbSession) -> Any:
    """역할 × 메뉴 × 기능 표와 내가 바꿀 수 있는 칸"""
    return permission_admin.table(db, login)


@router.put("/permissions", response_model=PermissionTableOut, responses=error_responses(*_SAVE))
def change_permissions(body: PermissionChangesIn, login: CanUpdate, db: DbSession) -> Any:
    """하나라도 바꿀 수 없으면 모두 저장하지 않고 403"""
    return permission_admin.change_permissions(db, login, body.changes)


@router.get("/menus", response_model=list[MenuOut], responses=error_responses(*_READ))
def get_menus(login: CanRead, db: DbSession) -> Any:
    return permission_admin.list_menus(db)


@router.put("/menus", response_model=list[MenuOut], responses=error_responses(*_SAVE, "MENU_REQUIRED"))
def change_menus(body: list[MenuIn], login: SuperOnly, db: DbSession) -> Any:
    """최고관리자만. 보낸 메뉴의 이름·순서·켜짐을 바꾼다."""
    return permission_admin.change_menus(db, login, body)


@router.get(
    "/delegations",
    response_model=DelegationPage,
    responses=error_responses("VALIDATION_ERROR", "INVALID_FILTER", *_READ),
)
def list_delegations(login: CanRead, db: DbSession, page: PageNumber = 1) -> Any:
    return permission_admin.list_delegations(db, login, page)


@router.post(
    "/delegations", status_code=201, response_model=DelegationOut, responses=error_responses(*_SAVE, "NOT_FOUND")
)
def add_delegation(body: DelegationIn, login: CanUpdate, db: DbSession) -> Any:
    """이미 켜진 같은 위임이면 그대로 준다"""
    return permission_admin.add_delegation(
        db, login, grantee_id=body.grantee_id, target_role=body.target_role, menu_code=body.menu, action=body.action
    )


@router.delete("/delegations/{delegation_id}", status_code=204, responses=error_responses(*_SAVE, "NOT_FOUND"))
def revoke_delegation(
    delegation_id: Annotated[int, Path(ge=1, le=2**63 - 1)], login: CanUpdate, db: DbSession, body: NoFields = None
) -> None:
    permission_admin.revoke_delegation(db, login, delegation_id)


@router.get(
    "/permission-logs",
    response_model=PermissionLogPage,
    responses=error_responses("VALIDATION_ERROR", "INVALID_FILTER", *_READ),
)
def list_logs(
    login: CanRead, db: DbSession, kind: KindFilter = None, role: RoleFilter = None, page: PageNumber = 1
) -> Any:
    return permission_admin.list_logs(db, kind, role, page)
