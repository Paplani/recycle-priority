"""권한·메뉴 관리(설계.md 4.5절): 권한 표, 메뉴, 위임, 바꾼 기록. S-09, 더-10, Q-43, Q-87"""

import pytest
from sqlalchemy import select

from app.core.db import transaction
from app.models import Delegation, Menu, PermissionLog, RolePermission
from tests.test_admin_members import FORBIDDEN, NOT_FOUND, PROFILE, delegate, open_members

PERMISSIONS = "/api/admin/permissions"
MENUS = "/api/admin/menus"
DELEGATIONS = "/api/admin/delegations"
LOGS = "/api/admin/permission-logs"


def change(role: str, menu: str, action: str, granted: bool) -> dict:
    return {"role": role, "menu": menu, "action": action, "granted": granted}


def granted(role: str, menu: str, action: str) -> bool:
    with transaction() as db:
        return db.scalar(
            select(RolePermission.granted)
            .join(Menu, Menu.id == RolePermission.menu_id)
            .where(RolePermission.role == role, Menu.code == menu, RolePermission.action == action)
        )


def permission_logs() -> list[tuple]:
    with transaction() as db:
        logs = db.scalars(select(PermissionLog).order_by(PermissionLog.id))
        return [(log.kind, log.target_role, log.action, log.change_type, log.before_value, log.after_value, log.actor_id) for log in logs]


def cell(table: dict, role: str, menu: str, action: str) -> dict | None:
    return next((c for c in table["cells"] if (c["role"], c["menu"], c["action"]) == (role, menu, action)), None)


@pytest.fixture
def staff(make_user, set_permission):
    """최고관리자, 권한 관리를 켠 중간관리자, 일반 관리자, 사용자"""
    ids = {
        "boss1": make_user("boss1", "SUPER"),
        "mid01": make_user("mid01", "MIDDLE"),
        "gen01": make_user("gen01", "GENERAL"),
        "user1": make_user("user1", "USER"),
    }
    for action in ("ACCESS", "READ", "UPDATE"):
        set_permission("MIDDLE", "PERMISSIONS", action, True)
    return ids


# ---------- 권한 표 ----------


def test_권한_표와_바꿀_수_있는_칸(staff, browser):
    table = browser("boss1").get(PERMISSIONS).json()
    assert table["roles"] == ["SUPER", "MIDDLE", "GENERAL", "USER"]
    assert [m["code"] for m in table["menus"]][:3] == ["DASHBOARD", "REPLAY", "BINS"]
    assert cell(table, "USER", "MEMBERS", "READ") is None  # 줄 수 없는 권한(–)
    assert cell(table, "SUPER", "MEMBERS", "READ") == {
        "role": "SUPER", "menu": "MEMBERS", "action": "READ", "granted": True, "can_change": False,
    }  # fmt: skip
    assert cell(table, "MIDDLE", "MEMBERS", "READ") == {
        "role": "MIDDLE", "menu": "MEMBERS", "action": "READ", "granted": False, "can_change": True,
    }  # fmt: skip
    # 위임이 없는 중간관리자는 볼 수만 있다.
    mid = browser("mid01").get(PERMISSIONS).json()
    assert not any(c["can_change"] for c in mid["cells"])
    delegate(staff["mid01"], "USER", "BINS", "READ", staff["boss1"])
    mid = browser("mid01").get(PERMISSIONS).json()
    assert [(c["role"], c["menu"], c["action"]) for c in mid["cells"] if c["can_change"]] == [("USER", "BINS", "READ")]


