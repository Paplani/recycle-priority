"""로그인 상태(sessions 표). 끝나는 때 = 마지막으로 사람이 한 요청 + 8시간"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core import clock
from app.core.security import new_token, sha256
from app.core.session_cookie import SESSION_SECONDS
from app.models import LoginSession, User


@dataclass(frozen=True)
class CurrentLogin:
    session_id: int
    expires_at: datetime
    csrf_token: str
    user_id: int
    login_id: str
    display_name: str
    role: str


def _end_time() -> datetime:
    return clock.now_kst() + timedelta(seconds=SESSION_SECONDS)


def start(db: Session, user: User) -> str:
    """새 로그인을 저장하고 쿠키에 넣을 토큰을 준다."""
    token = new_token()
    db.add(
        LoginSession(
            token_hash=sha256(token), csrf_token=new_token(), user_id=user.id, expires_at=_end_time()
        )
    )
    return token


def find(db: Session, token: str) -> CurrentLogin | None:
    row = db.execute(
        select(LoginSession, User)
        .join(User, User.id == LoginSession.user_id)
        .where(
            LoginSession.token_hash == sha256(token),
            LoginSession.revoked_at.is_(None),
            LoginSession.expires_at > clock.now_kst(),
            User.status == "ACTIVE",
        )
    ).one_or_none()
    if row is None:
        return None
    session, user = row
    return CurrentLogin(
        session_id=session.id,
        expires_at=session.expires_at,
        csrf_token=session.csrf_token,
        user_id=user.id,
        login_id=user.login_id,
        display_name=user.display_name,
        role=user.role,
    )


def extend(db: Session, login: CurrentLogin) -> bool:
    """8시간으로 늘린다. 그사이 끝난 로그인이면 False."""
    end = _end_time()
    if end <= login.expires_at:  # 같은 초에 이미 늘렸다
        return True
    result = db.execute(
        update(LoginSession)
        .where(
            LoginSession.id == login.session_id,
            LoginSession.revoked_at.is_(None),
            LoginSession.expires_at > clock.now_kst(),
        )
        .values(expires_at=end)
    )
    return result.rowcount == 1


def is_alive(db: Session, session_id: int) -> bool:
    return db.scalar(select(LoginSession.revoked_at).where(LoginSession.id == session_id)) is None


def end(db: Session, session_id: int) -> None:
    db.execute(
        update(LoginSession).where(LoginSession.id == session_id).values(revoked_at=clock.now_kst())
    )


def end_all(db: Session, user_id: int, keep_session_id: int | None = None) -> None:
    """그 회원의 로그인을 모두 끝낸다. keep_session_id만 남긴다."""
    statement = update(LoginSession).where(
        LoginSession.user_id == user_id, LoginSession.revoked_at.is_(None)
    )
    if keep_session_id is not None:
        statement = statement.where(LoginSession.id != keep_session_id)
    db.execute(statement.values(revoked_at=clock.now_kst()))
