"""권한 표, 메뉴, 위임, 바꾼 기록(설계.md 3.2절, 4.5절). 동시에 고치면 나중에 저장한 값이 남는다(Q-88)."""

from typing import Any

from sqlalchemy import func, select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.core import clock
from app.core.error_codes import ERRORS, MSG_NOT_FOUND_RELOAD
from app.core.errors import AppError
from app.models import Delegation, Menu, PermissionLog, RolePermission, User
from app.models.base import ACTIONS, ROLES
from app.schemas.common import PAGE_SIZE
from app.services import authority, permissions
from app.services.sessions import CurrentLogin

_INVALID = ERRORS["VALIDATION_ERROR"].message


def _bool_text(value: bool) -> str:
    return "true" if value else "false"


def _input_error(field: str, message: str = _INVALID) -> AppError:
    return AppError("VALIDATION_ERROR", message=message, field=field)


def _menus(db: Session) -> list[Menu]:
    return list(db.scalars(select(Menu).order_by(Menu.sort_order, Menu.id)))


def _menu_out(menu: Menu) -> dict[str, Any]:
    return {
        "code": menu.code,
        "name": menu.name,
        "path": menu.path,
        "area": menu.area,
        "sort_order": menu.sort_order,
        "is_active": menu.is_active,
        "is_fixed": menu.is_fixed,
        "in_nav": menu.in_nav,
    }


# ---------- 권한 표 ----------


def table(db: Session, login: CurrentLogin) -> dict[str, Any]:
    """역할 × 메뉴 × 기능. 줄이 있는 칸만 준다(없는 칸은 –). can_change는 내가 바꿀 수 있는 칸이다."""
    menus = _menus(db)
    by_id = {menu.id: menu for menu in menus}
    able = permissions.can(db, login.role, "PERMISSIONS", "UPDATE")
    mine = authority.grants_of(db, login.user_id)
    rows = db.scalars(select(RolePermission)).all()
    role_order = {role: number for number, role in enumerate(ROLES)}
    menu_order = {menu.id: number for number, menu in enumerate(menus)}
    action_order = {action: number for number, action in enumerate(ACTIONS)}
    rows = sorted(rows, key=lambda r: (role_order[r.role], menu_order[r.menu_id], action_order[r.action]))
    cells = [
        {
            "role": row.role,
            "menu": by_id[row.menu_id].code,
            "action": row.action,
            "granted": row.granted,
            "can_change": able
            and authority.may_change_permission(login.role, mine, row.role, by_id[row.menu_id].code, row.action),
        }
        for row in rows
    ]
    return {"roles": list(ROLES), "actions": list(ACTIONS), "menus": [_menu_out(m) for m in menus], "cells": cells}


def change_permissions(db: Session, login: CurrentLogin, changes: list[Any]) -> dict[str, Any]:
    """하나라도 안 되면 모두 저장하지 않고 403(설계.md 4.5절)"""
    menu_ids = {code: menu_id for code, menu_id in db.execute(select(Menu.code, Menu.id))}
    seen: set[tuple[str, str, str]] = set()
    for number, change in enumerate(changes):
        if change.menu not in menu_ids:
            raise _input_error(f"changes.{number}.menu")
        key = (change.role, change.menu, change.action)
        if key in seen:  # 같은 칸을 두 번 보냄
            raise _input_error(f"changes.{number}")
        seen.add(key)
    if not changes:
        return table(db, login)

    keys = [(c.role, menu_ids[c.menu], c.action) for c in changes]
    rows = {
        (row.role, row.menu_id, row.action): row
        for row in db.scalars(
            select(RolePermission)
            .where(tuple_(RolePermission.role, RolePermission.menu_id, RolePermission.action).in_(keys))
            .order_by(RolePermission.role, RolePermission.menu_id, RolePermission.action)
            .with_for_update()
        )
    }
    mine = authority.grants_of(db, login.user_id)
    for change, key in zip(changes, keys, strict=True):
        # 줄이 없는 칸은 그 역할에 줄 수 없는 권한(–)이다.
        if key not in rows or not authority.may_change_permission(
            login.role, mine, change.role, change.menu, change.action
        ):
            raise AppError("FORBIDDEN")
    for change, key in zip(changes, keys, strict=True):
        row = rows[key]
        if row.granted == change.granted:
            continue
        row.granted = change.granted
        db.add(
            PermissionLog(
                kind="PERMISSION",
                target_role=change.role,
                menu_id=key[1],
                action=change.action,
                change_type="GRANT" if change.granted else "REVOKE",
                before_value=_bool_text(not change.granted),
                after_value=_bool_text(change.granted),
                actor_id=login.user_id,
            )
        )
    db.flush()
    return table(db, login)