def test_처음_권한은_기획서_표와_같다(staff, browser):
    """NFR-13: 회원 관리는 최고관리자만 켜짐, 중간·일반은 꺼짐(△), 사용자는 없음(–)"""
    table = browser("boss1").get(PERMISSIONS).json()
    for role, expected in (("SUPER", True), ("GENERAL", False)):
        for action in ("ACCESS", "READ", "CREATE", "UPDATE", "STATUS"):
            assert cell(table, role, "MEMBERS", action)["granted"] is expected
    assert cell(table, "USER", "INSPECTIONS", "CREATE")["granted"] is True
    assert cell(table, "SUPER", "INSPECTIONS", "READ") is None
    assert cell(table, "SUPER", "QUEUE", "UPDATE")["granted"] is True
    assert cell(table, "MIDDLE", "QUEUE", "READ")["granted"] is False


def test_S09_수정권을_거두면_조회는_되고_수정은_403(staff, browser, set_permission):
    open_members(set_permission, "MIDDLE", "UPDATE")
    delegate(staff["mid01"], "USER", "MEMBERS", "UPDATE", staff["boss1"])
    mid, boss = browser("mid01"), browser("boss1")
    target = f"/api/admin/members/{staff['user1']}"
    assert mid.send("PATCH", target, PROFILE).status_code == 200

    answer = boss.send("PUT", PERMISSIONS, {"changes": [change("MIDDLE", "MEMBERS", "UPDATE", False)]})
    assert answer.status_code == 200
    assert cell(answer.json(), "MIDDLE", "MEMBERS", "UPDATE")["granted"] is False
    assert mid.get(target).status_code == 200  # 다음 요청부터: 조회는 됨
    assert mid.send("PATCH", target, PROFILE).json() == FORBIDDEN
    assert mid.get("/api/auth/me").status_code == 200  # 로그인은 남음


def test_S09_메뉴를_거두면_주소와_API가_403(staff, browser, set_permission):
    open_members(set_permission, "MIDDLE")
    mid = browser("mid01")
    assert mid.get("/api/admin/members").status_code == 200
    browser("boss1").send("PUT", PERMISSIONS, {"changes": [change("MIDDLE", "MEMBERS", "ACCESS", False)]})
    assert mid.get("/api/admin/members").json() == FORBIDDEN
    assert mid.get(f"/api/admin/members/{staff['user1']}").json() == FORBIDDEN
    assert "MEMBERS" not in [m["code"] for m in mid.get("/api/auth/me").json()["menus"]]


def test_권한을_바꾸면_기록이_남는다(staff, browser):
    boss = browser("boss1")
    body = {"changes": [change("MIDDLE", "RAW", "ACCESS", True), change("MIDDLE", "RAW", "READ", False)]}
    assert boss.send("PUT", PERMISSIONS, body).status_code == 200  # READ는 이미 꺼져 있어 바뀌지 않음
    assert permission_logs() == [("PERMISSION", "MIDDLE", "ACCESS", "GRANT", "false", "true", staff["boss1"])]
    boss.send("PUT", PERMISSIONS, {"changes": [change("MIDDLE", "RAW", "ACCESS", False)]})
    assert permission_logs()[-1][3:6] == ("REVOKE", "true", "false")


def test_더10_위임_범위_밖의_권한은_하나도_저장하지_않는다(staff, browser):
    delegate(staff["mid01"], "USER", "BINS", "READ", staff["boss1"])
    mid = browser("mid01")
    allowed = change("USER", "BINS", "READ", False)
    for outside in (
        change("USER", "DASHBOARD", "READ", False),  # 위임받지 않은 메뉴
        change("USER", "BINS", "ACCESS", False),  # 위임받지 않은 기능
        change("GENERAL", "BINS", "READ", False),  # 위임받지 않은 역할
        change("MIDDLE", "BINS", "READ", False),  # 자기 역할
        change("SUPER", "BINS", "READ", False),  # 최고관리자의 권한
        change("USER", "MEMBERS", "READ", True),  # 줄 수 없는 권한(–)
    ):
        answer = mid.send("PUT", PERMISSIONS, {"changes": [allowed, outside]})
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN), outside
    assert granted("USER", "BINS", "READ") is True
    assert permission_logs() == []
    assert mid.send("PUT", PERMISSIONS, {"changes": [allowed]}).status_code == 200
    assert granted("USER", "BINS", "READ") is False


