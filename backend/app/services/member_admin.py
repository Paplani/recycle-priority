"""회원 관리(설계.md 3.1절, 3.2절, 4.5절): 목록, 상세, 등록, 고치기, 새 비밀번호, 켜고 끄기, 삭제, 역할

확인 순서: 없는 회원 404 → 볼 수 없는 역할 403 → 지운 회원 404(Q-107) → 최고관리자(409·403) → 역할과 위임 403.
"""

from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import clock
from app.core.error_codes import MSG_MEMBER_DELETED, MSG_NOT_FOUND_RELOAD
from app.core.errors import AppError
from app.core.security import hash_password
from app.models import Delegation, MemberLog, PermissionLog, User
from app.schemas.common import PAGE_SIZE
from app.services import authority, members, permissions, sessions
from app.services.sessions import CurrentLogin

DELETED_NAME = "삭제한 회원"
PROFILE_FIELDS = ("display_name", "email", "phone")


def _not_found() -> AppError:
    return AppError("NOT_FOUND", message=MSG_NOT_FOUND_RELOAD)


def _deleted() -> AppError:
    """지운 회원(status=DELETED)을 저장하려 함(설계.md 4.5절, Q-205). 없는 회원 id는 _not_found."""
    return AppError("NOT_FOUND", message=MSG_MEMBER_DELETED)


def _visible(db: Session, login: CurrentLogin, member_id: int, *, lock: bool = False) -> User:
    statement = select(User).where(User.id == member_id)
    if lock:
        statement = statement.with_for_update().execution_options(populate_existing=True)
    user = db.scalars(statement).one_or_none()
    if user is None:
        raise _not_found()
    if not authority.can_see(login.role, user.role):
        raise AppError("FORBIDDEN")
    return user


def _for_change(db: Session, login: CurrentLogin, member_id: int, *, super_change: bool) -> User:
    """바꿀 회원을 잠근다. 최고관리자는 화면에서 바꿀 수 없다.

    super_change: 끄기·삭제·역할 바꾸기. 마지막 켜진 최고관리자면 409, 아니면 403(설계.md 3.2절).
    최고관리자의 줄은 따로 잠그지 않는다. 켜진 최고관리자 전체를 잠그는 서버 명령과 순서가 엇갈리지 않게 한다.
    """
    user = _visible(db, login, member_id)
    if user.status == "DELETED":
        raise _deleted()
    if user.role == "SUPER":
        if super_change:
            authority.refuse_last_superadmin(db, user)
        raise AppError("FORBIDDEN")
    user = _visible(db, login, member_id, lock=True)
    if user.status == "DELETED":
        raise _deleted()
    if user.role == "SUPER":  # 서버 명령으로도 있는 회원을 최고관리자로 올리지 않는다. 지키려고 한 번 더 본다
        raise AppError("FORBIDDEN")
    return user


def _need(db: Session, login: CurrentLogin, user: User, action: str) -> None:
    if not authority.may_manage_member(db, login.role, login.user_id, user.role, action):
        raise AppError("FORBIDDEN")


def _log(db: Session, user: User, actor_id: int | None, action: str, fields: list[str] | None = None) -> None:
    db.add(
        MemberLog(
            target_user_id=user.id,
            actor_user_id=actor_id,
            action=action,
            changed_fields=",".join(fields) if fields else None,
        )
    )


def end_delegations(db: Session, user_id: int, actor_id: int | None) -> None:
    """그 회원이 받은 위임을 모두 끈다(삭제, 역할 바꾸기). 그 회원이 준 권한과 위임은 남는다(Q-43)."""
    found = db.scalars(
        select(Delegation)
        .where(Delegation.grantee_id == user_id, Delegation.is_active.is_(True))
        .order_by(Delegation.id)
        .with_for_update()
    ).all()
    now = clock.now_kst()
    for delegation in found:
        delegation.is_active, delegation.revoked_by, delegation.revoked_at = False, actor_id, now
        db.add(
            PermissionLog(
                kind="DELEGATION",
                target_role=delegation.target_role,
                target_user_id=user_id,
                menu_id=delegation.menu_id,
                action=delegation.action,
                change_type="REVOKE",
                before_value="true",
                after_value="false",
                actor_id=actor_id,
            )
        )


