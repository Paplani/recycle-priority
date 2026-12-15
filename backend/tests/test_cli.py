"""서버 명령: 첫 최고관리자, 시험 계정, 최고관리자 더하기·끄기·켜기·낮추기·비밀번호(설계.md 4.8절)"""

import getpass
import os
import subprocess
import sys

import pytest
from sqlalchemy import select

from app import cli
from app.core import db as app_db
from app.core.config import BACKEND_DIR
from app.core.db import transaction
from app.models import MemberLog, PermissionLog, User
from tests.conftest import NEW_PASSWORD, PASSWORD

NAMES = ("SUPERADMIN_LOGIN_ID", "SUPERADMIN_PASSWORD", "TEST_ACCOUNT_PASSWORD")


@pytest.fixture(autouse=True)
def no_env(monkeypatch, members_db):
    for name in NAMES:
        monkeypatch.delenv(name, raising=False)


def users() -> dict[str, User]:
    with transaction() as db:
        return {user.login_id: user for user in db.scalars(select(User))}


@pytest.fixture
def superadmin_env(monkeypatch):
    monkeypatch.setenv("SUPERADMIN_LOGIN_ID", "Boss_1")
    monkeypatch.setenv("SUPERADMIN_PASSWORD", PASSWORD)


def test_첫_최고관리자(superadmin_env, browser, capsys):
    assert cli.main(["init-superadmin"]) == 0
    boss = users()["boss_1"]
    assert (boss.role, boss.status, boss.join_route, boss.email) == ("SUPER", "ACTIVE", "ADMIN", None)
    assert boss.password_hash.startswith("$argon2id$")
    with transaction() as db:
        log = db.scalars(select(MemberLog)).one()
    assert (log.target_user_id, log.actor_user_id, log.action) == (boss.id, None, "CREATE")
    out = capsys.readouterr()
    assert "만들었습니다: boss_1" in out.out
    assert PASSWORD not in out.out + out.err
    assert browser("boss_1").get("/api/me").json()["email"] is None


def test_다시_실행해도_그대로다(superadmin_env, monkeypatch, capsys):
    cli.main(["init-superadmin"])
    before = users()["boss_1"].password_hash
    monkeypatch.setenv("SUPERADMIN_PASSWORD", "another password 9")
    for login_id in ("boss_1", "boss_2"):  # 아이디가 달라도
        monkeypatch.setenv("SUPERADMIN_LOGIN_ID", login_id)
        assert cli.main(["init-superadmin"]) == 0
        assert "이미 있습니다" in capsys.readouterr().out
    assert list(users()) == ["boss_1"]
    assert users()["boss_1"].password_hash == before
    # 값을 주지 않아도 묻지 않고 끝난다.
    monkeypatch.delenv("SUPERADMIN_LOGIN_ID")
    monkeypatch.delenv("SUPERADMIN_PASSWORD")
    assert cli.main(["init-superadmin"]) == 0


def test_꺼진_최고관리자만_있어도_만들지_않는다(make_user, superadmin_env):
    make_user("old_boss", "SUPER", status="INACTIVE")
    assert cli.main(["init-superadmin"]) == 0
    assert list(users()) == ["old_boss"]


@pytest.mark.parametrize(
    ("login_id", "password", "message"),
    [
        ("abc", PASSWORD, "아이디: 4자 이상 입력하세요"),
        ("한글아이디", PASSWORD, "아이디: 입력한 값을 확인해 주세요"),
        ("boss_1", "short", "비밀번호: 비밀번호는 12~128자로 입력하세요"),
        ("kim01", PASSWORD, "kim01: 이미 쓰는 아이디입니다"),
    ],
)
def test_잘못된_값이면_만들지_않는다(make_user, monkeypatch, capsys, login_id, password, message):
    make_user("kim01")
    monkeypatch.setenv("SUPERADMIN_LOGIN_ID", login_id)
    monkeypatch.setenv("SUPERADMIN_PASSWORD", password)
    assert cli.main(["init-superadmin"]) == 1
    assert capsys.readouterr().err.strip() == message
    assert list(users()) == ["kim01"]
    assert users()["kim01"].role == "USER"