# ---------- 메뉴 ----------


def list_menus(db: Session) -> list[dict[str, Any]]:
    return [_menu_out(menu) for menu in _menus(db)]


_MENU_FIELDS = (("name", "NAME"), ("sort_order", "SORT_ORDER"), ("is_active", "ACTIVE"))


def change_menus(db: Session, login: CurrentLogin, items: list[Any]) -> list[dict[str, Any]]:
    """최고관리자만. 보낸 메뉴만 바꾼다. 권한·메뉴 관리는 끌 수 없다(409, Q-87)."""
    found = {
        menu.code: menu
        for menu in db.scalars(select(Menu).order_by(Menu.id).with_for_update().execution_options(populate_existing=True))
    }
    seen: set[str] = set()
    for number, item in enumerate(items):
        if item.code not in found or item.code in seen:
            raise _input_error(f"{number}.code")
        seen.add(item.code)
    for number, item in enumerate(items):
        if found[item.code].is_fixed and not item.is_active:
            raise AppError("MENU_REQUIRED", field=f"{number}.is_active")
    for item in items:
        menu = found[item.code]
        for name, change_type in _MENU_FIELDS:
            before, after = getattr(menu, name), getattr(item, name)
            if before == after:
                continue
            setattr(menu, name, after)
            text = _bool_text if isinstance(after, bool) else str
            db.add(
                PermissionLog(
                    kind="MENU",
                    menu_id=menu.id,
                    change_type=change_type,
                    before_value=text(before),
                    after_value=text(after),
                    actor_id=login.user_id,
                )
            )
    db.flush()
    return list_menus(db)


# ---------- 위임 ----------

_Grantee = aliased(User)
_Granter = aliased(User)
_Revoker = aliased(User)


def _delegation_rows(db: Session, *conditions: Any, page: int | None = None) -> list[Any]:
    statement = (
        select(Delegation, _Grantee, Menu, _Granter.login_id, _Revoker.login_id)
        .join(_Grantee, _Grantee.id == Delegation.grantee_id)
        .join(Menu, Menu.id == Delegation.menu_id)
        .join(_Granter, _Granter.id == Delegation.granted_by)
        .outerjoin(_Revoker, _Revoker.id == Delegation.revoked_by)
        .where(*conditions)
        .order_by(Delegation.is_active.desc(), Delegation.id.desc())
    )
    if page is not None:
        statement = statement.limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE)
    return list(db.execute(statement).all())


def _delegation_out(row: Any, login: CurrentLogin, able: bool, mine: set[authority.Grant]) -> dict[str, Any]:
    delegation, grantee, menu, granter_login_id, revoker_login_id = row
    return {
        "id": delegation.id,
        "grantee_id": grantee.id,
        "grantee_login_id": grantee.login_id,
        "grantee_name": grantee.display_name,
        "grantee_role": grantee.role,
        "target_role": delegation.target_role,
        "menu": menu.code,
        "menu_name": menu.name,
        "action": delegation.action,
        "is_active": delegation.is_active,
        "granted_by_id": delegation.granted_by,
        "granted_by_login_id": granter_login_id,
        "created_at": delegation.created_at,
        "revoked_by_login_id": revoker_login_id,
        "revoked_at": delegation.revoked_at,
        "can_revoke": able
        and delegation.is_active
        and authority.may_delegate(
            login.role, mine, grantee.role, delegation.target_role, menu.code, delegation.action
        ),
    }


