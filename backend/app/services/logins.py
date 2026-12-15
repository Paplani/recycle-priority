"""로그인, 로그인 잠금, 로그인한 사람의 상태"""

from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert
from sqlalchemy.orm import Session

from app.core import clock
from app.core.db import transaction
from app.core.errors import AppError
from app.core.error_codes import ERRORS, MSG_LOGIN_FAILED_LAST
from app.core.security import sha256, verify_password
from app.models import LoginLock, User
from app.services import permissions, results, sessions
from app.services.permissions import OpenMenu

MAX_FAILS = 5
LOCK_TIME = timedelta(minutes=10)


@dataclass(frozen=True)
class Me:
    id: int
    login_id: str
    display_name: str
    role: str
    menus: list[OpenMenu]
    first_path: str | None


def describe_me(db: Session, user_id: int, login_id: str, display_name: str, role: str) -> Me:
    menus = permissions.open_menus(db, role)
    return Me(user_id, login_id, display_name, role, menus, permissions.first_path(role, menus))


def _locked(seconds: int) -> AppError:
    minutes, rest = divmod(seconds, 60)
    parts = [f"{minutes}분"] if minutes else []
    if rest or not parts:
        parts.append(f"{rest}초")
    message = ERRORS["LOGIN_LOCKED"].message.format(remaining=" ".join(parts))
    return AppError("LOGIN_LOCKED", message=message, retry_after_seconds=seconds)


def _hold_lock_row(db: Session, login_id: str) -> LoginLock:
    """그 아이디의 줄을 잠근다. 같은 아이디의 로그인은 하나씩 한다. 없는 아이디도 똑같다."""
    key = sha256(login_id)
    new_row = insert(LoginLock).values(login_key=key, fail_count=0, updated_at=clock.now_kst())
    db.execute(new_row.on_duplicate_key_update(login_key=key))
    return db.scalars(
        select(LoginLock).where(LoginLock.login_key == key).with_for_update()
    ).one()


def _try_login(db: Session, login_id: str, password: str) -> tuple[str, Me] | AppError:
    lock = _hold_lock_row(db, login_id)
    now = clock.now_kst()
    if lock.locked_until is not None:
        if lock.locked_until > now:
            return _locked(int((lock.locked_until - now).total_seconds()))
        lock.fail_count, lock.locked_until = 0, None

    # 회원도 잠근다. 확인하는 동안 비밀번호가 바뀌거나 계정이 꺼지지 않게 한다.
    user = db.scalars(select(User).where(User.login_id == login_id).with_for_update()).one_or_none()
    matched = verify_password(password, user.password_hash if user else None)
    # 꺼진 계정도 틀린 것과 똑같이 센다. 계정 상태를 알 수 없게 한다.
    if user is None or not matched or user.status != "ACTIVE":
        lock.fail_count += 1
        if lock.fail_count >= MAX_FAILS:
            lock.locked_until = clock.now_kst() + LOCK_TIME
            return _locked(int(LOCK_TIME.total_seconds()))
        if lock.fail_count == MAX_FAILS - 1:
            # 다음 한 번이면 잠긴다고 알린다(설계.md 4.2절, Q-204). 없는 아이디도 같다.
            return AppError("LOGIN_FAILED", message=MSG_LOGIN_FAILED_LAST)
        return AppError("LOGIN_FAILED")

    lock.fail_count = 0
    token = sessions.start(db, user)
    return token, describe_me(db, user.id, user.login_id, user.display_name, user.role)


def login(login_id: str, password: str) -> tuple[str, Me]:
    """(쿠키에 넣을 토큰, 로그인 상태). 틀린 횟수는 저장해야 하므로 저장한 뒤에 오류를 던진다."""
    with transaction() as db:
        result = _try_login(db, login_id, password)
    if isinstance(result, AppError):
        raise result
    return result


def logout(session_id: int, user_id: int) -> None:
    """저장까지 끝낸다. 저장하지 못했는데 쿠키를 지우는 일을 막는다.

    올리던 결과 묶음도 버린다(설계.md 3.3절 나가기). Excel은 저장한 뒤에 지운다.
    """
    with transaction() as db:
        sessions.end(db, session_id)
        results.discard_open(db, user_id)
    results.tidy_after("logout")
