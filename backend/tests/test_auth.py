"""가입, 로그인, 로그아웃, 쿠키, 8시간, CSRF, 출처, 잠금"""

import json
import re
import threading

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core import db as app_db
from app.core.db import transaction
from app.core.route import ApiRoute
from app.core.security import sha256
from app.models import LoginLock, LoginSession, User
from app.services import logins, members, sessions
from tests.conftest import NEW_PASSWORD, PASSWORD

SIGNUP = {
    "login_id": "new_user",
    "display_name": "새 회원",
    "email": "new@example.com",
    "phone": "010-1234-5678",
    "password": PASSWORD,
    "password_confirm": PASSWORD,
}
UNAUTHENTICATED = {"code": "UNAUTHENTICATED", "message": "다시 로그인해 주세요"}
# Q-204 문구, 끝 문장 Q-218
CSRF_INVALID = {
    "code": "CSRF_INVALID",
    "message": "보안 확인이 끝나 저장하지 못했습니다. 새로고침한 뒤 다시 저장해 주세요. 새로고침하면 쓴 내용은 지워집니다.",
}
LOGIN_FAILED = {"code": "LOGIN_FAILED", "message": "아이디 또는 비밀번호가 맞지 않습니다"}
# 4번째 실패(다음 한 번이면 잠김, Q-204)
LOGIN_FAILED_LAST = {
    "code": "LOGIN_FAILED",
    "message": "아이디 또는 비밀번호가 맞지 않습니다. 한 번 더 틀리면 10분 동안 잠깁니다.",
}
PROFILE = {"display_name": "바꾼 이름", "email": "changed@example.com", "phone": ""}


def count_users() -> int:
    with transaction() as db:
        return db.scalar(select(func.count()).select_from(User))


def user_of(login_id: str) -> User:
    with transaction() as db:
        return db.scalars(select(User).where(User.login_id == login_id)).one()


# ---------- S-01, S-02 ----------


