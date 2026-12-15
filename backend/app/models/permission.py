"""메뉴와 권한 (설계.md 3.2절)"""

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import (
    ACTIONS, ROLES, At, Base, BigInt, Code, CreatedAt, Pk, UpdatedAt, one_of, table_args,
)  # fmt: skip


class Menu(Base):
    __tablename__ = "menus"
    __table_args__ = table_args(one_of("area", "USER", "ADMIN"))

    id: Mapped[Pk]
    code: Mapped[Code] = mapped_column(unique=True)
    name: Mapped[str] = mapped_column(String(30))
    path: Mapped[str | None] = mapped_column(String(100))  # 챗봇과 조회 조건 저장은 주소가 없다
    area: Mapped[Code]
    sort_order: Mapped[int]
    is_active: Mapped[bool]
    is_fixed: Mapped[bool]
    in_nav: Mapped[bool]


class RolePermission(Base):
    __tablename__ = "role_permissions"
    __table_args__ = table_args(one_of("role", *ROLES), one_of("action", *ACTIONS))

    role: Mapped[Code] = mapped_column(primary_key=True)
    menu_id: Mapped[BigInt] = mapped_column(ForeignKey("menus.id"), primary_key=True)
    action: Mapped[Code] = mapped_column(primary_key=True)
    granted: Mapped[bool]
    updated_at: Mapped[UpdatedAt]


class Delegation(Base):
    __tablename__ = "delegations"
    __table_args__ = table_args(
        UniqueConstraint("grantee_id", "target_role", "menu_id", "action"),
        one_of("target_role", *ROLES),
        one_of("action", *ACTIONS),
    )

    id: Mapped[Pk]
    grantee_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"))
    target_role: Mapped[Code]
    menu_id: Mapped[BigInt] = mapped_column(ForeignKey("menus.id"), index=True)
    action: Mapped[Code]
    is_active: Mapped[bool]
    granted_by: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[CreatedAt]
    revoked_by: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)
    revoked_at: Mapped[At | None]


class PermissionLog(Base):
    __tablename__ = "permission_logs"
    __table_args__ = table_args(one_of("kind", "PERMISSION", "DELEGATION", "MENU", "ROLE"))

    id: Mapped[Pk]
    kind: Mapped[Code]
    target_role: Mapped[Code | None]
    target_user_id: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)
    menu_id: Mapped[BigInt | None] = mapped_column(ForeignKey("menus.id"), index=True)
    action: Mapped[Code | None]
    change_type: Mapped[Code]
    before_value: Mapped[str | None] = mapped_column(String(100))
    after_value: Mapped[str | None] = mapped_column(String(100))
    actor_id: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)  # 서버 명령이면 빔
    created_at: Mapped[CreatedAt] = mapped_column(index=True)
