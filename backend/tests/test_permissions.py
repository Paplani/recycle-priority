"""권한 검사, 쓸 수 있는 메뉴, 첫 화면"""

from typing import Annotated

import pytest
from fastapi import Depends
from sqlalchemy import update

from app.core.auth import require_permission
from app.core.db import transaction
from app.models import Menu, User
from app.schemas.common import InModel
from app.services.sessions import CurrentLogin

FORBIDDEN = {"code": "FORBIDDEN", "message": "권한이 없습니다"}
ADMIN_CODES = ["MEMBERS", "PERMISSIONS", "RESULTS", "RAW", "ACTIONS", "QUEUE"]


class MemoIn(InModel):
    memo: str


@pytest.fixture
def app(app):
    """시험에서만 쓰는 주소를 더한다."""

    @app.get("/api/probe/members")
    def read(login: Annotated[CurrentLogin, Depends(require_permission("MEMBERS", "READ"))]):
        return {"role": login.role}

    @app.patch("/api/probe/members")
    def change(body: MemoIn, login: Annotated[CurrentLogin, Depends(require_permission("MEMBERS", "UPDATE"))]):
        return {"memo": body.memo}

    @app.get("/api/probe/inspections", dependencies=[Depends(require_permission("INSPECTIONS", "READ"))])
    def inspections():
        return {}

    return app


def set_menu(code: str, **values) -> None:
    with transaction() as db:
        db.execute(update(Menu).where(Menu.code == code).values(**values))


def codes(me) -> list[str]:
    return [menu["code"] for menu in me.get("/api/auth/me").json()["menus"]]


def first_path(me):
    return me.get("/api/auth/me").json()["first_path"]


def test_확인하는_순서(make_user, browser, app):
    make_user("user1", "USER")
    make_user("boss1", "SUPER")
    stranger, user, boss = browser(), browser("user1"), browser("boss1")
    # 글이 틀려도 로그인 → CSRF → 권한 → 입력의 순서로 답한다.
    for body in ({"memo": 1}, {}):
        assert stranger.send("PATCH", "/api/probe/members", body).status_code == 401
        assert user.send("PATCH", "/api/probe/members", body, csrf="x").json()["code"] == "CSRF_INVALID"
        answer = user.send("PATCH", "/api/probe/members", body)
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
        assert boss.send("PATCH", "/api/probe/members", body).status_code == 400
    assert boss.send("PATCH", "/api/probe/members", {"memo": "a"}).json() == {"memo": "a"}
    broken = {"content": b"{", "headers": {"Content-Type": "application/json", "X-CSRF-Token": user.csrf}}
    assert user.client.patch("/api/probe/members", **broken).json() == FORBIDDEN


def test_줄_수_없는_권한은_403(make_user, browser):
    make_user("boss1", "SUPER")
    make_user("user1", "USER")
    assert browser("boss1").get("/api/probe/inspections").json() == FORBIDDEN  # 점검 요청은 사용자만(Q-95)
    assert browser("user1").get("/api/probe/inspections").status_code == 200


def test_수정권을_거두면_다음_요청부터_수정만_막힌다(make_user, browser, set_permission):
    make_user("mid01", "MIDDLE")
    me = browser("mid01")
    assert me.get("/api/probe/members").json() == FORBIDDEN  # 처음에는 꺼져 있다
    for action in ("ACCESS", "READ", "UPDATE"):
        set_permission("MIDDLE", "MEMBERS", action, True)
    assert me.get("/api/probe/members").status_code == 200
    assert me.send("PATCH", "/api/probe/members", {"memo": "a"}).status_code == 200

    set_permission("MIDDLE", "MEMBERS", "UPDATE", False)
    assert me.send("PATCH", "/api/probe/members", {"memo": "a"}).json() == FORBIDDEN
    assert me.get("/api/probe/members").status_code == 200
    members_menu = next(m for m in me.get("/api/auth/me").json()["menus"] if m["code"] == "MEMBERS")
    assert members_menu["actions"] == ["ACCESS", "READ"]
    # 막혀도 로그인은 남는다.
    assert me.get("/api/auth/me").status_code == 200


def test_메뉴를_거두면_조회와_수정이_모두_막힌다(make_user, browser, set_permission):
    make_user("mid01", "MIDDLE")
    me = browser("mid01")
    for action in ("ACCESS", "READ", "UPDATE"):
        set_permission("MIDDLE", "MEMBERS", action, True)
    assert me.get("/api/probe/members").status_code == 200
    set_permission("MIDDLE", "MEMBERS", "ACCESS", False)
    assert me.get("/api/probe/members").json() == FORBIDDEN
    assert me.send("PATCH", "/api/probe/members", {"memo": "a"}).json() == FORBIDDEN
    assert "MEMBERS" not in codes(me)