def typed(monkeypatch, *passwords):
    answers = iter(passwords)
    monkeypatch.setattr(sys.stdin, "isatty", lambda: True, raising=False)
    monkeypatch.setattr("builtins.input", lambda _prompt: "boss_1")
    monkeypatch.setattr(getpass, "getpass", lambda _prompt: next(answers))


def test_값을_물어본다(monkeypatch, capsys):
    typed(monkeypatch, PASSWORD, PASSWORD + "x")
    assert cli.main(["init-superadmin"]) == 1
    assert "확인값이 다릅니다" in capsys.readouterr().err
    assert users() == {}
    typed(monkeypatch, PASSWORD, PASSWORD)
    assert cli.main(["init-superadmin"]) == 0
    assert list(users()) == ["boss_1"]


def test_터미널이_아니면_묻지_않고_멈춘다(monkeypatch, capsys):
    monkeypatch.setattr(sys.stdin, "isatty", lambda: False, raising=False)
    assert cli.main(["init-superadmin"]) == 1
    assert "SUPERADMIN_LOGIN_ID" in capsys.readouterr().err


def test_시험_계정(monkeypatch, browser, capsys):
    monkeypatch.setenv("TEST_ACCOUNT_PASSWORD", PASSWORD)
    assert cli.main(["create-test-accounts"]) == 0
    roles = {"test_super": "SUPER", "test_middle": "MIDDLE", "test_general": "GENERAL", "test_user": "USER"}
    assert {name: user.role for name, user in users().items()} == roles
    for login_id, role in roles.items():
        assert browser(login_id).get("/api/auth/me").json()["user"]["role"] == role
    out = capsys.readouterr().out
    assert out.count("만듦") == 4 and PASSWORD not in out


def test_시험_계정이_이미_있으면_그대로_둔다(make_user, monkeypatch, capsys):
    make_user("test_user")
    before = users()["test_user"].password_hash
    monkeypatch.setenv("TEST_ACCOUNT_PASSWORD", "another password 9")
    assert cli.main(["create-test-accounts"]) == 0
    assert "그대로 둠: test_user" in capsys.readouterr().out
    assert users()["test_user"].password_hash == before
    assert len(users()) == 4
    # 모두 있으면 비밀번호를 묻지 않는다.
    monkeypatch.delenv("TEST_ACCOUNT_PASSWORD")
    assert cli.main(["create-test-accounts"]) == 0
    assert capsys.readouterr().out.count("그대로 둠") == 4


def test_명령의_오류에_내부_내용이_없다(engine, superadmin_env, capsys, caplog):
    from tests.test_auth import broken_engine

    app_db.set_engine(broken_engine())
    try:
        assert cli.main(["init-superadmin"]) == 1
    finally:
        app_db.set_engine(engine)
    out = capsys.readouterr()
    assert out.err.strip() == "명령을 끝내지 못했습니다. backend/logs/app.log를 확인하세요."
    for text in (out.out, out.err, caplog.text):
        assert PASSWORD not in text and "127.0.0.1" not in text and "SELECT" not in text


def test_없는_명령(capsys):
    with pytest.raises(SystemExit) as stop:
        cli.main(["no-such"])
    assert stop.value.code == 2


def test_모듈로_실행된다():
    done = subprocess.run(
        [sys.executable, "-m", "app.cli", "--help"], cwd=BACKEND_DIR, env=os.environ, capture_output=True, text=True
    )
    assert done.returncode == 0
    for name in cli.COMMANDS:
        assert name in done.stdout
    assert "enable-superadmin" in cli.COMMANDS


# ---------- 최고관리자 더하기·끄기·켜기·낮추기·비밀번호 ----------

LAST_SUPER = "LAST_SUPER_ADMIN: 최고관리자는 한 명 이상 있어야 합니다"


def logs_of(user_id: int) -> list[tuple[int | None, str, str | None]]:
    with transaction() as db:
        found = db.scalars(select(MemberLog).where(MemberLog.target_user_id == user_id).order_by(MemberLog.id))
        return [(log.actor_user_id, log.action, log.changed_fields) for log in found]