def test_S01_가입_로그인_내_정보_로그아웃(members_db, browser):
    me = browser()
    response = me.client.post("/api/auth/signup", json=SIGNUP)
    assert (response.status_code, response.json()) == (201, {"login_id": "new_user"})
    assert "set-cookie" not in response.headers  # 가입하면 로그인 화면으로 간다

    state = me.log_in("new_user")
    assert state.status_code == 200
    assert me.get("/api/auth/me").json() == state.json()
    profile = me.get("/api/me").json()
    assert re.fullmatch(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", profile.pop("created_at"))
    assert profile == {
        "login_id": "new_user",
        "display_name": "새 회원",
        "email": "new@example.com",
        "phone": "01012345678",
        "role": "USER",
        "status": "ACTIVE",
        "join_route": "SELF",
    }

    token = me.client.cookies["session_token"]
    assert me.send("POST", "/api/auth/logout").status_code == 204
    assert "session_token" not in me.client.cookies
    for path in ("/api/auth/me", "/api/auth/csrf", "/api/me"):
        assert (me.get(path).status_code, me.get(path).json()) == (401, UNAUTHENTICATED)
        # 쿠키를 다시 넣어도 안 된다.
        again = me.client.get(path, headers={"Cookie": f"session_token={token}"})
        assert (again.status_code, again.json()) == (401, UNAUTHENTICATED)


def test_S02_CSRF(make_user, browser):
    make_user("kim01")
    make_user("lee01")
    kim, other_device, lee = browser("kim01"), browser("kim01"), browser("lee01")
    tries = [("PATCH", "/api/me", PROFILE), ("POST", "/api/auth/logout", None)]
    tries.append(
        (
            "PUT",
            "/api/me/password",
            {"current_password": PASSWORD, "new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD},
        )
    )
    for method, path, body in tries:
        for bad in (None, "", "한글".encode(), kim.csrf[:-1], other_device.csrf, lee.csrf):
            headers = {} if bad is None else {"X-CSRF-Token": bad}
            response = kim.client.request(method, path, json=body, headers=headers)
            assert (response.status_code, response.json()) == (403, CSRF_INVALID)
            assert "set-cookie" not in response.headers
    assert user_of("kim01").display_name == "김하나"
    assert browser("kim01").get("/api/auth/me").status_code == 200  # 비밀번호 그대로
    assert kim.get("/api/auth/me").status_code == 200  # 로그아웃 안 됨

    response = kim.send("PATCH", "/api/me", PROFILE)
    assert response.status_code == 200
    assert user_of("kim01").display_name == "바꾼 이름"


def test_CSRF_토큰은_저장하지_말라고_한다(make_user, browser):
    make_user()
    response = browser("kim01").get("/api/auth/csrf")
    assert response.headers["cache-control"] == "no-store"
    assert set(response.json()) == {"csrf_token"}


# ---------- 가입 ----------


def test_가입한_값은_정리해서_저장하고_비밀번호는_해시만(members_db, client, caplog):
    password = "  빈칸도 비밀번호입니다 "
    body = {
        **SIGNUP,
        "login_id": "  Kim_01 ",
        "display_name": "  김 하나 ",
        "email": "  Kim@Example.COM ",
        "phone": " 010 1234-567 ",
        "password": password,
        "password_confirm": password,
    }
    with caplog.at_level("DEBUG"):
        response = client.post("/api/auth/signup", json=body)
    assert (response.status_code, response.json()) == (201, {"login_id": "kim_01"})
    user = user_of("kim_01")
    assert (user.display_name, user.email, user.phone) == ("김 하나", "kim@example.com", "0101234567")
    assert (user.role, user.status, user.join_route) == ("USER", "ACTIVE", "SELF")
    assert user.password_hash.startswith("$argon2id$")
    assert password not in caplog.text
    login = client.post("/api/auth/login", json={"login_id": "KIM_01", "password": password})
    assert login.status_code == 200
    # 빈칸을 떼면 다른 비밀번호다.
    assert client.post("/api/auth/login", json={"login_id": "kim_01", "password": password.strip()}).status_code == 401


@pytest.mark.parametrize("phone", [None, "", "  ", "빠짐"])
def test_휴대전화는_없어도_된다(members_db, client, phone):
    body = {k: v for k, v in SIGNUP.items() if k != "phone"}
    if phone != "빠짐":
        body["phone"] = phone
    assert client.post("/api/auth/signup", json=body).status_code == 201
    assert user_of("new_user").phone is None


@pytest.mark.parametrize(
    ("changes", "field", "message"),
    [
        ({"login_id": "abc"}, "login_id", "4자 이상 입력하세요"),
        ({"login_id": "a" * 21}, "login_id", "20자까지 쓸 수 있습니다"),
        ({"login_id": "kim-01"}, "login_id", "입력한 값을 확인해 주세요"),
        ({"login_id": "김하나둘"}, "login_id", "입력한 값을 확인해 주세요"),
        ({"login_id": "kim 01"}, "login_id", "입력한 값을 확인해 주세요"),
        ({"login_id": "\u212aim01"}, "login_id", "입력한 값을 확인해 주세요"),  # 소문자로 바꾸면 k가 되는 글자
        ({"login_id": "   "}, "login_id", "필수 항목입니다"),
        ({"login_id": 1234}, "login_id", "입력한 값을 확인해 주세요"),
        ({"login_id": None}, "login_id", "입력한 값을 확인해 주세요"),
        ({"display_name": "  "}, "display_name", "필수 항목입니다"),
        ({"display_name": "가" * 51}, "display_name", "50자까지 쓸 수 있습니다"),
        ({"email": ""}, "email", "필수 항목입니다"),
        ({"email": "kim"}, "email", "이메일 형식이 올바르지 않습니다"),  # Q-190
        ({"email": "kim@localhost"}, "email", "이메일 형식이 올바르지 않습니다"),
        ({"email": "김 <kim@example.com>"}, "email", "이메일 형식이 올바르지 않습니다"),
        ({"email": "abc@"}, "email", "이메일 형식이 올바르지 않습니다"),  # 더-17
        ({"email": "a" * 250 + "@example.com"}, "email", "254자까지 쓸 수 있습니다"),
        ({"phone": "010-1234-56"}, "phone", "숫자 10~11자리로 입력하세요"),  # Q-190: 짧음·김·숫자 아님 모두
        ({"phone": "0101234"}, "phone", "숫자 10~11자리로 입력하세요"),  # 더-17
        ({"phone": "010-1234-56789"}, "phone", "숫자 10~11자리로 입력하세요"),
        ({"phone": "+8210123456"}, "phone", "숫자 10~11자리로 입력하세요"),
        ({"phone": "٠١٠١٢٣٤٥٦٧٨"}, "phone", "숫자 10~11자리로 입력하세요"),
        ({"phone": "010-abcd-5678"}, "phone", "숫자 10~11자리로 입력하세요"),
        ({"password": "a" * 11, "password_confirm": "a" * 11}, "password", "비밀번호는 12~128자로 입력하세요"),
        ({"password": "a" * 129, "password_confirm": "a" * 129}, "password", "비밀번호는 12~128자로 입력하세요"),
        # 비워서 보낸 비밀번호 칸은 길이 문구가 아니라 “필수 항목입니다”(Q-219)
        ({"password": "", "password_confirm": "a" * 12}, "password", "필수 항목입니다"),
        ({"password_confirm": ""}, "password_confirm", "필수 항목입니다"),
        ({"password": " ", "password_confirm": " "}, "password", "비밀번호는 12~128자로 입력하세요"),  # 빈칸도 글자(Q-125)
        ({"password_confirm": PASSWORD + "x"}, "password_confirm", "확인값이 다릅니다"),
        ({"role": "SUPER"}, "role", "보낼 수 없는 항목입니다"),
    ],
)
def test_가입_입력_오류(members_db, client, changes, field, message):
    response = client.post("/api/auth/signup", json={**SIGNUP, **changes})
    assert response.status_code == 400
    assert response.json() == {"code": "VALIDATION_ERROR", "message": message, "field": field}
    assert count_users() == 0


@pytest.mark.parametrize("field", list(SIGNUP))
def test_저장할_수_없는_글자는_400(members_db, client, field):
    json_type = {"Content-Type": "application/json"}
    for content in (
        json.dumps({**SIGNUP, field: "\ud800"}).encode(),
        json.dumps({**SIGNUP, field: "\ud800"}, ensure_ascii=False).encode("utf-8", "surrogatepass"),
        json.dumps({**SIGNUP, "\udfff": 1}).encode(),
    ):
        response = client.post("/api/auth/signup", content=content, headers=json_type)
        assert (response.status_code, response.json()["code"]) == (400, "VALIDATION_ERROR")
    assert count_users() == 0


def test_그림_글자와_한글은_저장된다(members_db, client):
    name = "힣퀸 \U0001f5d1"
    for number, ascii_only in enumerate((True, False)):
        body = {**SIGNUP, "login_id": f"emoji{number}", "email": f"{number}@example.com", "display_name": name}
        content = json.dumps(body, ensure_ascii=ascii_only).encode()
        response = client.post("/api/auth/signup", content=content, headers={"Content-Type": "application/json"})
        assert response.status_code == 201
        assert user_of(f"emoji{number}").display_name == name


@pytest.mark.parametrize("missing", ["login_id", "display_name", "email", "password", "password_confirm"])
def test_가입에서_빠진_칸(members_db, client, missing):
    response = client.post("/api/auth/signup", json={k: v for k, v in SIGNUP.items() if k != missing})
    assert response.status_code == 400
    assert response.json() == {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": missing}


def test_글자_수의_경계(members_db, client):
    ok = [
        {"login_id": "abcd", "email": "a@example.com", "password": "a" * 12, "password_confirm": "a" * 12},
        {"login_id": "a" * 20, "email": "b@example.com", "display_name": "가" * 50, "phone": "0" * 11},
        {"login_id": "abcde", "email": "c@example.com", "password": "가" * 128, "password_confirm": "가" * 128},
    ]
    for changes in ok:
        assert client.post("/api/auth/signup", json={**SIGNUP, **changes}).status_code == 201


def test_Q219_비밀번호와_확인을_비우고_가입하면_두_칸에_필수_항목입니다(members_db, client):
    response = client.post("/api/auth/signup", json={**SIGNUP, "password": "", "password_confirm": ""})
    assert response.status_code == 400
    assert response.json() == {
        "code": "VALIDATION_ERROR",
        "message": "필수 항목입니다",
        "field": "password",
        "errors": [
            {"field": "password", "message": "필수 항목입니다"},
            {"field": "password_confirm", "message": "필수 항목입니다"},
        ],
    }
    assert count_users() == 0


def test_여러_칸이_틀리면_모두_알리고_입력값은_없다(members_db, client):
    secret = "short-pw"
    response = client.post("/api/auth/signup", json={**SIGNUP, "login_id": "a", "email": "x", "password": secret})
    assert response.status_code == 400
    assert [(e["field"], e["message"]) for e in response.json()["errors"]] == [
        ("login_id", "4자 이상 입력하세요"),
        ("email", "이메일 형식이 올바르지 않습니다"),
        ("password", "비밀번호는 12~128자로 입력하세요"),
        ("password_confirm", "확인값이 다릅니다"),
    ]
    assert secret not in response.text and PASSWORD not in response.text


def test_아이디와_이메일_중복(members_db, client):
    assert client.post("/api/auth/signup", json=SIGNUP).status_code == 201
    # 같은 요청이 한 번 더 와도 한 명만 생긴다(Chrome이 스스로 다시 보낼 수 있다).
    again = client.post("/api/auth/signup", json=SIGNUP)
    same_id = client.post("/api/auth/signup", json={**SIGNUP, "login_id": "NEW_user", "email": "x@example.com"})
    for response in (again, same_id):
        assert response.status_code == 409
        assert response.json() == {
            "code": "DUPLICATE_LOGIN_ID",
            "message": "이미 쓰는 아이디입니다",
            "field": "login_id",
        }
    same_email = client.post("/api/auth/signup", json={**SIGNUP, "login_id": "other", "email": "NEW@example.com"})
    assert same_email.status_code == 409
    assert same_email.json() == {"code": "DUPLICATE_EMAIL", "message": "이미 쓰는 이메일입니다", "field": "email"}
    assert count_users() == 1


def test_같은_가입이_동시에_와도_한_명만(members_db, client):
    results = []
    start = threading.Barrier(5)

    def send():
        start.wait()
        results.append(client.post("/api/auth/signup", json=SIGNUP).status_code)

    threads = [threading.Thread(target=send) for _ in range(5)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(results) == [201, 409, 409, 409, 409]
    assert count_users() == 1


def test_지운_회원의_아이디는_못_쓰고_이메일은_쓴다(make_user, client):
    make_user("new_user", status="DELETED")
    with transaction() as db:
        db.execute(update(User).values(email=None, password_hash=None))
    assert client.post("/api/auth/signup", json=SIGNUP).json()["code"] == "DUPLICATE_LOGIN_ID"
    assert client.post("/api/auth/signup", json={**SIGNUP, "login_id": "other"}).status_code == 201


# ---------- 출처 ----------


@pytest.mark.parametrize("bad", ["http://evil.example", "http://127.0.0.1:5173", "http://localhost:8000", "null", ""])
def test_허용되지_않은_출처(make_user, client, bad):
    make_user()
    body = {"login_id": "kim01", "password": PASSWORD}
    for path, sent in (("/api/auth/signup", SIGNUP), ("/api/auth/login", body), ("/api/auth/login", {})):
        response = client.post(path, json=sent, headers={"Origin": bad})
        assert response.status_code == 403
        assert response.json() == {"code": "ORIGIN_NOT_ALLOWED", "message": "허용되지 않은 접속입니다"}
        assert "set-cookie" not in response.headers
    assert count_users() == 1
    with transaction() as db:
        assert db.scalar(select(func.count()).select_from(LoginSession)) == 0
        assert db.scalar(select(func.count()).select_from(LoginLock)) == 0


def test_허용한_출처와_출처가_없는_요청(make_user, client, origin):
    make_user()
    for headers in ({"Origin": origin}, {}):
        body = {"login_id": "kim01", "password": PASSWORD}
        assert client.post("/api/auth/login", json=body, headers=headers).status_code == 200


# ---------- 로그인과 쿠키 ----------


def test_쿠키(make_user, browser, origin):
    make_user()
    kim = browser()
    response = kim.client.post(
        "/api/auth/login", json={"login_id": "kim01", "password": PASSWORD}, headers={"Origin": origin}
    )
    parts = [p.strip() for p in response.headers["set-cookie"].split(";")]
    name, token = parts[0].split("=")
    assert name == "session_token" and len(token) == 64
    assert {p.lower() for p in parts[1:]} == {"httponly", "max-age=28800", "path=/api", "samesite=lax"}
    assert response.headers["access-control-allow-credentials"] == "true"
    # 토큰은 쿠키에만 있고 DB에는 해시만 있다.
    assert token not in response.text
    with transaction() as db:
        row = db.scalars(select(LoginSession)).one()
    assert row.token_hash == sha256(token)
    assert row.csrf_token not in (token, row.token_hash)

    kim.csrf = row.csrf_token
    out = kim.send("POST", "/api/auth/logout")
    parts = {p.strip().lower() for p in out.headers["set-cookie"].split(";")}
    assert {"max-age=0", "path=/api", "httponly", "samesite=lax"} <= parts
    assert len(out.headers.get_list("set-cookie")) == 1
    with transaction() as db:
        assert db.scalars(select(LoginSession)).one().revoked_at is not None


def test_운영에서는_Secure를_켠다(make_user, browser, monkeypatch):
    from app.core.config import get_settings

    make_user()
    monkeypatch.setattr(get_settings(), "cookie_secure", True)
    response = browser().client.post("/api/auth/login", json={"login_id": "kim01", "password": PASSWORD})
    assert "Secure" in response.headers["set-cookie"]


def test_로그인할_때마다_새_토큰(make_user, browser):
    make_user()
    first, second = browser("kim01"), browser("kim01")
    assert first.client.cookies["session_token"] != second.client.cookies["session_token"]
    assert first.csrf != second.csrf
    # 기기마다 따로 로그아웃한다(Q-96).
    first.send("POST", "/api/auth/logout")
    assert first.get("/api/auth/me").status_code == 401
    assert second.get("/api/auth/me").status_code == 200


def test_로그인_실패는_이유를_알리지_않는다(make_user, client):
    make_user("kim01")
    make_user("off01", status="INACTIVE")
    make_user("gone1", status="DELETED")
    for login_id, password in (
        ("kim01", "wrong password"),
        ("nobody", PASSWORD),
        ("off01", PASSWORD),
        ("gone1", PASSWORD),
        ("x" * 1000, "y" * 1000),
    ):
        response = client.post("/api/auth/login", json={"login_id": login_id, "password": password})
        assert (response.status_code, response.json()) == (401, LOGIN_FAILED)
        assert "set-cookie" not in response.headers


def test_로그인_입력이_빠지면_400(members_db, client):
    response = client.post("/api/auth/login", json={})
    assert response.status_code == 400
    assert [(e["field"], e["message"]) for e in response.json()["errors"]] == [
        ("login_id", "필수 항목입니다"),
        ("password", "필수 항목입니다"),
    ]


@pytest.mark.parametrize(
    "body, fields",
    [
        ({"login_id": "", "password": PASSWORD}, ["login_id"]),
        ({"login_id": "   ", "password": PASSWORD}, ["login_id"]),
        ({"login_id": "kim01", "password": ""}, ["password"]),
        ({"login_id": "", "password": ""}, ["login_id", "password"]),
    ],
)
def test_Q125_로그인_빈칸은_400이고_틀린_횟수에_세지_않는다(make_user, client, body, fields):
    make_user()
    for _ in range(6):
        response = client.post("/api/auth/login", json=body)
        assert response.status_code == 400
        result = response.json()
        assert (result["code"], result["field"], result["message"]) == ("VALIDATION_ERROR", fields[0], "필수 항목입니다")
        if len(fields) > 1:
            assert [e["field"] for e in result["errors"]] == fields
    with transaction() as db:
        assert db.scalar(select(func.count()).select_from(LoginLock)) == 0
    assert client.post("/api/auth/login", json={"login_id": "kim01", "password": PASSWORD}).status_code == 200


def test_계정을_끄거나_지우면_남은_로그인도_401(make_user, browser):
    for login_id, status in (("off01", "INACTIVE"), ("gone1", "DELETED")):
        make_user(login_id)
        me = browser(login_id)
        with transaction() as db:
            db.execute(update(User).where(User.login_id == login_id).values(status=status))
        assert (me.get("/api/auth/me").status_code, me.get("/api/auth/me").json()) == (401, UNAUTHENTICATED)


@pytest.mark.parametrize("token", ["", "x", "a" * 64, "%00", "é"])
def test_모르는_쿠키는_401(members_db, client, token):
    response = client.get("/api/auth/me", headers={"Cookie": f"session_token={token}".encode()})
    assert (response.status_code, response.json()) == (401, UNAUTHENTICATED)


# ---------- 8시간 ----------


def expires_at():
    with transaction() as db:
        return db.scalars(select(LoginSession.expires_at)).one()


def test_사람이_한_요청은_8시간을_늘린다(make_user, browser, fake_clock):
    make_user()
    me = browser("kim01")
    for _ in range(3):
        fake_clock.forward(hours=7, minutes=59, seconds=59)
        response = me.get("/api/auth/me")
        assert response.status_code == 200
        assert "max-age=28800" in response.headers["set-cookie"].lower()
    fake_clock.forward(hours=8)
    assert me.get("/api/auth/me").status_code == 401


def test_더02_저절로_하는_새로고침만_하면_8시간에_끝난다(make_user, browser, fake_clock):
    make_user()
    me = browser("kim01")
    before = expires_at()
    for _ in range(8 * 60 - 1):
        fake_clock.forward(minutes=1)
        if fake_clock.now.minute % 20 == 0:
            response = me.get("/api/auth/me?auto=1")
            assert response.status_code == 200
            assert "set-cookie" not in response.headers
    assert expires_at() == before
    fake_clock.forward(seconds=59)
    assert me.get("/api/auth/me?auto=1").status_code == 200
    fake_clock.forward(seconds=1)
    response = me.get("/api/auth/me?auto=1")
    assert (response.status_code, response.json()) == (401, UNAUTHENTICATED)


def test_오류_응답에도_늘린_쿠키가_붙는다(make_user, browser, fake_clock, monkeypatch):
    make_user()
    me = browser("kim01")
    fake_clock.forward(hours=1)
    bad = me.send("PATCH", "/api/me", {})
    assert bad.status_code == 400
    assert "max-age=28800" in bad.headers["set-cookie"].lower()
    assert (expires_at() - fake_clock.now).total_seconds() == 28800

    def fail(*_args, **_options):
        raise RuntimeError

    monkeypatch.setattr(members, "get_me", fail)
    broken = me.get("/api/me")
    assert broken.status_code == 500
    assert "max-age=28800" in broken.headers["set-cookie"].lower()


def test_CSRF가_틀리면_늘리지_않는다(make_user, browser, fake_clock):
    make_user()
    me = browser("kim01")
    before = expires_at()
    fake_clock.forward(hours=1)
    assert me.send("PATCH", "/api/me", PROFILE, csrf="x").status_code == 403
    assert expires_at() == before


def test_로그인_시간_늘리기는_본_일이_실패해도_남는다(make_user, browser, fake_clock):
    make_user()
    make_user("lee01")
    me = browser("kim01")
    fake_clock.forward(hours=1)
    assert me.send("PATCH", "/api/me", {**PROFILE, "email": "lee01@example.com"}).status_code == 409
    assert (expires_at() - fake_clock.now).total_seconds() == 28800


def test_늘리는_사이에_로그아웃하면_되살아나지_않는다(make_user, browser, fake_clock, monkeypatch):
    make_user()
    me = browser("kim01")
    fake_clock.forward(hours=1)
    find = sessions.find

    def find_then_logout(db, token):
        login = find(db, token)
        logins.logout(login.session_id, login.user_id)
        return login

    monkeypatch.setattr(sessions, "find", find_then_logout)
    assert me.get("/api/auth/me").status_code == 401


# ---------- 잠금 ----------


def attempt(client, login_id, password="wrong password"):
    return client.post("/api/auth/login", json={"login_id": login_id, "password": password})


def test_더01_다섯_번_틀리면_잠긴다(make_user, client, fake_clock):
    make_user()
    answers = {}
    for login_id in ("kim01", "nobody"):
        answers[login_id] = [attempt(client, login_id) for _ in range(5)]
        answers[login_id].append(attempt(client, login_id, PASSWORD))  # 맞는 비밀번호도 막는다
    for a, b in zip(answers["kim01"], answers["nobody"], strict=True):
        assert (a.status_code, a.json()) == (b.status_code, b.json())
    assert [a.status_code for a in answers["kim01"]] == [401] * 4 + [429] * 2
    assert answers["kim01"][4].json() == {
        "code": "LOGIN_LOCKED",
        "message": "로그인이 잠겼습니다. 10분 뒤 다시 시도하세요",
        "retry_after_seconds": 600,
    }

    fake_clock.forward(minutes=1, seconds=30)
    locked = attempt(client, " KIM01 ", PASSWORD).json()  # 대문자와 앞뒤 빈칸은 같은 아이디
    assert (locked["retry_after_seconds"], locked["message"]) == (
        510,
        "로그인이 잠겼습니다. 8분 30초 뒤 다시 시도하세요",
    )
    fake_clock.forward(minutes=8, seconds=29)
    last = attempt(client, "kim01", PASSWORD)
    assert last.status_code == 429
    assert last.json()["message"] == "로그인이 잠겼습니다. 1초 뒤 다시 시도하세요"
    fake_clock.forward(seconds=1)
    assert attempt(client, "kim01", PASSWORD).status_code == 200
    # 다시 0부터 센다.
    assert [attempt(client, "nobody").status_code for _ in range(5)] == [401] * 4 + [429]


@pytest.mark.parametrize("login_id", ["kim01", "nobody", "off01"])
def test_네_번째_실패는_다음에_잠긴다고_알린다(make_user, client, fake_clock, login_id):
    """Q-204: 1~3번째는 지금 문구, 4번째만 경고. 없는 아이디와 꺼진 계정도 같다."""
    make_user()
    make_user("off01", status="INACTIVE")
    password = PASSWORD if login_id == "off01" else "wrong password"
    answers = [attempt(client, login_id, password) for _ in range(5)]
    assert [(a.status_code, a.json()) for a in answers[:4]] == [(401, LOGIN_FAILED)] * 3 + [(401, LOGIN_FAILED_LAST)]
    assert answers[4].json()["code"] == "LOGIN_LOCKED"
    # 잠김이 풀리면 다시 0부터 센다
    fake_clock.forward(minutes=10)
    again = [attempt(client, login_id, password).json() for _ in range(4)]
    assert again == [LOGIN_FAILED] * 3 + [LOGIN_FAILED_LAST]


def test_성공하면_경고도_0부터_다시_센다(make_user, client):
    make_user()
    for _ in range(3):
        attempt(client, "kim01")
    assert attempt(client, "kim01", PASSWORD).status_code == 200
    assert [attempt(client, "kim01").json() for _ in range(4)] == [LOGIN_FAILED] * 3 + [LOGIN_FAILED_LAST]


def test_성공하면_0부터_다시_센다(make_user, client):
    make_user()
    for _ in range(2):
        assert [attempt(client, "kim01").status_code for _ in range(4)] == [401] * 4
        assert attempt(client, "kim01", PASSWORD).status_code == 200


def test_꺼진_계정은_맞는_비밀번호도_틀린_것과_같다(make_user, client):
    make_user("off01", status="INACTIVE")
    assert [attempt(client, "off01", PASSWORD).status_code for _ in range(5)] == [401] * 4 + [429]


def test_잠긴_동안은_비밀번호를_확인하지_않는다(make_user, client, monkeypatch):
    make_user()
    for _ in range(5):
        attempt(client, "kim01")

    def fail(*_args):
        raise AssertionError

    monkeypatch.setattr(logins, "verify_password", fail)
    assert attempt(client, "kim01", PASSWORD).status_code == 429


def test_다른_아이디는_잠기지_않는다(make_user, client):
    make_user("kim01")
    make_user("lee01")
    for _ in range(5):
        attempt(client, "kim01")
    assert attempt(client, "lee01", PASSWORD).status_code == 200


def test_로그인된_기기는_잠겨도_쓸_수_있다(make_user, browser, client):
    make_user()
    me = browser("kim01")
    for _ in range(5):
        attempt(client, "kim01")
    assert me.get("/api/auth/me").status_code == 200


@pytest.mark.parametrize("login_id", ["kim01", "nobody"])
def test_동시에_틀려도_정확히_센다(make_user, client, login_id):
    make_user()
    results = []
    start = threading.Barrier(8)

    def send():
        start.wait()
        results.append(attempt(client, login_id).status_code)

    threads = [threading.Thread(target=send) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(results) == [401] * 4 + [429] * 4


# ---------- 로그인이 먼저, 입력은 나중 ----------

BROKEN = [b"{", b"", b"[]", b"\xff\xfe", b'"a"', b"null", b"[" * 100_000]


@pytest.mark.parametrize("content", BROKEN)
def test_깨진_JSON(make_user, browser, content):
    make_user()
    json_type = {"Content-Type": "application/json"}
    me, stranger = browser("kim01"), browser()
    for method, path in (("PATCH", "/api/me"), ("PUT", "/api/me/password")):
        answer = stranger.client.request(method, path, content=content, headers=json_type)
        assert (answer.status_code, answer.json()) == (401, UNAUTHENTICATED)
        answer = me.client.request(method, path, content=content, headers=json_type)
        assert (answer.status_code, answer.json()) == (403, CSRF_INVALID)
        answer = me.client.request(method, path, content=content, headers={**json_type, "X-CSRF-Token": me.csrf})
        assert answer.status_code == 400
        assert answer.json() == {"code": "VALIDATION_ERROR", "message": answer.json()["message"]}
    evil = stranger.client.post("/api/auth/login", content=content, headers={**json_type, "Origin": "http://evil"})
    assert evil.json()["code"] == "ORIGIN_NOT_ALLOWED"
    assert stranger.client.post("/api/auth/login", content=content, headers=json_type).status_code == 400


def test_모든_주소가_같은_틀을_쓴다(app):
    from app.api import (
        admin_inspections, admin_members, admin_permissions, admin_queue, auth, bins, chatbot, dashboard, health,
        inspections, me, presets, raw, replay, results,
    )  # fmt: skip

    for module in (
        auth, bins, dashboard, health, me, results, raw, admin_members, admin_permissions, inspections,
        admin_inspections, presets, chatbot, admin_queue, replay,
    ):  # fmt: skip
        assert all(isinstance(route, ApiRoute) for route in module.router.routes)
    # 로그인이 필요한 주소에 401이 적혀 있다.
    open_paths = {"/api/health", "/api/auth/signup", "/api/auth/login"}
    for path, methods in app.openapi()["paths"].items():
        for method, operation in methods.items():
            assert ("401" in operation["responses"]) == (path not in open_paths or path.endswith("/login"))
            needs_csrf = method != "get" and path not in open_paths
            names = [p["name"] for p in operation.get("parameters", [])]
            assert ("X-CSRF-Token" in names) == needs_csrf, path


# ---------- 입력 칸이 없는 저장 주소 ----------

LOGOUT = "/api/auth/logout"
NOT_ALLOWED = "보낼 수 없는 항목입니다"


def post_logout(who, csrf=True, **options):
    headers = {**options.pop("headers", {}), **({"X-CSRF-Token": who.csrf} if csrf else {})}
    return who.client.post(LOGOUT, headers=headers, **options)


@pytest.mark.parametrize(
    "options",
    [
        {"json": {"role": "SUPER"}},
        {"json": {"role": None}},
        {"json": {"body": {}}},
        {"json": {"a": 1, "b": 2}},
        {"json": {"<b>": 1}},
        {"json": [{"role": "SUPER"}]},
        {"json": "role"},
        {"content": b'{"role": "SUPER"}'},  # 종류를 적지 않음
        {"content": b'{"role": "SUPER"}', "headers": {"Content-Type": "text/plain"}},
        {"data": {"role": "SUPER"}},
        {"files": {"role": b"SUPER"}},
        {"content": b"{", "headers": {"Content-Type": "application/json"}},
    ],
)
def test_로그아웃에_칸을_보내면_400이고_로그인은_남는다(make_user, browser, options):
    make_user()
    me, stranger = browser("kim01"), browser()

    answer = post_logout(stranger, csrf=False, **options)
    assert (answer.status_code, answer.json()) == (401, UNAUTHENTICATED)
    answer = post_logout(me, csrf=False, **options)
    assert (answer.status_code, answer.json()) == (403, CSRF_INVALID)

    answer = post_logout(me, **options)
    assert (answer.status_code, answer.json()["code"]) == (400, "VALIDATION_ERROR")
    assert "max-age=0" not in answer.headers["set-cookie"].lower()
    with transaction() as db:
        assert db.scalars(select(LoginSession)).one().revoked_at is None
    assert me.get("/api/auth/me").status_code == 200

    assert post_logout(me).status_code == 204
    assert me.get("/api/auth/me").status_code == 401


def test_로그아웃에_보낸_칸의_이름과_문구(make_user, browser):
    make_user()
    me = browser("kim01")
    one = post_logout(me, json={"role": "SUPER"})
    assert one.json() == {"code": "VALIDATION_ERROR", "message": NOT_ALLOWED, "field": "role"}
    two = post_logout(me, json={"a": 1, "b": 2}).json()
    assert two["errors"] == [{"field": "a", "message": NOT_ALLOWED}, {"field": "b", "message": NOT_ALLOWED}]


@pytest.mark.parametrize("content", [None, b"", b"{}", b"null"])
def test_칸이_없으면_로그아웃된다(make_user, browser, content):
    make_user()
    me = browser("kim01")
    answer = post_logout(me, content=content, headers={"Content-Type": "application/json"})
    assert (answer.status_code, answer.content) == (204, b"")
    assert me.get("/api/auth/me").status_code == 401


def test_로그아웃_주소의_물음표_뒤는_무시한다(make_user, browser):
    make_user()
    assert browser("kim01").send("POST", f"{LOGOUT}?role=SUPER").status_code == 204


def test_저장_주소는_모두_받을_모양을_정한다(app):
    """모양을 정하지 않은 주소는 보낸 칸을 무시한다. 입력 칸이 없으면 NoFields를 쓴다."""
    spec = app.openapi()
    for path, methods in spec["paths"].items():
        for method, operation in methods.items():
            if method != "get":
                assert "requestBody" in operation, (method, path)
                assert "400" in operation["responses"], (method, path)
    logout = spec["paths"][LOGOUT]["post"]
    assert not logout["requestBody"].get("required")
    assert spec["components"]["schemas"]["EmptyIn"]["additionalProperties"] is False
    assert logout["responses"]["400"]["description"] == "VALIDATION_ERROR"


# ---------- 500의 문구 ----------


def broken_engine():
    from sqlalchemy import URL

    return app_db.make_engine(URL.create("mysql+pymysql", "u", "p", "127.0.0.1", 1, "x"))


def test_서버_오류의_문구(make_user, browser, engine):
    make_user()
    me = browser("kim01")
    app_db.set_engine(broken_engine())
    try:
        answers = {
            "로그인하지 못했습니다. 잠시 후 다시 시도하세요": me.client.post(
                "/api/auth/login", json={"login_id": "kim01", "password": PASSWORD}
            ),
            "로그아웃하지 못했습니다. 잠시 후 다시 시도하세요": me.send("POST", "/api/auth/logout"),
            "저장하지 못했습니다. 잠시 후 다시 시도하세요": me.client.post("/api/auth/signup", json=SIGNUP),
            "데이터를 불러오지 못했습니다": me.get("/api/auth/me"),
        }
    finally:
        app_db.set_engine(engine)
    for message, answer in answers.items():
        assert answer.status_code == 500
        assert answer.json() == {
            "code": "INTERNAL_ERROR",
            "message": message,
            "trace_id": answer.json()["trace_id"],
        }
        assert "set-cookie" not in answer.headers


def test_로그아웃을_저장하지_못하면_쿠키를_지우지_않는다(make_user, browser, monkeypatch):
    make_user()
    me = browser("kim01")

    def fail(*_args):
        raise RuntimeError

    monkeypatch.setattr(sessions, "end", fail)
    answer = me.send("POST", "/api/auth/logout")
    assert answer.status_code == 500
    assert answer.json()["message"] == "로그아웃하지 못했습니다. 잠시 후 다시 시도하세요"
    assert "max-age=0" not in answer.headers.get("set-cookie", "").lower()
    assert me.get("/api/auth/me").status_code == 200


def test_비밀번호와_토큰은_기록에_없다(make_user, browser, caplog):
    make_user()
    with caplog.at_level("DEBUG"):
        me = browser("kim01")
        token = me.client.cookies["session_token"]
        me.log_in("kim01", "wrong password!")
        me.send("POST", "/api/auth/logout")
    for hidden in (PASSWORD, "wrong password!", token, me.csrf):
        assert hidden not in caplog.text


def test_로그인과_비밀번호_변경이_겹치면_옛_비밀번호로_로그인되지_않는다(make_user, browser, engine):
    """바꾸는 쪽이 회원 줄을 잠근 동안 로그인은 기다렸다가 새 비밀번호로 확인한다."""
    user_id = make_user()
    results = []
    with Session(engine) as holder:
        user = holder.scalars(select(User).where(User.id == user_id).with_for_update()).one()
        thread = threading.Thread(target=lambda: results.append(browser().log_in("kim01").status_code))
        thread.start()
        thread.join(0.5)
        assert thread.is_alive()
        from app.core.security import hash_password

        user.password_hash = hash_password(NEW_PASSWORD)
        holder.commit()
        thread.join(5)
    assert results == [401]
