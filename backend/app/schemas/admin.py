"""회원 관리, 권한·메뉴·위임·기록의 입력과 출력(설계.md 4.5절)."""

from typing import Annotated, Any, Literal

from fastapi import Query
from pydantic import AfterValidator, BaseModel, BeforeValidator, StrictBool, WithJsonSchema, model_validator

from app.core.error_codes import ERRORS, MSG_MENU_NAME, MSG_MENU_ORDER_NUMBER, MSG_MENU_ORDER_RANGE, MSG_TOO_LONG
from app.core.errors import input_error
from app.models.base import ACTIONS, ROLES
from app.schemas.common import InModel, KstDateTime, Page
from app.schemas.result import _one_of
from app.schemas.member import Password, PasswordConfirm, _mark_different

RoleName = Literal["SUPER", "MIDDLE", "GENERAL", "USER"]
ActionName = Literal["ACCESS", "READ", "CREATE", "UPDATE", "DOWNLOAD", "APPLY", "STATUS"]
assert set(RoleName.__args__) == set(ROLES) and set(ActionName.__args__) == set(ACTIONS)  # type: ignore[attr-defined]

MENU_NAME_LENGTH = 30
SORT_ORDER_MAX = 9999


def _check_id(value: Any) -> int:
    """회원·위임의 번호. 참·거짓이나 글자는 받지 않는다."""
    if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 2**63 - 1:
        return value
    raise input_error(ERRORS["VALIDATION_ERROR"].message)


RecordId = Annotated[int, BeforeValidator(_check_id), WithJsonSchema({"type": "integer", "minimum": 1})]


# ---------- 회원 ----------


class MemberItemOut(BaseModel):
    """목록의 한 줄"""

    id: int
    login_id: str
    display_name: str
    email: str | None
    phone: str | None
    role: str
    status: str
    join_route: str
    created_at: KstDateTime


class MemberOut(MemberItemOut):
    """상세. can_*는 지금 이 사람이 할 수 있는 일(화면의 단추)이다. 서버는 저장할 때 다시 본다."""

    updated_at: KstDateTime
    deleted_at: KstDateTime | None
    can_update: bool  # 정보 고치기, 새 비밀번호
    can_change_status: bool  # 켜고 끄기, 삭제
    can_change_role: bool


MemberPage = Page[MemberItemOut]


class MemberLogOut(BaseModel):
    """회원 작업 기록 한 줄(Q-161). 바꾼 칸 이름만 있고 값은 없다."""

    id: int
    action: str  # CREATE·UPDATE·ACTIVATE·DEACTIVATE·DELETE·PASSWORD_ISSUE·ROLE_CHANGE
    changed_fields: list[str]  # 없으면 빈 목록(CREATE)
    actor_login_id: str | None  # 서버 명령으로 한 것은 없음
    actor_name: str | None
    created_at: KstDateTime


MemberLogPage = Page[MemberLogOut]


class NewPasswordIn(InModel):
    new_password: Password
    new_password_confirm: PasswordConfirm

    @model_validator(mode="before")
    @classmethod
    def _compare(cls, data: Any) -> Any:
        return _mark_different(data, "new_password", "new_password_confirm")


class StatusIn(InModel):
    active: StrictBool


class RoleIn(InModel):
    role: RoleName


# ---------- 권한 ----------


class MenuOut(BaseModel):
    code: str
    name: str
    path: str | None
    area: str
    sort_order: int
    is_active: bool
    is_fixed: bool
    in_nav: bool


class PermissionCellOut(BaseModel):
    """줄이 있는 칸만 준다. 없는 칸은 그 역할에 줄 수 없는 권한(–)이다."""

    role: str
    menu: str
    action: str
    granted: bool
    can_change: bool


class PermissionTableOut(BaseModel):
    roles: list[str]
    actions: list[str]
    menus: list[MenuOut]
    cells: list[PermissionCellOut]


class PermissionChangeIn(InModel):
    role: RoleName
    menu: str
    action: ActionName
    granted: StrictBool


class PermissionChangesIn(InModel):
    changes: list[PermissionChangeIn]


def _menu_name(value: str) -> str:
    text = value.strip()
    if not text:
        raise input_error(MSG_MENU_NAME)
    if len(text) > MENU_NAME_LENGTH:
        raise input_error(MSG_TOO_LONG.format(n=MENU_NAME_LENGTH))
    return text


def _sort_order(value: Any) -> int:
    """정수가 아니면 숫자 문구, 정수이지만 0~9999 밖이면 범위 문구(설계.md 4.5절, Q-210)"""
    if not isinstance(value, int) or isinstance(value, bool):
        raise input_error(MSG_MENU_ORDER_NUMBER)
    if not 0 <= value <= SORT_ORDER_MAX:
        raise input_error(MSG_MENU_ORDER_RANGE)
    return value


class MenuIn(InModel):
    code: str
    name: Annotated[str, AfterValidator(_menu_name), WithJsonSchema({"type": "string", "minLength": 1, "maxLength": MENU_NAME_LENGTH})]
    sort_order: Annotated[int, BeforeValidator(_sort_order), WithJsonSchema({"type": "integer", "minimum": 0, "maximum": SORT_ORDER_MAX})]
    is_active: StrictBool


# ---------- 위임 ----------


class DelegationIn(InModel):
    grantee_id: RecordId
    target_role: RoleName
    menu: str
    action: ActionName


class DelegationOut(BaseModel):
    id: int
    grantee_id: int
    grantee_login_id: str
    grantee_name: str
    grantee_role: str
    target_role: str
    menu: str
    menu_name: str
    action: str
    is_active: bool
    granted_by_id: int
    granted_by_login_id: str
    created_at: KstDateTime
    revoked_by_login_id: str | None
    revoked_at: KstDateTime | None
    can_revoke: bool


class DelegationCandidateOut(BaseModel):
    """위임을 받을 수 있는 사람(자기보다 낮은 역할의 켜진 관리자)"""

    id: int
    login_id: str
    display_name: str
    role: str


class DelegationPage(Page[DelegationOut]):
    candidates: list[DelegationCandidateOut]  # 권한 수정권이 없으면 빈 목록


# ---------- 기록 ----------


class PermissionLogOut(BaseModel):
    id: int
    kind: str
    target_role: str | None
    target_user_id: int | None
    target_login_id: str | None
    menu: str | None
    menu_name: str | None
    action: str | None
    change_type: str
    before_value: str | None
    after_value: str | None
    actor_id: int | None  # 서버 명령이면 없음
    actor_login_id: str | None
    created_at: KstDateTime


PermissionLogPage = Page[PermissionLogOut]

LOG_KINDS = ("PERMISSION", "DELEGATION", "MENU", "ROLE")
STATUSES = ("ACTIVE", "INACTIVE", "DELETED")

# 목록의 조건. 정한 값이 아니면 400 INVALID_FILTER와 field
RoleFilter = Annotated[str | None, BeforeValidator(_one_of("역할", ROLES)), Query()]
StatusFilter = Annotated[str | None, BeforeValidator(_one_of("상태", STATUSES)), Query()]
KindFilter = Annotated[str | None, BeforeValidator(_one_of("종류", LOG_KINDS)), Query()]