@pytest.fixture
def bosses(make_user):
    """켜진 최고관리자 둘과 사용자 하나"""
    return {"boss1": make_user("boss1", "SUPER"), "boss2": make_user("boss2", "SUPER"), "user1": make_user("user1")}


def test_최고관리자를_더한다(make_user, monkeypatch, browser, capsys):
    make_user("boss1", "SUPER")
    monkeypatch.setenv("SUPERADMIN_LOGIN_ID", "Boss_2")
    monkeypatch.setenv("SUPERADMIN_PASSWORD", PASSWORD)
    assert cli.main(["add-superadmin"]) == 0
    added = users()["boss_2"]
    assert (added.role, added.status, added.join_route) == ("SUPER", "ACTIVE", "ADMIN")
    assert logs_of(added.id) == [(None, "CREATE", None)]
    assert browser("boss_2").get("/api/auth/me").json()["user"]["role"] == "SUPER"
    out = capsys.readouterr()
    assert "더했습니다: boss_2" in out.out and PASSWORD not in out.out + out.err


def test_있는_아이디로는_더하지_않는다(make_user, monkeypatch, capsys):
    make_user("user1")
    monkeypatch.setenv("SUPERADMIN_LOGIN_ID", "user1")
    monkeypatch.setenv("SUPERADMIN_PASSWORD", PASSWORD)
    assert cli.main(["add-superadmin"]) == 1
    assert capsys.readouterr().err.strip() == "user1: 이미 쓰는 아이디입니다"
    assert users()["user1"].role == "USER"  # 있는 회원을 올리지 않는다


def test_마지막_최고관리자는_끄거나_낮출_수_없다(make_user, capsys):
    boss = make_user("boss1", "SUPER")
    make_user("boss2", "SUPER", status="INACTIVE")  # 꺼진 최고관리자는 세지 않는다
    for argv in (["disable-superadmin", "boss1"], ["demote-superadmin", "boss1", "MIDDLE"]):
        assert cli.main(argv) == 1
        assert capsys.readouterr().err.strip() == LAST_SUPER
    found = users()["boss1"]
    assert (found.role, found.status) == ("SUPER", "ACTIVE")
    assert logs_of(boss) == []


def test_최고관리자를_끄면_로그인이_끝나고_화면의_S11이_409가_된다(bosses, browser, capsys):
    other, me = browser("boss2"), browser("boss1")
    path = f"/api/admin/members/{bosses['boss1']}/status"
    assert me.send("POST", path, {"active": False}).json()["code"] == "FORBIDDEN"  # 둘이면 403
    assert cli.main(["disable-superadmin", "BOSS2"]) == 0
    assert "껐습니다: boss2" in capsys.readouterr().out
    assert users()["boss2"].status == "INACTIVE"
    assert other.get("/api/auth/me").status_code == 401
    assert browser().log_in("boss2").json()["code"] == "LOGIN_FAILED"
    assert logs_of(bosses["boss2"]) == [(None, "DEACTIVATE", "status")]
    # 이제 boss1이 마지막 한 명이다.
    answer = me.send("POST", path, {"active": False})
    assert (answer.status_code, answer.json()["code"]) == (409, "LAST_SUPER_ADMIN")
    # 이미 꺼진 최고관리자를 또 끄면 아무것도 하지 않는다.
    assert cli.main(["disable-superadmin", "boss2"]) == 0
    assert "이미 꺼져 있습니다: boss2" in capsys.readouterr().out
    assert len(logs_of(bosses["boss2"])) == 1


def test_Q159_꺼진_최고관리자를_다시_켠다(make_user, browser, capsys):
    make_user("boss1", "SUPER")
    boss2 = make_user("boss2", "SUPER", status="INACTIVE")
    assert cli.main(["enable-superadmin", "boss2"]) == 0
    assert "켰습니다: boss2" in capsys.readouterr().out
    assert users()["boss2"].status == "ACTIVE"
    assert logs_of(boss2) == [(None, "ACTIVATE", "status")]
    assert browser("boss2").get("/api/auth/me").json()["user"]["role"] == "SUPER"
    # 이미 켜져 있으면 아무것도 하지 않고 알린다.
    assert cli.main(["enable-superadmin", "boss2"]) == 0
    assert "이미 켜져 있습니다: boss2" in capsys.readouterr().out
    assert len(logs_of(boss2)) == 1