def _candidates(db: Session, login: CurrentLogin) -> list[dict[str, Any]]:
    """위임을 받을 수 있는 사람: 자기보다 낮은 역할의 켜진 관리자(설계.md 3.2절). 사용자는 받지 않는다.

    회원 관리 메뉴가 없는 관리자도 받는 사람을 고를 수 있게 위임 목록과 함께 준다. 높은 역할부터, 아이디 순.
    """
    roles = [role for role in authority.GRANTEE_ROLES if authority.is_lower(role, login.role)]
    if not roles:
        return []
    found = db.scalars(
        select(User).where(User.role.in_(roles), User.status == "ACTIVE").order_by(User.login_id)
    ).all()
    found = sorted(found, key=lambda user: -authority.RANK[user.role])  # 같은 역할 안에서는 아이디 순이 남는다
    return [
        {"id": user.id, "login_id": user.login_id, "display_name": user.display_name, "role": user.role}
        for user in found
    ]


def list_delegations(db: Session, login: CurrentLogin, page: int) -> dict[str, Any]:
    """켜진 위임부터, 최근 것부터. PERMISSIONS.READ면 모두 보인다(Q-160). 받는 사람 후보는 수정권이 있을 때만"""
    able = permissions.can(db, login.role, "PERMISSIONS", "UPDATE")
    mine = authority.grants_of(db, login.user_id)
    total = db.scalar(select(func.count()).select_from(Delegation)) or 0
    items = [_delegation_out(row, login, able, mine) for row in _delegation_rows(db, page=page)]
    candidates = _candidates(db, login) if able else []
    return {"items": items, "total": total, "page": page, "size": PAGE_SIZE, "candidates": candidates}


def _one_delegation(db: Session, login: CurrentLogin, delegation_id: int) -> dict[str, Any]:
    able = permissions.can(db, login.role, "PERMISSIONS", "UPDATE")
    mine = authority.grants_of(db, login.user_id)
    (row,) = _delegation_rows(db, Delegation.id == delegation_id)
    return _delegation_out(row, login, able, mine)


def _log_delegation(db: Session, delegation: Delegation, actor_id: int, granted: bool) -> None:
    db.add(
        PermissionLog(
            kind="DELEGATION",
            target_role=delegation.target_role,
            target_user_id=delegation.grantee_id,
            menu_id=delegation.menu_id,
            action=delegation.action,
            change_type="GRANT" if granted else "REVOKE",
            before_value=_bool_text(not granted),
            after_value=_bool_text(granted),
            actor_id=actor_id,
        )
    )


def add_delegation(
    db: Session, login: CurrentLogin, *, grantee_id: int, target_role: str, menu_code: str, action: str
) -> dict[str, Any]:
    """같은 위임이 켜져 있으면 그대로 둔다. 꺼진 것이면 다시 켠다((받는 사람, 역할, 메뉴, 기능)은 하나)."""
    menu_id = db.scalar(select(Menu.id).where(Menu.code == menu_code))
    if menu_id is None:
        raise _input_error("menu")
    # 받는 사람을 잠근다. 그사이 역할이 바뀌어 위임이 꺼지는 일과 겹치지 않게 한다.
    grantee = db.scalars(
        select(User).where(User.id == grantee_id).with_for_update().execution_options(populate_existing=True)
    ).one_or_none()
    if grantee is None or grantee.status == "DELETED":
        raise AppError("NOT_FOUND", message=MSG_NOT_FOUND_RELOAD, field="grantee_id")
    mine = authority.grants_of(db, login.user_id)
    if not authority.may_delegate(login.role, mine, grantee.role, target_role, menu_code, action):
        raise AppError("FORBIDDEN")

    key = (
        Delegation.grantee_id == grantee_id,
        Delegation.target_role == target_role,
        Delegation.menu_id == menu_id,
        Delegation.action == action,
    )
    delegation = db.scalars(
        select(Delegation).where(*key).with_for_update().execution_options(populate_existing=True)
    ).one_or_none()
    if delegation is None:
        delegation = Delegation(
            grantee_id=grantee_id, target_role=target_role, menu_id=menu_id, action=action,
            is_active=True, granted_by=login.user_id,
        )  # fmt: skip
        try:
            with db.begin_nested():
                db.add(delegation)
                db.flush()
        except IntegrityError:
            # 같은 위임이 동시에 들어왔다. 먼저 들어온 것을 준다.
            delegation = db.scalars(select(Delegation).where(*key).with_for_update()).one()
            return _one_delegation(db, login, delegation.id)
        _log_delegation(db, delegation, login.user_id, True)
    elif not delegation.is_active:
        delegation.is_active, delegation.granted_by = True, login.user_id
        delegation.created_at, delegation.revoked_by, delegation.revoked_at = clock.now_kst(), None, None
        _log_delegation(db, delegation, login.user_id, True)
    db.flush()
    return _one_delegation(db, login, delegation.id)


