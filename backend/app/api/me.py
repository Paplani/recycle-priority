"""내 정보와 비밀번호 변경(설계.md 4.2절). 메뉴 권한과 상관없이 늘 열려 있다(Q-92)."""

from typing import Any

from app.core.auth import Login
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.member import PasswordChangeIn, ProfileIn, ProfileOut
from app.services import members

router = new_router("/api/me", "내 정보")


@router.get(
    "", response_model=ProfileOut, responses=error_responses("UNAUTHENTICATED", "INTERNAL_ERROR")
)
def get_profile(login: Login, db: DbSession) -> Any:
    return members.get_me(db, login)


@router.patch(
    "",
    response_model=ProfileOut,
    responses=error_responses(
        "VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "DUPLICATE_EMAIL", "INTERNAL_ERROR"
    ),
)
def update_profile(login: Login, body: ProfileIn, db: DbSession) -> Any:
    return members.update_me(
        db, login, display_name=body.display_name, email=body.email, phone=body.phone
    )


@router.put(
    "/password",
    status_code=204,
    responses=error_responses(
        "VALIDATION_ERROR", "CURRENT_PASSWORD_MISMATCH", "UNAUTHENTICATED", "CSRF_INVALID", "INTERNAL_ERROR"
    ),
)
def change_password(login: Login, body: PasswordChangeIn, db: DbSession) -> None:
    members.change_password(
        db, login, current_password=body.current_password, new_password=body.new_password
    )