def change_role(db: Session, user: User, role: str, actor_id: int | None) -> None:
    """역할을 바꾸고 기록한다. 받은 위임은 모두 끈다(Q-43). 서버 명령도 쓴다."""
    before = user.role
    user.role = role
    end_delegations(db, user.id, actor_id)
    _log(db, user, actor_id, "ROLE_CHANGE", ["role"])
    db.add(
        PermissionLog(
            kind="ROLE",
            target_user_id=user.id,
            change_type="CHANGE",
            before_value=before,
            after_value=role,
            actor_id=actor_id,
        )
    )


def issue_password_of(db: Session, user: User, password: str, actor_id: int | None) -> None:
    """새 비밀번호. 그 회원의 로그인을 모두 끝낸다(FR-28). 서버 명령도 쓴다."""
    user.password_hash = hash_password(password)
    sessions.end_all(db, user.id)
    _log(db, user, actor_id, "PASSWORD_ISSUE", ["password_hash"])


def activate(db: Session, user: User, actor_id: int | None) -> None:
    """꺼진 계정을 켠다. 서버 명령도 쓴다(Q-159). 지운 회원은 부르는 쪽이 막는다(FR-29)."""
    user.status = "ACTIVE"
    _log(db, user, actor_id, "ACTIVATE", ["status"])


def deactivate(db: Session, user: User, actor_id: int | None) -> None:
    """계정을 끈다. 남은 로그인도 끝낸다(S-10). 서버 명령도 쓴다."""
    user.status = "INACTIVE"
    sessions.end_all(db, user.id)
    _log(db, user, actor_id, "DEACTIVATE", ["status"])


# ---------- 읽기 ----------


def _item(user: User) -> dict[str, Any]:
    return {
        "id": user.id,
        "login_id": user.login_id,
        "display_name": user.display_name,
        "email": user.email,
        "phone": user.phone,
        "role": user.role,
        "status": user.status,
        "join_route": user.join_route,
        "created_at": user.created_at,
    }


def _detail(db: Session, login: CurrentLogin, user: User) -> dict[str, Any]:
    """상세와 지금 할 수 있는 일. 지운 회원과 최고관리자는 화면에서 바꿀 수 없다."""
    open_ = user.status != "DELETED" and user.role != "SUPER"

    def able(action: str) -> bool:
        return (
            open_
            and permissions.can(db, login.role, "MEMBERS", action)
            and authority.may_manage_member(db, login.role, login.user_id, user.role, action)
        )

    return {
        **_item(user),
        "updated_at": user.updated_at,
        "deleted_at": user.deleted_at,
        "can_update": able("UPDATE"),
        "can_change_status": able("STATUS"),
        "can_change_role": open_ and login.role == "SUPER",
    }


def list_members(
    db: Session, login: CurrentLogin, q: str | None, role: str | None, status: str | None, page: int
) -> dict[str, Any]:
    """자기보다 낮은 역할만. 최고관리자는 모두(Q-22). 새로 가입한 회원부터. 지운 회원도 보인다(Q-82)."""
    conditions = []
    if login.role != "SUPER":
        conditions.append(User.role.in_([r for r, rank in authority.RANK.items() if rank < authority.RANK[login.role]]))
    text = (q or "").strip().lower()
    if text:  # 아이디와 이름의 일부. 대소문자를 구분하지 않는다(Q-39, Q-153과 같게)
        conditions.append(
            or_(
                User.login_id.contains(text, autoescape=True),
                func.lower(User.display_name).contains(text, autoescape=True),
            )
        )
    if role is not None:
        conditions.append(User.role == role)
    if status is not None:
        conditions.append(User.status == status)
    total = db.scalar(select(func.count()).select_from(User).where(*conditions)) or 0
    found = db.scalars(
        select(User)
        .where(*conditions)
        .order_by(User.created_at.desc(), User.id.desc())
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE)
    )
    return {"items": [_item(user) for user in found], "total": total, "page": page, "size": PAGE_SIZE}


def get_member(db: Session, login: CurrentLogin, member_id: int) -> dict[str, Any]:
    return _detail(db, login, _visible(db, login, member_id))


def list_member_logs(db: Session, login: CurrentLogin, member_id: int, page: int) -> dict[str, Any]:
    """그 회원의 작업 기록. 최근 것부터(Q-161). 상세를 볼 수 있으면 보이고, 지운 회원의 기록도 보인다."""
    user = _visible(db, login, member_id)
    condition = MemberLog.target_user_id == user.id
    total = db.scalar(select(func.count()).select_from(MemberLog).where(condition)) or 0
    rows = db.execute(
        select(MemberLog, User.login_id, User.display_name)
        .outerjoin(User, User.id == MemberLog.actor_user_id)
        .where(condition)
        .order_by(MemberLog.created_at.desc(), MemberLog.id.desc())
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE)
    ).all()
    items = [
        {
            "id": log.id,
            "action": log.action,
            "changed_fields": log.changed_fields.split(",") if log.changed_fields else [],
            "actor_login_id": actor_login_id,
            "actor_name": actor_name,
            "created_at": log.created_at,
        }
        for log, actor_login_id, actor_name in rows
    ]
    return {"items": items, "total": total, "page": page, "size": PAGE_SIZE}


