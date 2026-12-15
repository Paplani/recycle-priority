"""내 정보와 비밀번호 변경"""

import threading

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.db import transaction
from app.core.security import hash_password
from app.models import LoginSession, User
from tests.conftest import NEW_PASSWORD, PASSWORD

PROFILE = {"display_name": "바꾼 이름", "email": "changed@example.com", "phone": "010-9999-8888"}
CHANGE = {"current_password": PASSWORD, "new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD}


def test_내_정보_수정(make_user, browser):
    make_user(phone="01011112222")
    me = browser("kim01")
    response = me.send("PATCH", "/api/me", {**PROFILE, "display_name": " 바꾼 이름 ", "email": " Changed@Example.com"})
    assert response.status_code == 200
    body = response.json()
    assert (body["display_name"], body["email"], body["phone"]) == ("바꾼 이름", "changed@example.com", "01099998888")
    assert me.get("/api/me").json() == body
    assert me.get("/api/auth/me").json()["user"]["display_name"] == "바꾼 이름"
    for empty in ("", None, " "):
        assert me.send("PATCH", "/api/me", {**PROFILE, "phone": empty}).json()["phone"] is None
    # 자기 이메일 그대로 저장해도 된다.
    assert me.send("PATCH", "/api/me", PROFILE).status_code == 200


@pytest.mark.parametrize(
    ("body", "fields"),
    [
        ({**PROFILE, "display_name": " "}, {"display_name": "필수 항목입니다"}),
        ({**PROFILE, "email": "x"}, {"email": "이메일 형식이 올바르지 않습니다"}),  # Q-190
        ({**PROFILE, "phone": "123"}, {"phone": "숫자 10~11자리로 입력하세요"}),
        ({**PROFILE, "phone": "010-1234-567890"}, {"phone": "숫자 10~11자리로 입력하세요"}),
        ({**PROFILE, "phone": "010-12A4-5678"}, {"phone": "숫자 10~11자리로 입력하세요"}),
        ({"display_name": "가"}, {"email": "필수 항목입니다", "phone": "필수 항목입니다"}),
        ({**PROFILE, "login_id": "other"}, {"login_id": "보낼 수 없는 항목입니다"}),
        ({**PROFILE, "role": "SUPER"}, {"role": "보낼 수 없는 항목입니다"}),
        (
            {**PROFILE, "status": "ACTIVE", "join_route": "ADMIN", "id": 1},
            dict.fromkeys(("status", "join_route", "id"), "보낼 수 없는 항목입니다"),
        ),
    ],
)
def test_내_정보_입력_오류(make_user, browser, body, fields):
    make_user()
    me = browser("kim01")
    before = me.get("/api/me").json()
    response = me.send("PATCH", "/api/me", body)
    assert response.status_code == 400
    result = response.json()
    lines = result.get("errors") or [{"field": result["field"], "message": result["message"]}]
    assert {line["field"]: line["message"] for line in lines} == fields
    assert me.get("/api/me").json() == before


def test_남의_이메일이면_409(make_user, browser):
    make_user("kim01")
    make_user("lee01")
    me = browser("kim01")
    before = me.get("/api/me").json()
    response = me.send("PATCH", "/api/me", {**PROFILE, "email": "LEE01@example.com"})
    assert response.status_code == 409
    assert response.json() == {"code": "DUPLICATE_EMAIL", "message": "이미 쓰는 이메일입니다", "field": "email"}
    assert me.get("/api/me").json() == before


def test_로그인한_본인_것만_보인다(make_user, browser):
    other = make_user("lee01")
    make_user("kim01")
    me = browser("kim01")
    assert me.get(f"/api/me?id={other}&login_id=lee01").json()["login_id"] == "kim01"
    assert me.get(f"/api/me/{other}").status_code == 404


def test_저장하는_사이에_지워지면_바꾸지_않는다(make_user, browser, engine):
    user_id = make_user()
    me = browser("kim01")
    results = []
    with Session(engine) as holder:
        user = holder.scalars(select(User).where(User.id == user_id).with_for_update()).one()
        thread = threading.Thread(target=lambda: results.append(me.send("PATCH", "/api/me", PROFILE).status_code))
        thread.start()
        thread.join(0.5)
        assert thread.is_alive()
        user.status, user.display_name, user.email = "DELETED", "삭제한 회원", None
        holder.commit()
        thread.join(5)
    assert results == [401]
    with transaction() as db:
        saved = db.get(User, user_id)
        assert (saved.display_name, saved.email) == ("삭제한 회원", None)


def test_더09_비밀번호를_바꾸면_다른_기기만_끝난다(make_user, browser):
    make_user("kim01")
    make_user("lee01")
    here, there, lee = browser("kim01"), browser("kim01"), browser("lee01")
    response = here.send("PUT", "/api/me/password", CHANGE)
    assert (response.status_code, response.content) == (204, b"")
    assert here.get("/api/auth/me").status_code == 200
    assert here.send("PATCH", "/api/me", PROFILE).status_code == 200  # CSRF 토큰도 그대로
    other = there.get("/api/auth/me")
    assert (other.status_code, other.json()["code"]) == (401, "UNAUTHENTICATED")
    assert lee.get("/api/auth/me").status_code == 200
    assert browser().log_in("kim01", PASSWORD).status_code == 401
    assert browser().log_in("kim01", NEW_PASSWORD).status_code == 200


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        (
            {"current_password": "wrong password"},
            {
                "code": "CURRENT_PASSWORD_MISMATCH",
                "message": "현재 비밀번호가 맞지 않습니다",
                "field": "current_password",
            },
        ),
        (
            {"new_password": "a" * 11, "new_password_confirm": "a" * 11},
            {
                "code": "VALIDATION_ERROR",
                "message": "비밀번호는 12~128자로 입력하세요",
                "field": "new_password",
            },
        ),
        (
            {"new_password_confirm": NEW_PASSWORD + " "},
            {"code": "VALIDATION_ERROR", "message": "확인값이 다릅니다", "field": "new_password_confirm"},
        ),
        (
            {"role": "SUPER"},
            {"code": "VALIDATION_ERROR", "message": "보낼 수 없는 항목입니다", "field": "role"},
        ),
        # 비워서 보낸 새 비밀번호·확인은 “필수 항목입니다”(Q-219)
        (
            {"new_password": ""},
            {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "new_password"},
        ),
        (
            {"new_password_confirm": ""},
            {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "new_password_confirm"},
        ),
        (
            {"new_password": "", "new_password_confirm": ""},
            {
                "code": "VALIDATION_ERROR",
                "message": "필수 항목입니다",
                "field": "new_password",
                "errors": [
                    {"field": "new_password", "message": "필수 항목입니다"},
                    {"field": "new_password_confirm", "message": "필수 항목입니다"},
                ],
            },
        ),
        # 비워서 보낸 현재 비밀번호도 “필수 항목입니다”(Q-219, 더-30. 옛 CURRENT_PASSWORD_MISMATCH)
        (
            {"current_password": ""},
            {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "current_password"},
        ),
        # 빈칸 하나는 글자라 견주어 맞지 않음(Q-125와 새 비밀번호의 빈칸 규칙과 같음)
        (
            {"current_password": " "},
            {
                "code": "CURRENT_PASSWORD_MISMATCH",
                "message": "현재 비밀번호가 맞지 않습니다",
                "field": "current_password",
            },
        ),
        # 세 칸을 모두 비우면 칸마다 한 항목, 맨 위는 첫 칸(Q-112)
        (
            {"current_password": "", "new_password": "", "new_password_confirm": ""},
            {
                "code": "VALIDATION_ERROR",
                "message": "필수 항목입니다",
                "field": "current_password",
                "errors": [
                    {"field": "current_password", "message": "필수 항목입니다"},
                    {"field": "new_password", "message": "필수 항목입니다"},
                    {"field": "new_password_confirm", "message": "필수 항목입니다"},
                ],
            },
        ),
        # 현재 비밀번호만 비고 새 비밀번호가 짧으면 두 칸의 문구가 함께 온다
        (
            {"current_password": "", "new_password": "a" * 11, "new_password_confirm": "a" * 11},
            {
                "code": "VALIDATION_ERROR",
                "message": "필수 항목입니다",
                "field": "current_password",
                "errors": [
                    {"field": "current_password", "message": "필수 항목입니다"},
                    {"field": "new_password", "message": "비밀번호는 12~128자로 입력하세요"},
                ],
            },
        ),
    ],
)
def test_비밀번호_변경_오류(make_user, browser, changes, expected):
    make_user()
    here, there = browser("kim01"), browser("kim01")
    response = here.send("PUT", "/api/me/password", {**CHANGE, **changes})
    assert (response.status_code, response.json()) == (400, expected)
    assert there.get("/api/auth/me").status_code == 200
    assert browser().log_in("kim01", PASSWORD).status_code == 200