def test_메뉴를_끄면_최고관리자도_막힌다(make_user, browser):
    make_user("boss1", "SUPER")
    me = browser("boss1")
    set_menu("MEMBERS", is_active=False)
    assert me.get("/api/probe/members").json() == FORBIDDEN
    assert "MEMBERS" not in codes(me)


def test_역할이_바뀌면_다음_요청부터_적용된다(make_user, browser):
    make_user("boss1", "SUPER")
    me = browser("boss1")
    assert me.get("/api/probe/members").json() == {"role": "SUPER"}
    with transaction() as db:
        db.execute(update(User).values(role="USER"))
    assert me.get("/api/probe/members").json() == FORBIDDEN
    assert me.get("/api/auth/me").json()["user"]["role"] == "USER"


def test_없는_기능은_만들_수_없다():
    with pytest.raises(ValueError):
        require_permission("MEMBERS", "DELETE")


# ---------- 메뉴와 첫 화면 ----------


def test_로그인_상태의_모양(make_user, browser):
    user_id = make_user("user1", "USER")
    state = browser("user1").get("/api/auth/me").json()
    menu = ["ACCESS", "READ"]
    assert state == {
        "user": {"id": user_id, "login_id": "user1", "display_name": "김하나", "role": "USER"},
        "menus": [
            {
                "code": code,
                "name": name,
                "path": path,
                "area": "USER",
                "in_nav": path is not None,
                "actions": actions,
            }
            for code, name, path, actions in (
                ("DASHBOARD", "대시보드·기간 비교", "/dashboard", menu),
                ("REPLAY", "지난 자료 재생", "/replay", menu),  # 0005
                ("BINS", "목록·상세", "/bins", [*menu, "DOWNLOAD"]),  # CSV 받기(0004)
                ("INSPECTIONS", "점검 요청·내 점검 요청", "/requests", [*menu, "CREATE"]),
                ("CHATBOT", "챗봇", None, menu),
                ("PRESETS", "조회 조건 저장", None, [*menu, "CREATE"]),
            )
        ],
        "first_path": "/dashboard",
    }


def test_처음_권한의_메뉴와_첫_화면(make_user, browser):
    everyone = ["DASHBOARD", "REPLAY", "BINS", "CHATBOT", "PRESETS"]
    for role, expected, path in (
        ("SUPER", [*everyone, *ADMIN_CODES], "/admin/members"),
        ("MIDDLE", everyone, "/dashboard"),
        ("GENERAL", everyone, "/dashboard"),
    ):
        login_id = f"u_{role.lower()}"
        make_user(login_id, role)
        me = browser(login_id)
        assert (codes(me), first_path(me)) == (expected, path)


def test_Q118_조회가_꺼진_메뉴는_빠진다(make_user, browser, set_permission):
    make_user("mid01", "MIDDLE")
    me = browser("mid01")
    set_permission("MIDDLE", "MEMBERS", "ACCESS", True)  # 조회는 꺼짐
    assert "MEMBERS" not in codes(me)
    assert first_path(me) == "/dashboard"
    set_permission("MIDDLE", "RAW", "READ", True)  # 접근은 꺼짐
    assert "RAW" not in codes(me)
    set_permission("MIDDLE", "MEMBERS", "READ", True)
    assert "MEMBERS" in codes(me)
    assert first_path(me) == "/admin/members"


def test_메뉴_순서와_이름을_따른다(make_user, browser):
    make_user("boss1", "SUPER")
    me = browser("boss1")
    set_menu("RAW", sort_order=0, name="원본")
    state = me.get("/api/auth/me").json()
    assert (state["menus"][0]["code"], state["menus"][0]["name"]) == ("RAW", "원본")
    assert state["first_path"] == "/admin/raw"


def test_첫_화면이_꺼졌을_때(make_user, browser, set_permission):
    make_user("user1", "USER")
    make_user("mid01", "MIDDLE")
    user, admin = browser("user1"), browser("mid01")
    for role in ("USER", "MIDDLE"):
        set_permission(role, "DASHBOARD", "READ", False)
    # 켜진 메뉴 중 첫째(Q-93). 대시보드 다음은 지난 자료 재생이다
    assert (first_path(user), first_path(admin)) == ("/replay", "/replay")
    for role in ("USER", "MIDDLE"):
        set_permission(role, "REPLAY", "ACCESS", False)
    assert (first_path(user), first_path(admin)) == ("/bins", "/bins")
    for role in ("USER", "MIDDLE"):
        set_permission(role, "BINS", "ACCESS", False)
    # 관리자에게 남은 챗봇과 조회 조건 저장은 주소가 없다.
    assert (first_path(user), first_path(admin)) == ("/requests", None)
    assert codes(admin) == ["CHATBOT", "PRESETS"]
    for code in ("CHATBOT", "PRESETS"):
        set_permission("MIDDLE", code, "ACCESS", False)
    assert (codes(admin), first_path(admin)) == ([], None)
    # 메뉴가 하나도 없어도 내 정보는 열린다(Q-92).
    assert admin.get("/api/me").status_code == 200