def test_최고관리자도_최고관리자의_권한은_못_바꾼다(staff, browser):
    answer = browser("boss1").send("PUT", PERMISSIONS, {"changes": [change("SUPER", "RAW", "READ", False)]})
    assert answer.json() == FORBIDDEN
    assert granted("SUPER", "RAW", "READ") is True


def test_권한_수정권이_없으면_403(staff, browser, set_permission):
    set_permission("MIDDLE", "PERMISSIONS", "UPDATE", False)
    delegate(staff["mid01"], "USER", "BINS", "READ", staff["boss1"])
    mid = browser("mid01")
    assert mid.get(PERMISSIONS).status_code == 200
    assert not any(c["can_change"] for c in mid.get(PERMISSIONS).json()["cells"])
    assert mid.send("PUT", PERMISSIONS, {"changes": [change("USER", "BINS", "READ", False)]}).json() == FORBIDDEN
    assert browser("gen01").get(PERMISSIONS).json() == FORBIDDEN  # 처음에는 꺼짐(△)
    assert browser("user1").get(PERMISSIONS).json() == FORBIDDEN  # 없음(–)


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"changes": [change("USER", "NOPE", "READ", True)]}, "changes.0.menu"),
        ({"changes": [change("ADMIN", "BINS", "READ", True)]}, "changes.0.role"),
        ({"changes": [change("USER", "BINS", "DELETE", True)]}, "changes.0.action"),
        ({"changes": [{**change("USER", "BINS", "READ", True), "granted": "true"}]}, "changes.0.granted"),
        ({"changes": [change("USER", "BINS", "READ", True), change("USER", "BINS", "READ", False)]}, "changes.1"),
        ({"changes": [], "extra": 1}, "extra"),
        ({}, "changes"),
    ],
)
def test_권한_입력이_틀리면_400(staff, browser, body, field):
    answer = browser("boss1").send("PUT", PERMISSIONS, body)
    assert (answer.status_code, answer.json()["code"], answer.json()["field"]) == (400, "VALIDATION_ERROR", field)
    assert permission_logs() == []


def test_빈_바꾸기는_표만_준다(staff, browser):
    answer = browser("boss1").send("PUT", PERMISSIONS, {"changes": []})
    assert answer.status_code == 200 and answer.json()["cells"]


# ---------- 메뉴 ----------


def menu_item(menus: list, code: str) -> dict:
    return next(m for m in menus if m["code"] == code)


def test_메뉴_읽기와_바꾸기(staff, browser):
    boss = browser("boss1")
    menus = boss.get(MENUS).json()
    assert [m["sort_order"] for m in menus] == sorted(m["sort_order"] for m in menus)
    assert menu_item(menus, "PERMISSIONS")["is_fixed"] is True
    body = [{"code": "RAW", "name": " 원본 보기 ", "sort_order": 0, "is_active": False}]
    answer = boss.send("PUT", MENUS, body)
    assert answer.status_code == 200
    assert answer.json()[0] == {
        "code": "RAW", "name": "원본 보기", "path": "/admin/raw", "area": "ADMIN",
        "sort_order": 0, "is_active": False, "is_fixed": False, "in_nav": True,
    }  # fmt: skip
    assert "RAW" not in [m["code"] for m in boss.get("/api/auth/me").json()["menus"]]
    assert boss.get("/api/admin/members").status_code == 200  # 다른 메뉴는 그대로
    kinds = [(log[0], log[3], log[4], log[5]) for log in permission_logs()]
    assert kinds == [("MENU", "NAME", "별도 데이터 관리", "원본 보기"), ("MENU", "SORT_ORDER", "10", "0"), ("MENU", "ACTIVE", "true", "false")]


