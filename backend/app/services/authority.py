"""역할의 높낮이와 위임(설계.md 3.2절 “누가 무엇을 바꿀 수 있나”). 이 판단은 여기 한 곳에서 한다.

메뉴의 실행권(메뉴 켜짐, 접근, 그 기능)은 주소의 require_permission이 먼저 본다.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import Delegation, Menu, User

RANK = {"USER": 1, "GENERAL": 2, "MIDDLE": 3, "SUPER": 4}
# 위임을 받을 수 있는 관리자. 최고관리자는 자기보다 높은 사람이 없어 받을 일이 없다.
GRANTEE_ROLES = ("MIDDLE", "GENERAL")

# 위임 하나: (대상 역할, 메뉴 code, 기능)
Grant = tuple[str, str, str]


def is_lower(role: str, than: str) -> bool:
    return RANK[role] < RANK[than]


def can_see(actor_role: str, target_role: str) -> bool:
    """회원 목록과 상세: 자기보다 낮은 역할만. 최고관리자는 모두(Q-22)"""
    return actor_role == "SUPER" or is_lower(target_role, actor_role)


def grants_of(db: Session, user_id: int) -> set[Grant]:
    """그 사람이 받은, 켜진 위임"""
    rows = db.execute(
        select(Delegation.target_role, Menu.code, Delegation.action)
        .join(Menu, Menu.id == Delegation.menu_id)
        .where(Delegation.grantee_id == user_id, Delegation.is_active.is_(True))
    ).all()
    return {(role, menu, action) for role, menu, action in rows}


def has_grant(actor_role: str, mine: set[Grant], target_role: str, menu: str, action: str) -> bool:
    """최고관리자이거나 같은 역할·메뉴·기능의 위임을 받았는지"""
    return actor_role == "SUPER" or (target_role, menu, action) in mine


def may_manage_member(db: Session, actor_role: str, actor_id: int, target_role: str, action: str) -> bool:
    """회원 정보·새 비밀번호(UPDATE), 켜고 끄기·삭제(STATUS). 자기보다 낮은 역할 + 그 역할·MEMBERS·기능의 위임(Q-85)"""
    if not is_lower(target_role, actor_role):
        return False
    return actor_role == "SUPER" or (target_role, "MEMBERS", action) in grants_of(db, actor_id)


def may_change_permission(actor_role: str, mine: set[Grant], role: str, menu: str, action: str) -> bool:
    """역할의 권한 한 칸. 최고관리자의 권한은 바꿀 수 없다. 자기보다 낮은 역할만"""
    return role != "SUPER" and is_lower(role, actor_role) and has_grant(actor_role, mine, role, menu, action)


def may_delegate(
    actor_role: str, mine: set[Grant], grantee_role: str, target_role: str, menu: str, action: str
) -> bool:
    """위임하기·거두기. 받는 사람이 자기보다 낮은 관리자 + 대상 역할이 받는 사람보다 낮음 + 같은 위임"""
    return (
        grantee_role in GRANTEE_ROLES
        and is_lower(grantee_role, actor_role)
        and is_lower(target_role, grantee_role)
        and has_grant(actor_role, mine, target_role, menu, action)
    )


def hold_active_superadmins(db: Session) -> list[int]:
    """켜진 최고관리자를 잠그고 센다(설계.md 3.2절 마지막 최고관리자)"""
    return list(
        db.scalars(
            select(User.id)
            .where(User.role == "SUPER", User.status == "ACTIVE")
            .order_by(User.id)
            .with_for_update()
        )
    )


def refuse_last_superadmin(db: Session, target: User) -> None:
    """끄기·삭제·역할 바꾸기의 대상이 마지막 켜진 최고관리자면 409"""
    active = hold_active_superadmins(db)
    if target.status == "ACTIVE" and len(active) <= 1:
        raise AppError("LAST_SUPER_ADMIN")
