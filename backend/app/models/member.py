"""회원과 로그인 (설계.md 3.1절)"""

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import ROLES, At, Base, BigInt, Code, CreatedAt, Pk, UpdatedAt, one_of, table_args


class User(Base):
    __tablename__ = "users"
    __table_args__ = table_args(
        one_of("role", *ROLES),
        one_of("status", "ACTIVE", "INACTIVE", "DELETED"),
        one_of("join_route", "SELF", "ADMIN"),
    )

    id: Mapped[Pk]
    login_id: Mapped[str] = mapped_column(String(20), unique=True)
    display_name: Mapped[str] = mapped_column(String(50))
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    phone: Mapped[str | None] = mapped_column(String(11))
    password_hash: Mapped[str | None] = mapped_column(String(255))
    role: Mapped[Code]
    status: Mapped[Code]
    join_route: Mapped[Code]
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]
    deleted_at: Mapped[At | None]


class LoginSession(Base):
    __tablename__ = "sessions"
    __table_args__ = table_args()

    id: Mapped[Pk]
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    csrf_token: Mapped[str] = mapped_column(String(64))
    user_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[CreatedAt]
    expires_at: Mapped[At]
    revoked_at: Mapped[At | None]


class LoginLock(Base):
    __tablename__ = "login_locks"
    __table_args__ = table_args()

    login_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    fail_count: Mapped[int] = mapped_column(default=0)
    locked_until: Mapped[At | None]
    updated_at: Mapped[UpdatedAt]


class MemberLog(Base):
    __tablename__ = "member_logs"
    __table_args__ = table_args(
        one_of(
            "action", "CREATE", "UPDATE", "ACTIVATE", "DEACTIVATE",
            "DELETE", "PASSWORD_ISSUE", "ROLE_CHANGE",
        ),  # fmt: skip
    )

    id: Mapped[Pk]
    target_user_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    actor_user_id: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)
    action: Mapped[Code]
    changed_fields: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[CreatedAt]