def test_Q87_권한_메뉴는_끌_수_없다(staff, browser):
    boss = browser("boss1")
    body = [
        {"code": "RAW", "name": "원본", "sort_order": 3, "is_active": True},
        {"code": "PERMISSIONS", "name": "권한", "sort_order": 1, "is_active": False},
    ]
    answer = boss.send("PUT", MENUS, body)
    assert (answer.status_code, answer.json()) == (
        409, {"code": "MENU_REQUIRED", "message": "이 메뉴는 끌 수 없습니다", "field": "1.is_active"},
    )  # fmt: skip
    assert menu_item(boss.get(MENUS).json(), "RAW")["name"] == "별도 데이터 관리"  # 하나도 저장하지 않음
    assert permission_logs() == []


@pytest.mark.parametrize(
    ("item", "field", "message"),
    [
        # 칸마다 문구(Q-210): 이름 칸, 순서가 정수가 아님, 정수이지만 0~9999 밖
        ({"name": "  "}, "0.name", "이름을 쓰세요"),
        ({"name": ""}, "0.name", "이름을 쓰세요"),
        ({"sort_order": "3"}, "0.sort_order", "순서는 숫자로 쓰세요"),
        ({"sort_order": 1.5}, "0.sort_order", "순서는 숫자로 쓰세요"),
        ({"sort_order": True}, "0.sort_order", "순서는 숫자로 쓰세요"),
        ({"sort_order": None}, "0.sort_order", "순서는 숫자로 쓰세요"),
        ({"sort_order": -1}, "0.sort_order", "순서는 0~9999 사이로 쓰세요"),
        ({"sort_order": 10000}, "0.sort_order", "순서는 0~9999 사이로 쓰세요"),
        ({"name": "가" * 31}, "0.name", "30자까지 쓸 수 있습니다"),
        ({"code": "NOPE"}, "0.code", "입력한 값을 확인해 주세요"),
        ({"is_active": "yes"}, "0.is_active", "입력한 값을 확인해 주세요"),
        ({"path": "/x"}, "0.path", "보낼 수 없는 항목입니다"),
    ],
)
def test_메뉴_입력이_틀리면_400(staff, browser, item, field, message):
    body = [{"code": "RAW", "name": "원본", "sort_order": 3, "is_active": True, **item}]
    answer = browser("boss1").send("PUT", MENUS, body)
    assert (answer.status_code, answer.json()) == (400, {"code": "VALIDATION_ERROR", "message": message, "field": field})


def test_메뉴_칸이_여럿_틀리면_칸마다_이유를_준다(staff, browser):
    """Q-210: 칸마다 errors[{field, message}]"""
    body = [
        {"code": "RAW", "name": " ", "sort_order": "x", "is_active": True},
        {"code": "QUEUE", "name": "대기", "sort_order": 10000, "is_active": True},
    ]
    answer = browser("boss1").send("PUT", MENUS, body)
    assert (answer.status_code, answer.json()) == (
        400,
        {
            "code": "VALIDATION_ERROR", "message": "이름을 쓰세요", "field": "0.name",
            "errors": [
                {"field": "0.name", "message": "이름을 쓰세요"},
                {"field": "0.sort_order", "message": "순서는 숫자로 쓰세요"},
                {"field": "1.sort_order", "message": "순서는 0~9999 사이로 쓰세요"},
            ],
        },
    )  # fmt: skip
    # 0과 9999는 받는다
    ok = [{"code": "RAW", "name": "원본", "sort_order": 0, "is_active": True}, {"code": "QUEUE", "name": "대기", "sort_order": 9999, "is_active": True}]
    assert browser("boss1").send("PUT", MENUS, ok).status_code == 200


def test_같은_메뉴를_두_번_보내면_400(staff, browser):
    item = {"code": "RAW", "name": "원본", "sort_order": 3, "is_active": True}
    answer = browser("boss1").send("PUT", MENUS, [item, item])
    assert (answer.status_code, answer.json()["field"]) == (400, "1.code")