def test_Q159_최고관리자가_아니거나_지운_회원이면_멈춘다(make_user, capsys):
    make_user("boss1", "SUPER")
    make_user("user1", "USER", status="INACTIVE")
    make_user("gone1", "SUPER", status="DELETED")  # 지운 회원은 되돌리지 않는다(FR-29)
    for login_id in ("user1", "gone1", "nobody"):
        assert cli.main(["enable-superadmin", login_id]) == 1
        assert capsys.readouterr().err.strip() == f"{login_id}: 최고관리자를 찾을 수 없습니다."
    found = users()
    assert (found["user1"].status, found["gone1"].status) == ("INACTIVE", "DELETED")
    with transaction() as db:
        assert db.scalars(select(MemberLog)).all() == []


def test_최고관리자를_낮춘다(bosses, browser, capsys):
    other = browser("boss2")
    assert cli.main(["demote-superadmin", "boss2", "MIDDLE"]) == 0
    assert "역할을 바꿨습니다: boss2 → MIDDLE" in capsys.readouterr().out
    assert users()["boss2"].role == "MIDDLE"
    assert logs_of(bosses["boss2"]) == [(None, "ROLE_CHANGE", "role")]
    with transaction() as db:
        log = db.scalars(select(PermissionLog)).one()
    assert (log.kind, log.target_user_id, log.change_type, log.before_value, log.after_value, log.actor_id) == (
        "ROLE", bosses["boss2"], "CHANGE", "SUPER", "MIDDLE", None,
    )  # fmt: skip
    assert other.get("/api/auth/me").json()["user"]["role"] == "MIDDLE"  # 다음 요청부터 새 역할
    # 이제 최고관리자가 아니다.
    assert cli.main(["demote-superadmin", "boss2", "USER"]) == 1
    assert capsys.readouterr().err.strip() == "boss2: 최고관리자를 찾을 수 없습니다."
    assert cli.main(["demote-superadmin", "user1", "GENERAL"]) == 1
    assert users()["user1"].role == "USER"


def test_낮출_역할은_아래_세_역할만(bosses):
    for role in ("SUPER", "ADMIN"):
        with pytest.raises(SystemExit) as stop:
            cli.main(["demote-superadmin", "boss2", role])
        assert stop.value.code == 2
    assert users()["boss2"].role == "SUPER"


def test_최고관리자의_비밀번호를_정한다(bosses, monkeypatch, browser, capsys):
    before = browser("boss2")
    monkeypatch.setenv("SUPERADMIN_PASSWORD", NEW_PASSWORD)
    assert cli.main(["set-superadmin-password", "boss2"]) == 0
    out = capsys.readouterr()
    assert "비밀번호를 정했습니다: boss2" in out.out and NEW_PASSWORD not in out.out + out.err
    assert before.get("/api/auth/me").status_code == 401  # 로그인을 모두 끝냄
    assert browser().log_in("boss2", PASSWORD).json()["code"] == "LOGIN_FAILED"
    assert browser().log_in("boss2", NEW_PASSWORD).status_code == 200
    assert logs_of(bosses["boss2"]) == [(None, "PASSWORD_ISSUE", "password_hash")]


def test_최고관리자가_아니면_비밀번호를_묻지_않고_멈춘다(bosses, monkeypatch, capsys):
    monkeypatch.setattr(sys.stdin, "isatty", lambda: False, raising=False)
    before = users()["user1"].password_hash
    assert cli.main(["set-superadmin-password", "user1"]) == 1
    assert capsys.readouterr().err.strip() == "user1: 최고관리자를 찾을 수 없습니다."
    assert users()["user1"].password_hash == before and logs_of(bosses["user1"]) == []
    # 최고관리자이고 값이 없으면 터미널이 아니어서 멈춘다.
    assert cli.main(["set-superadmin-password", "boss2"]) == 1
    assert "SUPERADMIN_PASSWORD" in capsys.readouterr().err
    assert logs_of(bosses["boss2"]) == []
