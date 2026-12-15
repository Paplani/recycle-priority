"""서버 명령이 함께 쓰는 것. 입력 값은 환경 변수에서 먼저 찾고, 없으면 물어본다."""

import getpass
import os
import sys
from collections.abc import Callable

from pydantic_core import PydanticCustomError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.error_codes import MSG_PASSWORD_CONFIRM
from app.models import Menu
from app.schemas.member import check_login_id, check_password


class CommandError(Exception):
    """사용자에게 그대로 보이는 글"""


def hold_commands(db: Session) -> None:
    """DB에 쓰는 명령이 동시에 돌지 않게, 지울 수 없는 메뉴의 줄을 잠근다."""
    db.execute(select(Menu.id).where(Menu.code == "PERMISSIONS").with_for_update()).one()


def _check(label: str, check: Callable[[str], str], value: str) -> str:
    try:
        return check(value)
    except PydanticCustomError as error:
        raise CommandError(f"{label}: {error.message()}") from None


def _need_terminal(env_name: str) -> None:
    # 터미널이 아니면 비밀번호가 화면에 보일 수 있다.
    if not sys.stdin.isatty():
        raise CommandError(f"터미널에서 실행하거나 환경 변수 {env_name}을(를) 정하세요.")


def read_login_id(env_name: str) -> str:
    value = os.environ.get(env_name)
    if not value:
        _need_terminal(env_name)
        value = input("아이디: ")
    return _check("아이디", check_login_id, value)


def read_password(env_name: str) -> str:
    value = os.environ.get(env_name)
    if value:
        return _check("비밀번호", check_password, value)
    _need_terminal(env_name)
    value = _check("비밀번호", check_password, getpass.getpass("비밀번호(화면에 보이지 않음): "))
    if getpass.getpass("비밀번호 확인: ") != value:
        raise CommandError(f"비밀번호 확인: {MSG_PASSWORD_CONFIRM}")
    return value
