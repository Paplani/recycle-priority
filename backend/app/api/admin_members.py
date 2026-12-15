"""회원 관리(설계.md 4.5절). 위임과 역할 높낮이는 services/authority.py가 본다."""

from typing import Annotated, Any

from fastapi import Depends, Path

from app.core.auth import require_permission, require_superadmin
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.admin import (
    MemberLogPage, MemberOut, MemberPage, NewPasswordIn, RoleFilter, RoleIn, StatusFilter, StatusIn,
)  # fmt: skip
from app.schemas.common import NoFields, PageNumber
from app.schemas.member import ProfileIn, SignupIn
from app.services import member_admin
from app.services.sessions import CurrentLogin

router = new_router("/api/admin/members", "회원 관리")

CanRead = Annotated[CurrentLogin, Depends(require_permission("MEMBERS", "READ"))]
CanCreate = Annotated[CurrentLogin, Depends(require_permission("MEMBERS", "CREATE"))]
CanUpdate = Annotated[CurrentLogin, Depends(require_permission("MEMBERS", "UPDATE"))]
CanStatus = Annotated[CurrentLogin, Depends(require_permission("MEMBERS", "STATUS"))]
SuperOnly = Annotated[CurrentLogin, Depends(require_superadmin("MEMBERS"))]
MemberId = Annotated[int, Path(ge=1, le=2**63 - 1)]

_READ = ("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
_SAVE = ("VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "FORBIDDEN", "INTERNAL_ERROR")


@router.get("", response_model=MemberPage, responses=error_responses("VALIDATION_ERROR", "INVALID_FILTER", *_READ))
def list_members(
    login: CanRead,
    db: DbSession,
    q: str | None = None,
    role: RoleFilter = None,
    status: StatusFilter = None,
    page: PageNumber = 1,
) -> Any:
    return member_admin.list_members(db, login, q, role, status, page)


@router.get(
    "/{member_id}", response_model=MemberOut, responses=error_responses("VALIDATION_ERROR", "NOT_FOUND", *_READ)
)
def get_member(member_id: MemberId, login: CanRead, db: DbSession) -> Any:
    return member_admin.get_member(db, login, member_id)


@router.get(
    "/{member_id}/logs",
    response_model=MemberLogPage,
    responses=error_responses("VALIDATION_ERROR", "INVALID_FILTER", "NOT_FOUND", *_READ),
)
def list_member_logs(member_id: MemberId, login: CanRead, db: DbSession, page: PageNumber = 1) -> Any:
    """그 회원의 작업 기록. 최근 것부터 20줄(Q-161). 서버 명령으로 한 것은 작업자가 없다."""
    return member_admin.list_member_logs(db, login, member_id, page)


@router.post(
    "",
    status_code=201,
    response_model=MemberOut,
    responses=error_responses(*_SAVE, "DUPLICATE_LOGIN_ID", "DUPLICATE_EMAIL"),
)
def create_member(body: SignupIn, login: CanCreate, db: DbSession) -> Any:
    """가입과 같은 칸과 검사. 사용자 역할로만 만든다."""
    return member_admin.create_member(
        db,
        login,
        login_id=body.login_id,
        display_name=body.display_name,
        email=body.email,
        phone=body.phone,
        password=body.password,
    )


@router.patch(
    "/{member_id}",
    response_model=MemberOut,
    responses=error_responses(*_SAVE, "NOT_FOUND", "DUPLICATE_EMAIL"),
)
def update_member(member_id: MemberId, body: ProfileIn, login: CanUpdate, db: DbSession) -> Any:
    """세 칸 모두 보낸다. phone이 빈 값이면 지운다(내 정보와 같음)."""
    return member_admin.update_member(
        db, login, member_id, display_name=body.display_name, email=body.email, phone=body.phone
    )


@router.post("/{member_id}/password", status_code=204, responses=error_responses(*_SAVE, "NOT_FOUND"))
def issue_password(member_id: MemberId, body: NewPasswordIn, login: CanUpdate, db: DbSession) -> None:
    """그 회원의 로그인을 모두 끝낸다(FR-28)."""
    member_admin.issue_password(db, login, member_id, body.new_password)


@router.post(
    "/{member_id}/status",
    response_model=MemberOut,
    responses=error_responses(*_SAVE, "NOT_FOUND", "LAST_SUPER_ADMIN"),
)
def set_status(member_id: MemberId, body: StatusIn, login: CanStatus, db: DbSession) -> Any:
    """끄면 그 회원의 로그인을 모두 끝낸다(S-10)."""
    return member_admin.set_status(db, login, member_id, body.active)


@router.delete(
    "/{member_id}", status_code=204, responses=error_responses(*_SAVE, "NOT_FOUND", "LAST_SUPER_ADMIN")
)
def delete_member(member_id: MemberId, login: CanStatus, db: DbSession, body: NoFields = None) -> None:
    member_admin.delete_member(db, login, member_id)


@router.put(
    "/{member_id}/role",
    response_model=MemberOut,
    responses=error_responses(*_SAVE, "NOT_FOUND", "LAST_SUPER_ADMIN"),
)
def set_role(member_id: MemberId, body: RoleIn, login: SuperOnly, db: DbSession) -> Any:
    """최고관리자만. 바뀌면 그 회원의 위임을 모두 끈다."""
    return member_admin.set_role(db, login, member_id, body.role)