def test_Q219_현재_비밀번호를_여러_번_비워도_잠그지_않는다(make_user, browser):
    """이 주소에는 틀린 횟수 잠금이 없다. 빈칸은 비밀번호를 견주기 전에 400"""
    make_user()
    me = browser("kim01")
    for _ in range(6):
        response = me.send("PUT", "/api/me/password", {**CHANGE, "current_password": ""})
        assert (response.status_code, response.json()["code"]) == (400, "VALIDATION_ERROR")
    assert me.send("PUT", "/api/me/password", CHANGE).status_code == 204


def test_그사이_끝난_로그인으로는_비밀번호를_바꾸지_못한다(make_user, browser, engine):
    user_id = make_user()
    me = browser("kim01")
    results = []
    with Session(engine) as holder:
        user = holder.scalars(select(User).where(User.id == user_id).with_for_update()).one()
        thread = threading.Thread(
            target=lambda: results.append(me.send("PUT", "/api/me/password", CHANGE).status_code)
        )
        thread.start()
        thread.join(0.5)
        assert thread.is_alive()
        user.password_hash = hash_password(NEW_PASSWORD + "관리자가 정함")
        holder.execute(update(LoginSession).values(revoked_at=user.created_at))
        holder.commit()
        thread.join(5)
    assert results == [401]