def test_메뉴는_최고관리자만_바꾼다(staff, browser):
    mid = browser("mid01")
    assert mid.get(MENUS).status_code == 200
    body = [{"code": "RAW", "name": "원본", "sort_order": 3, "is_active": True}]
    assert mid.send("PUT", MENUS, body).json() == FORBIDDEN
    assert browser("user1").get(MENUS).json() == FORBIDDEN


# ---------- 위임 ----------


def grant_body(grantee_id: int, target_role: str = "USER", menu: str = "MEMBERS", action: str = "UPDATE") -> dict:
    return {"grantee_id": grantee_id, "target_role": target_role, "menu": menu, "action": action}


def test_위임하고_거두기(staff, browser, set_permission):
    open_members(set_permission, "MIDDLE", "UPDATE")
    boss, mid = browser("boss1"), browser("mid01")
    target = f"/api/admin/members/{staff['user1']}"
    assert mid.send("PATCH", target, PROFILE).json() == FORBIDDEN

    answer = boss.send("POST", DELEGATIONS, grant_body(staff["mid01"]))
    assert answer.status_code == 201
    made = answer.json()
    assert (made["grantee_login_id"], made["target_role"], made["menu"], made["action"]) == ("mid01", "USER", "MEMBERS", "UPDATE")
    assert (made["is_active"], made["granted_by_login_id"], made["can_revoke"]) == (True, "boss1", True)
    assert mid.send("PATCH", target, PROFILE).status_code == 200
    # 같은 위임을 또 보내도 하나다(다시 보내는 요청).
    assert boss.send("POST", DELEGATIONS, grant_body(staff["mid01"])).json()["id"] == made["id"]
    assert len(permission_logs()) == 1

    answer = boss.send("DELETE", f"{DELEGATIONS}/{made['id']}")
    assert (answer.status_code, answer.content) == (204, b"")
    assert mid.send("PATCH", target, PROFILE).json() == FORBIDDEN  # 다음 요청부터
    assert boss.send("DELETE", f"{DELEGATIONS}/{made['id']}").status_code == 204  # 이미 꺼짐
    logs = [(log[0], log[3]) for log in permission_logs()]
    assert logs == [("DELEGATION", "GRANT"), ("DELEGATION", "REVOKE")]

    listed = boss.get(DELEGATIONS).json()
    assert (listed["total"], listed["items"][0]["is_active"], listed["items"][0]["revoked_by_login_id"]) == (1, False, "boss1")
    # 다시 주면 같은 줄을 켠다.
    again = boss.send("POST", DELEGATIONS, grant_body(staff["mid01"])).json()
    assert (again["id"], again["is_active"], again["revoked_at"]) == (made["id"], True, None)


@pytest.mark.parametrize(
    ("grantee", "target_role"),
    [
        ("user1", "USER"),  # 받는 사람이 관리자가 아님
        ("boss1", "USER"),  # 자기보다 높지 않은 사람에게만
        ("mid01", "MIDDLE"),  # 대상 역할이 받는 사람보다 낮아야 함
        ("mid01", "SUPER"),
        ("gen01", "GENERAL"),
    ],
)
def test_위임_범위_밖은_403(staff, browser, grantee, target_role):
    answer = browser("boss1").send("POST", DELEGATIONS, grant_body(staff[grantee], target_role))
    assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    with transaction() as db:
        assert db.scalars(select(Delegation)).all() == []


def test_중간관리자는_받은_위임만_다시_맡긴다(staff, browser, make_user):
    make_user("mid02", "MIDDLE")
    mid = browser("mid01")
    assert mid.send("POST", DELEGATIONS, grant_body(staff["gen01"])).json() == FORBIDDEN  # 받은 위임이 없음
    delegate(staff["mid01"], "USER", "MEMBERS", "UPDATE", staff["boss1"])
    answer = mid.send("POST", DELEGATIONS, grant_body(staff["gen01"]))
    assert answer.status_code == 201
    mid02_id = browser("boss1").get("/api/admin/members?role=MIDDLE").json()["items"][0]["id"]
    assert mid.send("POST", DELEGATIONS, grant_body(mid02_id)).json() == FORBIDDEN  # 동급에게는 못 줌
    assert mid.send("POST", DELEGATIONS, grant_body(staff["gen01"], action="STATUS")).json() == FORBIDDEN