# ---------- 바꾸기 ----------


def create_member(
    db: Session, login: CurrentLogin, *, login_id: str, display_name: str, email: str, phone: str | None, password: str
) -> dict[str, Any]:
    """사용자 역할로만 만든다(설계.md 3.2절)"""
    user = User(
        login_id=login_id,
        display_name=display_name,
        email=email,
        phone=phone,
        password_hash=hash_password(password),
        role="USER",
        status="ACTIVE",
        join_route="ADMIN",
    )
    members.add(db, user)
    _log(db, user, login.user_id, "CREATE")
    db.flush()
    db.refresh(user)
    return _detail(db, login, user)


def update_member(
    db: Session, login: CurrentLogin, member_id: int, *, display_name: str, email: str, phone: str | None
) -> dict[str, Any]:
    user = _for_change(db, login, member_id, super_change=False)
    _need(db, login, user, "UPDATE")
    values = {"display_name": display_name, "email": email, "phone": phone}
    changed = [name for name in PROFILE_FIELDS if getattr(user, name) != values[name]]
    if changed:
        try:
            # 바꾸기를 저장점 안에서 한다. 밖에서 바꾸면 저장점을 만들 때 먼저 저장돼 되돌릴 수 없다.
            with db.begin_nested():
                for name in changed:
                    setattr(user, name, values[name])
                db.flush()
        except IntegrityError:
            # 이 저장에서 겹칠 수 있는 칸은 이메일뿐이다. 다른 이유면 500으로 둔다.
            if db.scalar(select(User.id).where(User.email == email, User.id != member_id)) is None:
                raise
            raise AppError("DUPLICATE_EMAIL", field="email") from None
        _log(db, user, login.user_id, "UPDATE", changed)
        db.flush()
        db.refresh(user)
    return _detail(db, login, user)


def issue_password(db: Session, login: CurrentLogin, member_id: int, new_password: str) -> None:
    user = _for_change(db, login, member_id, super_change=False)
    _need(db, login, user, "UPDATE")
    issue_password_of(db, user, new_password, login.user_id)


def set_status(db: Session, login: CurrentLogin, member_id: int, active: bool) -> dict[str, Any]:
    # 최고관리자를 켜는 일은 화면에서 못 한다(403). 끄는 일만 마지막 한 명을 본다.
    user = _for_change(db, login, member_id, super_change=not active)
    _need(db, login, user, "STATUS")
    if active and user.status != "ACTIVE":
        activate(db, user, login.user_id)
    elif not active and user.status == "ACTIVE":
        deactivate(db, user, login.user_id)
    db.flush()
    db.refresh(user)
    return _detail(db, login, user)


def delete_member(db: Session, login: CurrentLogin, member_id: int) -> None:
    """되돌릴 수 없다. 아이디·역할·가입일만 남긴다(Q-82, Q-102). 남은 요청은 그대로 둔다."""
    user = _for_change(db, login, member_id, super_change=True)
    _need(db, login, user, "STATUS")
    user.status, user.display_name = "DELETED", DELETED_NAME
    user.email = user.phone = user.password_hash = None
    user.deleted_at = clock.now_kst()
    sessions.end_all(db, user.id)
    end_delegations(db, user.id, login.user_id)
    _log(db, user, login.user_id, "DELETE", ["status", "display_name", "email", "phone", "password_hash"])


def set_role(db: Session, login: CurrentLogin, member_id: int, role: str) -> dict[str, Any]:
    """최고관리자만. 아래 세 역할 사이에서만(설계.md 3.2절)"""
    # 최고관리자로 올리려 하면 대상이 누구든 403이다. 최고관리자를 낮추려 하면 마지막 한 명을 본다.
    user = _for_change(db, login, member_id, super_change=role != "SUPER")
    if role == "SUPER":  # 최고관리자를 더하는 일은 서버 명령으로만
        raise AppError("FORBIDDEN")
    if user.role != role:
        change_role(db, user, role, login.user_id)
        db.flush()
        db.refresh(user)
    return _detail(db, login, user)

