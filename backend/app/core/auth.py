"""요청한 사람을 확인한다. 순서: 로그인(401) → CSRF(403) → 메뉴와 실행권(403). 설계.md 2절"""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request, Security
from fastapi.security import APIKeyCookie

from app.core.config import get_settings
from app.core.db import DbSession, transaction
from app.core.errors import AppError
from app.core.security import same_text
from app.core.session_cookie import COOKIE_NAME, send_cookie
from app.models.base import ACTIONS
from app.services import permissions, sessions
from app.services.sessions import CurrentLogin

CSRF_HEADER = "X-CSRF-Token"
_READ_METHODS = ("GET", "HEAD", "OPTIONS")

_cookie = APIKeyCookie(name=COOKIE_NAME, auto_error=False)


def check_origin(request: Request) -> None:
    """가입과 로그인. 출처가 없는 요청(시험 도구)은 받는다(Q-98)."""
    origin = request.headers.get("origin")
    if origin is not None and origin != get_settings().frontend_origin:
        raise AppError("ORIGIN_NOT_ALLOWED")


def current_login(request: Request, token: Annotated[str | None, Security(_cookie)]) -> CurrentLogin:
    # 로그인 시간 늘리기는 본 일과 따로 된 짧은 트랜잭션이다(설계.md 1절).
    with transaction() as db:
        login = sessions.find(db, token) if token else None
        if login is None:
            raise AppError("UNAUTHENTICATED")
        if request.method not in _READ_METHODS and not same_text(
            request.headers.get(CSRF_HEADER, ""), login.csrf_token
        ):
            raise AppError("CSRF_INVALID")
        # 저절로 하는 새로고침은 늘리지 않는다.
        extends = request.query_params.get("auto") != "1"
        if extends and not sessions.extend(db, login):
            raise AppError("UNAUTHENTICATED")
    if extends:
        send_cookie(request, token)
    return login


Login = Annotated[CurrentLogin, Depends(current_login)]


def require_permission(menu_code: str, action: str) -> Callable[..., CurrentLogin]:
    """예: login: Annotated[CurrentLogin, Depends(require_permission("RESULTS", "APPLY"))]"""
    return require_any_permission((menu_code, action))


def require_any_permission(*pairs: tuple[str, str]) -> Callable[..., CurrentLogin]:
    """하나만 있어도 된다. 예: require_any_permission(("DASHBOARD", "READ"), ("BINS", "READ"))"""
    for _, action in pairs:
        if action not in ACTIONS:
            raise ValueError(f"없는 기능: {action}")

    def check(login: Login, db: DbSession) -> CurrentLogin:
        if not any(permissions.can(db, login.role, menu, action) for menu, action in pairs):
            raise AppError("FORBIDDEN")
        return login

    return check


def require_superadmin(menu_code: str) -> Callable[..., CurrentLogin]:
    """최고관리자만 하는 일(역할 바꾸기, 메뉴 설정). 그 메뉴가 켜져 있는지와 접근·조회도 함께 본다(설계.md 4.1절)."""

    def check(login: Login, db: DbSession) -> CurrentLogin:
        if login.role != "SUPER" or not permissions.can(db, login.role, menu_code, "READ"):
            raise AppError("FORBIDDEN")
        return login

    return check