def test_Q43_위임을_거두어도_이미_준_권한은_남는다(staff, browser):
    delegate(staff["mid01"], "USER", "BINS", "READ", staff["boss1"])
    mine = delegate(staff["mid01"], "USER", "MEMBERS", "UPDATE", staff["boss1"])
    mid, boss = browser("mid01"), browser("boss1")
    assert mid.send("PUT", PERMISSIONS, {"changes": [change("USER", "BINS", "READ", False)]}).status_code == 200
    given = mid.send("POST", DELEGATIONS, grant_body(staff["gen01"])).json()

    boss.send("DELETE", f"{DELEGATIONS}/{mine}")
    assert granted("USER", "BINS", "READ") is False  # 바꾼 권한은 그대로
    with transaction() as db:
        assert db.get(Delegation, given["id"]).is_active is True  # 준 위임도 그대로
    # 새로 주거나 거둘 수는 없다.
    assert mid.send("DELETE", f"{DELEGATIONS}/{given['id']}").json() == FORBIDDEN
    assert mid.send("POST", DELEGATIONS, grant_body(staff["gen01"])).json() == FORBIDDEN


def test_위임_입력과_없는_대상(staff, browser):
    boss = browser("boss1")
    answer = boss.send("POST", DELEGATIONS, grant_body(999999))
    assert (answer.status_code, answer.json()["code"]) == (404, "NOT_FOUND")
    answer = boss.send("POST", DELEGATIONS, grant_body(staff["mid01"], menu="NOPE"))
    assert (answer.status_code, answer.json()["field"]) == (400, "menu")
    answer = boss.send("POST", DELEGATIONS, {**grant_body(staff["mid01"]), "grantee_id": "1"})
    assert (answer.status_code, answer.json()["field"]) == (400, "grantee_id")
    answer = boss.send("POST", DELEGATIONS, {**grant_body(staff["mid01"]), "action": "DELETE"})
    assert (answer.status_code, answer.json()["field"]) == (400, "action")
    assert boss.send("DELETE", f"{DELEGATIONS}/999999").json() == NOT_FOUND
    # 지운 회원에게는 줄 수 없다.
    boss.send("DELETE", f"/api/admin/members/{staff['gen01']}")
    assert boss.send("POST", DELEGATIONS, grant_body(staff["gen01"])).status_code == 404


def test_위임은_권한_수정권이_있어야(staff, browser, set_permission):
    made = delegate(staff["gen01"], "USER", "BINS", "READ", staff["boss1"])
    set_permission("MIDDLE", "PERMISSIONS", "UPDATE", False)
    delegate(staff["mid01"], "USER", "BINS", "READ", staff["boss1"])
    mid = browser("mid01")
    assert mid.get(DELEGATIONS).status_code == 200
    assert mid.send("POST", DELEGATIONS, grant_body(staff["gen01"], menu="BINS", action="READ")).json() == FORBIDDEN
    assert mid.send("DELETE", f"{DELEGATIONS}/{made}").json() == FORBIDDEN
    assert not any(item["can_revoke"] for item in mid.get(DELEGATIONS).json()["items"])


# ---------- 기록 ----------