def test_받은_상태가_설명서에_있다(make_user, browser, app):
    make_user("kim01")
    make_user("lee01")
    me, stranger = browser("kim01"), browser()
    duplicate = {**PROFILE, "email": "lee01@example.com"}
    wrong = {**CHANGE, "current_password": "x"}
    tried = [
        ("get", "/api/me", me.get("/api/me")),
        ("get", "/api/me", stranger.get("/api/me")),
        ("patch", "/api/me", me.send("PATCH", "/api/me", PROFILE)),
        ("patch", "/api/me", me.send("PATCH", "/api/me", {})),
        ("patch", "/api/me", me.send("PATCH", "/api/me", PROFILE, csrf="x")),
        ("patch", "/api/me", me.send("PATCH", "/api/me", duplicate)),
        ("patch", "/api/me", stranger.send("PATCH", "/api/me", PROFILE)),
        ("put", "/api/me/password", me.send("PUT", "/api/me/password", wrong)),
        ("put", "/api/me/password", me.send("PUT", "/api/me/password", CHANGE)),
        ("get", "/api/auth/me", me.get("/api/auth/me")),
        ("get", "/api/auth/csrf", me.get("/api/auth/csrf")),
        ("post", "/api/auth/signup", stranger.send("POST", "/api/auth/signup", {})),
        ("post", "/api/auth/signup", stranger.send("POST", "/api/auth/signup", {}, headers={"Origin": "http://x"})),
        ("post", "/api/auth/login", stranger.log_in("kim01", "x")),
        ("post", "/api/auth/login", stranger.log_in("kim01", NEW_PASSWORD)),
        *[("post", "/api/auth/login", stranger.log_in("nobody", "x")) for _ in range(5)],
        ("post", "/api/auth/logout", me.send("POST", "/api/auth/logout", csrf="x")),
        ("post", "/api/auth/logout", me.send("POST", "/api/auth/logout", {"role": "SUPER"})),
        ("post", "/api/auth/logout", me.send("POST", "/api/auth/logout")),
        ("post", "/api/auth/logout", me.send("POST", "/api/auth/logout")),
    ]
    paths = app.openapi()["paths"]
    for method, path, response in tried:
        assert str(response.status_code) in paths[path][method]["responses"], (path, response.status_code)
    assert {r.status_code for _, _, r in tried} == {200, 204, 400, 401, 403, 409, 429}
