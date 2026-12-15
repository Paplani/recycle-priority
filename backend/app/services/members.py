"""회원: 가입, 내 정보, 비밀번호 변경"""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import hash_password, verify_password
from app.models import User
from app.services import sessions
from app.services.sessions import CurrentLogin


def add(db: Session, user: User) -> None:
    """회원을 넣는다. 겹치는 것은 DB 제약이 막는다."""
    login_id, email = user.login_id, user.email
    try:
        with db.begin_nested():
            db.add(user)
            db.flush()
    except IntegrityError:
        if db.scalar(select(User.id).where(User.login_id == login_id)) is not None:
            raise AppError("DUPLICATE_LOGIN_ID", field="login_id") from None
        if email is not None and db.scalar(select(User.id).where(User.email == email)) is not None:
            raise AppError("DUPLICATE_EMAIL", field="email") from None
        raise


def sign_up(
    db: Session, *, login_id: str, display_name: str, email: str, phone: str | None, password: str
) -> str:
    add(
        db,
        User(
            login_id=login_id,
            display_name=display_name,
            email=email,
            phone=phone,
            password_hash=hash_password(password),
            role="USER",
            status="ACTIVE",
            join_route="SELF",
        ),
    )
    return login_id


def get_me(db: Session, login: CurrentLogin) -> User:
    return db.scalars(select(User).where(User.id == login.user_id)).one()


def _hold_me(db: Session, login: CurrentLogin) -> User:
    """내 줄을 잠그고 다시 읽는다. 그사이 로그인이 끝났거나 계정이 꺼졌으면 401."""
    statement = select(User).where(User.id == login.user_id).with_for_update()
    user = db.scalars(statement.execution_options(populate_existing=True)).one()
    if user.status != "ACTIVE" or not sessions.is_alive(db, login.session_id):
        raise AppError("UNAUTHENTICATED")
    return user


def update_me(
    db: Session, login: CurrentLogin, *, display_name: str, email: str, phone: str | None
) -> User:
    user = _hold_me(db, login)
    user.display_name, user.email, user.phone = display_name, email, phone
    try:
        db.flush()
    except IntegrityError:
        # 이 저장에서 겹칠 수 있는 칸은 이메일뿐이다. 다른 이유면 500으로 둔다.
        db.rollback()
        if db.scalar(select(User.id).where(User.email == email, User.id != login.user_id)) is None:
            raise
        raise AppError("DUPLICATE_EMAIL", field="email") from None
    return user


def change_password(
    db: Session, login: CurrentLogin, *, current_password: str, new_password: str
) -> None:
    user = _hold_me(db, login)
    if not verify_password(current_password, user.password_hash):
        raise AppError("CURRENT_PASSWORD_MISMATCH", field="current_password")
    user.password_hash = hash_password(new_password)
    sessions.end_all(db, user.id, keep_session_id=login.session_id)