def test_바꾼_기록(staff, browser):
    boss = browser("boss1")
    boss.send("PUT", PERMISSIONS, {"changes": [change("MIDDLE", "RAW", "ACCESS", True)]})
    boss.send("POST", DELEGATIONS, grant_body(staff["mid01"]))
    boss.send("PUT", MENUS, [{"code": "RAW", "name": "원본", "sort_order": 10, "is_active": True}])  # 이름만 바꿈
    logs = boss.get(LOGS).json()
    assert logs["total"] == 3
    assert [item["kind"] for item in logs["items"]] == ["MENU", "DELEGATION", "PERMISSION"]  # 최근 것부터
    delegation = logs["items"][1]
    assert (delegation["target_login_id"], delegation["menu"], delegation["menu_name"]) == ("mid01", "MEMBERS", "회원 관리")
    assert (delegation["actor_login_id"], delegation["change_type"]) == ("boss1", "GRANT")
    assert [i["kind"] for i in boss.get(f"{LOGS}?kind=PERMISSION").json()["items"]] == ["PERMISSION"]
    assert [i["target_role"] for i in boss.get(f"{LOGS}?role=USER").json()["items"]] == ["USER"]
    answer = boss.get(f"{LOGS}?kind=OTHER")
    assert answer.json() == {"code": "INVALID_FILTER", "message": "조회 조건을 확인해 주세요: 종류", "field": "kind"}
    assert boss.get(f"{LOGS}?role=ADMIN").json()["field"] == "role"
    assert browser("user1").get(LOGS).json() == FORBIDDEN
    assert browser().get(LOGS).status_code == 401


def test_로그인과_CSRF(staff, browser):
    stranger, boss = browser(), browser("boss1")
    for method, path, body in (
        ("PUT", PERMISSIONS, {"changes": []}),
        ("PUT", MENUS, []),
        ("POST", DELEGATIONS, grant_body(staff["mid01"])),
        ("DELETE", f"{DELEGATIONS}/1", None),
    ):
        assert stranger.send(method, path, body).status_code == 401
        assert boss.send(method, path, body, csrf="x").json()["code"] == "CSRF_INVALID"


# ---------- 위임 받는 사람 후보 ----------


def candidates(who) -> list[tuple[str, str]]:
    answer = who.get(DELEGATIONS).json()
    return [(item["login_id"], item["role"]) for item in answer["candidates"]]


def test_받는_사람_후보는_자기보다_낮은_켜진_관리자(staff, browser, make_user, set_permission):
    make_user("gen02", "GENERAL")
    make_user("gen03", "GENERAL", status="INACTIVE")
    make_user("mid02", "MIDDLE")
    make_user("boss2", "SUPER")
    gone = make_user("gen04", "GENERAL")
    boss = browser("boss1")
    boss.send("DELETE", f"/api/admin/members/{gone}")
    answer = boss.get(DELEGATIONS).json()
    assert set(answer["candidates"][0]) == {"id", "login_id", "display_name", "role"}
    assert answer["candidates"][0]["id"] == staff["mid01"]
    # 최고관리자: 중간·일반 관리자(높은 역할부터, 아이디 순). 사용자·꺼진·지운 회원·최고관리자는 빠진다.
    assert candidates(boss) == [("mid01", "MIDDLE"), ("mid02", "MIDDLE"), ("gen01", "GENERAL"), ("gen02", "GENERAL")]
    # 중간관리자: 일반 관리자만. 회원 관리 메뉴가 없어도 고를 수 있다.
    mid = browser("mid01")
    assert mid.get("/api/admin/members").status_code == 403
    assert candidates(mid) == [("gen01", "GENERAL"), ("gen02", "GENERAL")]
    # 일반 관리자는 자기보다 낮은 관리자가 없다.
    for action in ("ACCESS", "READ", "UPDATE"):
        set_permission("GENERAL", "PERMISSIONS", action, True)
    assert candidates(browser("gen01")) == []
    # 권한 수정권이 없으면 빈 목록.
    set_permission("MIDDLE", "PERMISSIONS", "UPDATE", False)
    assert candidates(mid) == []


# ---------- 다시 위임(Q-158)과 보이는 범위(Q-160) ----------


