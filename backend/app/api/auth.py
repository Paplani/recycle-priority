"""가입, 로그인, 로그아웃, 로그인 상태(설계.md 4.2절)"""

from typing import Any

from fastapi import Depends, Request, Response

from app.core.auth import Login, check_origin
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.core.session_cookie import drop_cookie, send_cookie
from app.schemas.common import NoFields
from app.schemas.member import CsrfOut, LoginIn, MeOut, SignupIn, SignupOut
from app.services import logins, members

router = new_router("/api/auth", "로그인")


def _me_out(me: logins.Me) -> dict[str, Any]:
    return {"user": me, "menus": me.menus, "first_path": me.first_path}


@router.post(
    "/signup",
    status_code=201,
    response_model=SignupOut,
    dependencies=[Depends(check_origin)],
    responses=error_responses(
        "VALIDATION_ERROR", "ORIGIN_NOT_ALLOWED", "DUPLICATE_LOGIN_ID", "DUPLICATE_EMAIL", "INTERNAL_ERROR"
    ),
)
def sign_up(body: SignupIn, db: DbSession) -> Any:
    login_id = members.sign_up(
        db,
        login_id=body.login_id,
        display_name=body.display_name,
        email=body.email,
        phone=body.phone,
        password=body.password,
    )
    return {"login_id": login_id}


@router.post(
    "/login",
    response_model=MeOut,
    dependencies=[Depends(check_origin)],
    responses=error_responses(
        "VALIDATION_ERROR", "LOGIN_FAILED", "ORIGIN_NOT_ALLOWED", "LOGIN_LOCKED", "INTERNAL_ERROR"
    ),
)
def log_in(body: LoginIn, request: Request) -> Any:
    token, me = logins.login(body.login_id, body.password)
    send_cookie(request, token)
    return _me_out(me)


@router.get(
    "/me", response_model=MeOut, responses=error_responses("UNAUTHENTICATED", "INTERNAL_ERROR")
)
def get_login_state(login: Login, db: DbSession) -> Any:
    return _me_out(
        logins.describe_me(db, login.user_id, login.login_id, login.display_name, login.role)
    )


@router.get(
    "/csrf", response_model=CsrfOut, responses=error_responses("UNAUTHENTICATED", "INTERNAL_ERROR")
)
def get_csrf_token(login: Login, response: Response) -> Any:
    response.headers["Cache-Control"] = "no-store"
    return {"csrf_token": login.csrf_token}


@router.post(
    "/logout",
    status_code=204,
    responses=error_responses("VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "INTERNAL_ERROR"),
)
def log_out(login: Login, request: Request, body: NoFields = None) -> None:
    logins.logout(login.session_id, login.user_id)
    drop_cookie(request)
