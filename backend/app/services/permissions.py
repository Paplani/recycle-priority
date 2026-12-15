"""메뉴와 실행권. 켜진 메뉴 = 메뉴가 켜져 있고 접근과 조회가 모두 켜진 것(Q-118)"""

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Menu, RolePermission
from app.models.base import ACTIONS


@dataclass(frozen=True)
class OpenMenu:
    code: str
    name: str
    path: str | None
    area: str
    in_nav: bool
    actions: list[str]


def can(db: Session, role: str, menu_code: str, action: str) -> bool:
    """메뉴가 켜져 있고, 접근과 그 기능이 모두 켜져 있는지"""
    granted = db.scalars(
        select(RolePermission.action)
        .join(Menu, Menu.id == RolePermission.menu_id)
        .where(
            Menu.code == menu_code,
            Menu.is_active.is_(True),
            RolePermission.role == role,
            RolePermission.granted.is_(True),
        )
    ).all()
    return {"ACCESS", action} <= set(granted)


def open_menus(db: Session, role: str) -> list[OpenMenu]:
    rows = db.execute(
        select(Menu, RolePermission.action)
        .join(RolePermission, RolePermission.menu_id == Menu.id)
        .where(
            Menu.is_active.is_(True), RolePermission.role == role, RolePermission.granted.is_(True)
        )
        .order_by(Menu.sort_order, Menu.id)
    ).all()
    menus: dict[int, Menu] = {}
    actions: dict[int, set[str]] = {}
    for menu, action in rows:
        menus[menu.id] = menu
        actions.setdefault(menu.id, set()).add(action)
    return [
        OpenMenu(
            code=menu.code,
            name=menu.name,
            path=menu.path,
            area=menu.area,
            in_nav=menu.in_nav,
            actions=[action for action in ACTIONS if action in actions[menu_id]],
        )
        for menu_id, menu in menus.items()
        if {"ACCESS", "READ"} <= actions[menu_id]
    ]


def first_path(role: str, menus: list[OpenMenu]) -> str | None:
    """관리자는 관리자 메뉴 중 첫째 → 대시보드 → 주소가 있는 메뉴 중 첫째. 사용자는 대시보드부터 본다."""
    with_path = [menu for menu in menus if menu.path is not None]
    admin = [menu for menu in with_path if menu.area == "ADMIN" and role != "USER"]
    dashboard = [menu for menu in with_path if menu.code == "DASHBOARD"]
    return next((menu.path for menu in [*admin, *dashboard, *with_path]), None)
