"""첫 최고관리자와 시험 계정"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cli.console import CommandError, hold_commands, read_login_id, read_password
from app.core.db import transaction
from app.core.errors import AppError
from app.core.security import hash_password
from app.models import MemberLog, User
from app.services import authority, member_admin, members

# (아이디, 표시 이름, 역할)
TEST_ACCOUNTS = [
    ("test_super", "시험 최고관리자", "SUPER"),
    ("test_middle", "시험 중간관리자", "MIDDLE"),
    ("test_general", "시험 일반관리자", "GENERAL"),
    ("test_user", "시험 사용자", "USER"),
]


def _add(db: Session, login_id: str, display_name: str, role: str, password: str) -> None:
    user = User(
        login_id=login_id,
        display_name=display_name,
        password_hash=hash_password(password),
        role=role,
        status="ACTIVE",
        join_route="ADMIN",
    )
    try:
        members.add(db, user)
    except AppError as error:
        raise CommandError(f"{login_id}: {error.message}") from None
    db.add(MemberLog(target_user_id=user.id, action="CREATE"))


def _has_superadmin(db: Session) -> bool:
    return db.scalar(select(User.id).where(User.role == "SUPER").limit(1)) is not None


def init_superadmin() -> None:
    exists_text = "최고관리자가 이미 있습니다. 아무것도 하지 않았습니다."
    with transaction() as db:
        exists = _has_superadmin(db)
    if exists:
        print(exists_text)
        return
    login_id = read_login_id("SUPERADMIN_LOGIN_ID")
    password = read_password("SUPERADMIN_PASSWORD")
    with transaction() as db:
        hold_commands(db)
        exists = _has_superadmin(db)
        if not exists:
            _add(db, login_id, "최고관리자", "SUPER", password)
    print(exists_text if exists else f"최고관리자를 만들었습니다: {login_id}")


def _existing(db: Session) -> set[str]:
    names = [login_id for login_id, _, _ in TEST_ACCOUNTS]
    return set(db.scalars(select(User.login_id).where(User.login_id.in_(names))))


def create_test_accounts() -> None:
    with transaction() as db:
        existing = _existing(db)
    if len(existing) < len(TEST_ACCOUNTS):
        password = read_password("TEST_ACCOUNT_PASSWORD")
        with transaction() as db:
            hold_commands(db)
            existing = _existing(db)
            for login_id, display_name, role in TEST_ACCOUNTS:
                if login_id not in existing:
                    _add(db, login_id, display_name, role, password)
    for login_id, display_name, _ in TEST_ACCOUNTS:
        print(f"{'그대로 둠' if login_id in existing else '만듦'}: {login_id} ({display_name})")


# ---------- 최고관리자(설계.md 4.8절). 화면에서는 못 하고 서버 명령으로만 한다(FR-23, Q-86) ----------

LOWER_ROLES = ("MIDDLE", "GENERAL", "USER")


def add_superadmin() -> None:
    """새 최고관리자 계정을 더한다. 있는 회원을 올리지는 않는다."""
    login_id = read_login_id("SUPERADMIN_LOGIN_ID")
    password = read_password("SUPERADMIN_PASSWORD")
    with transaction() as db:
        hold_commands(db)
        _add(db, login_id, "최고관리자", "SUPER", password)
    print(f"최고관리자를 더했습니다: {login_id}")


def _hold_superadmin(db: Session, login_id: str) -> User:
    """명령끼리 겹치지 않게 잠근 뒤, 켜진 최고관리자 → 대상 순서로 잠근다(화면 쪽과 같은 순서)."""
    hold_commands(db)
    authority.hold_active_superadmins(db)
    user = db.scalars(
        select(User).where(User.login_id == login_id.strip().lower()).with_for_update()
    ).one_or_none()
    if user is None or user.role != "SUPER" or user.status == "DELETED":
        raise CommandError(f"{login_id}: 최고관리자를 찾을 수 없습니다.")
    return user


def disable_superadmin(login_id: str) -> None:
    with transaction() as db:
        user = _hold_superadmin(db, login_id)
        authority.refuse_last_superadmin(db, user)
        changed = user.status == "ACTIVE"
        if changed:
            member_admin.deactivate(db, user, None)
    print(f"최고관리자를 껐습니다: {user.login_id}" if changed else f"이미 꺼져 있습니다: {user.login_id}")


def enable_superadmin(login_id: str) -> None:
    """꺼진 최고관리자를 다시 켠다(Q-159). 지운 회원은 되돌리지 않는다(FR-29)."""
    with transaction() as db:
        user = _hold_superadmin(db, login_id)
        changed = user.status != "ACTIVE"
        if changed:
            member_admin.activate(db, user, None)
    print(f"최고관리자를 켰습니다: {user.login_id}" if changed else f"이미 켜져 있습니다: {user.login_id}")


def demote_superadmin(login_id: str, role: str) -> None:
    if role not in LOWER_ROLES:
        raise CommandError(f"역할: {', '.join(LOWER_ROLES)} 중 하나를 쓰세요.")
    with transaction() as db:
        user = _hold_superadmin(db, login_id)
        authority.refuse_last_superadmin(db, user)
        member_admin.change_role(db, user, role, None)
    print(f"역할을 바꿨습니다: {user.login_id} → {role}")


def set_superadmin_password(login_id: str) -> None:
    """그 최고관리자의 로그인을 모두 끝낸다."""
    with transaction() as db:
        _hold_superadmin(db, login_id)  # 비밀번호를 묻기 전에 있는지 먼저 본다
    password = read_password("SUPERADMIN_PASSWORD")
    with transaction() as db:
        user = _hold_superadmin(db, login_id)
        member_admin.issue_password_of(db, user, password, None)
    print(f"비밀번호를 정했습니다: {user.login_id}")