def test_Q158_켜진_위임을_다시_맡기면_바꾸지_않는다(staff, browser):
    boss = browser("boss1")
    delegate(staff["mid01"], "USER", "MEMBERS", "UPDATE", staff["boss1"])
    mid = browser("mid01")
    first = mid.send("POST", DELEGATIONS, grant_body(staff["gen01"]))
    assert first.status_code == 201
    made = first.json()
    again = mid.send("POST", DELEGATIONS, grant_body(staff["gen01"]))
    assert again.status_code == 201  # 그대로 성공
    assert again.json() == made  # 준 사람과 시각도 그대로
    # 다른 사람이 같은 위임을 다시 맡겨도 바꾸지 않는다.
    by_boss = boss.send("POST", DELEGATIONS, grant_body(staff["gen01"])).json()
    assert (by_boss["id"], by_boss["granted_by_login_id"], by_boss["created_at"]) == (made["id"], "mid01", made["created_at"])
    with transaction() as db:
        assert len(db.scalars(select(Delegation).where(Delegation.grantee_id == staff["gen01"])).all()) == 1
    assert [log[3] for log in permission_logs()] == ["GRANT"]


def test_Q158_거둔_위임을_다시_맡기면_같은_줄을_켜고_기록한다(staff, browser):
    boss = browser("boss1")
    made = boss.send("POST", DELEGATIONS, grant_body(staff["gen01"])).json()
    boss.send("DELETE", f"{DELEGATIONS}/{made['id']}")
    delegate(staff["mid01"], "USER", "MEMBERS", "UPDATE", staff["boss1"])
    again = browser("mid01").send("POST", DELEGATIONS, grant_body(staff["gen01"]))
    assert again.status_code == 201
    body = again.json()
    assert (body["id"], body["is_active"], body["granted_by_login_id"]) == (made["id"], True, "mid01")
    assert (body["revoked_by_login_id"], body["revoked_at"]) == (None, None)
    logs = [(log[0], log[3], log[6]) for log in permission_logs()]
    assert logs == [
        ("DELEGATION", "GRANT", staff["boss1"]),
        ("DELEGATION", "REVOKE", staff["boss1"]),
        ("DELEGATION", "GRANT", staff["mid01"]),
    ]
    with transaction() as db:
        assert len(db.scalars(select(Delegation).where(Delegation.grantee_id == staff["gen01"])).all()) == 1


def test_Q160_조회권이_있으면_위임과_기록이_모두_보인다(staff, browser, set_permission):
    boss = browser("boss1")
    boss.send("POST", DELEGATIONS, grant_body(staff["mid01"]))
    boss.send("POST", DELEGATIONS, grant_body(staff["gen01"], action="STATUS"))
    boss.send("PUT", PERMISSIONS, {"changes": [change("MIDDLE", "RAW", "ACCESS", True)]})
    # 일반 관리자에게 권한 메뉴의 조회만 준다. 자기보다 높은 중간관리자가 받은 위임과 기록도 보인다.
    for action in ("ACCESS", "READ"):
        set_permission("GENERAL", "PERMISSIONS", action, True)
    gen = browser("gen01")
    listed = gen.get(DELEGATIONS).json()
    assert listed["total"] == 2
    assert sorted(item["grantee_login_id"] for item in listed["items"]) == ["gen01", "mid01"]
    assert not any(item["can_revoke"] for item in listed["items"])
    assert listed["candidates"] == []
    logs = gen.get(LOGS).json()
    assert logs["total"] == 3
    assert {item["target_role"] for item in logs["items"]} == {"USER", "MIDDLE"}
    assert gen.get(f"{LOGS}?role=MIDDLE").json()["total"] == 1
    # 조회권이 없으면 둘 다 403.
    set_permission("GENERAL", "PERMISSIONS", "READ", False)
    assert gen.get(DELEGATIONS).json() == FORBIDDEN
    assert gen.get(LOGS).json() == FORBIDDEN


def test_위임_목록의_설명서(app):
    schema = app.openapi()["components"]["schemas"]
    page = next(value for name, value in schema.items() if "candidates" in value.get("properties", {}))
    assert {"items", "total", "page", "size", "candidates"} <= set(page["properties"])