def revoke_delegation(db: Session, login: CurrentLogin, delegation_id: int) -> None:
    """이미 꺼진 위임이면 아무것도 하지 않는다. 받은 사람이 이미 준 권한은 남는다(Q-43)."""
    found = db.execute(
        select(Delegation, User.role, Menu.code)
        .join(User, User.id == Delegation.grantee_id)
        .join(Menu, Menu.id == Delegation.menu_id)
        .where(Delegation.id == delegation_id)
        .with_for_update(of=Delegation)
        .execution_options(populate_existing=True)
    ).one_or_none()
    if found is None:
        raise AppError("NOT_FOUND", message=MSG_NOT_FOUND_RELOAD)
    delegation, grantee_role, menu_code = found
    mine = authority.grants_of(db, login.user_id)
    if not authority.may_delegate(
        login.role, mine, grantee_role, delegation.target_role, menu_code, delegation.action
    ):
        raise AppError("FORBIDDEN")
    if not delegation.is_active:
        return
    delegation.is_active, delegation.revoked_by, delegation.revoked_at = False, login.user_id, clock.now_kst()
    _log_delegation(db, delegation, login.user_id, False)


# ---------- 기록 ----------

_Target = aliased(User)
_Actor = aliased(User)


def list_logs(db: Session, kind: str | None, role: str | None, page: int) -> dict[str, Any]:
    """최근 것부터"""
    conditions = []
    if kind is not None:
        conditions.append(PermissionLog.kind == kind)
    if role is not None:
        conditions.append(PermissionLog.target_role == role)
    total = db.scalar(select(func.count()).select_from(PermissionLog).where(*conditions)) or 0
    rows = db.execute(
        select(PermissionLog, _Target.login_id, Menu.code, Menu.name, _Actor.login_id)
        .outerjoin(_Target, _Target.id == PermissionLog.target_user_id)
        .outerjoin(Menu, Menu.id == PermissionLog.menu_id)
        .outerjoin(_Actor, _Actor.id == PermissionLog.actor_id)
        .where(*conditions)
        .order_by(PermissionLog.created_at.desc(), PermissionLog.id.desc())
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE)
    ).all()
    items = [
        {
            "id": log.id,
            "kind": log.kind,
            "target_role": log.target_role,
            "target_user_id": log.target_user_id,
            "target_login_id": target_login_id,
            "menu": menu_code,
            "menu_name": menu_name,
            "action": log.action,
            "change_type": log.change_type,
            "before_value": log.before_value,
            "after_value": log.after_value,
            "actor_id": log.actor_id,
            "actor_login_id": actor_login_id,
            "created_at": log.created_at,
        }
        for log, target_login_id, menu_code, menu_name, actor_login_id in rows
    ]
    return {"items": items, "total": total, "page": page, "size": PAGE_SIZE}
