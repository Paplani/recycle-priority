"""회원 관리(설계.md 4.5절): S-10, S-11, 더-03, 더-10, 더-11과 400·401·403·404·409, 기록"""

import pytest
from sqlalchemy import select

from app.core.db import transaction
from app.models import Delegation, LoginSession, MemberLog, Menu, PermissionLog, User
from tests.conftest import NEW_PASSWORD, PASSWORD

URL = "/api/admin/members"
FORBIDDEN = {"code": "FORBIDDEN", "message": "권한이 없습니다"}
NOT_FOUND = {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다. 목록을 다시 불러옵니다"}
DELETED = {"code": "NOT_FOUND", "message": "삭제된 회원입니다. 목록을 다시 불러옵니다."}  # 지운 회원(Q-205)
LAST_SUPER = {"code": "LAST_SUPER_ADMIN", "message": "최고관리자는 한 명 이상 있어야 합니다"}
NEW_MEMBER = {
    "login_id": "New_User1",
    "display_name": " 새 회원 ",
    "email": "New@Example.com",
    "phone": "010-1234-5678",
    "password": PASSWORD,
    "password_confirm": PASSWORD,
}
PROFILE = {"display_name": "고친 이름", "email": "fixed@example.com", "phone": ""}


def open_members(set_permission, role: str, *actions: str) -> None:
    """처음에는 꺼진(△) 회원 관리 권한을 그 역할에 켠다."""
    for action in ("ACCESS", "READ", *actions):
        set_permission(role, "MEMBERS", action, True)


def delegate(grantee_id: int, target_role: str, menu: str, action: str, by: int, active: bool = True) -> int:
    with transaction() as db:
        menu_id = db.scalar(select(Menu.id).where(Menu.code == menu))
        delegation = Delegation(
            grantee_id=grantee_id, target_role=target_role, menu_id=menu_id, action=action,
            is_active=active, granted_by=by,
        )  # fmt: skip
        db.add(delegation)
        db.flush()
        return delegation.id


def user(user_id: int) -> User:
    with transaction() as db:
        return db.get(User, user_id)


def member_logs(user_id: int) -> list[tuple[int | None, str, str | None]]:
    with transaction() as db:
        logs = db.scalars(select(MemberLog).where(MemberLog.target_user_id == user_id).order_by(MemberLog.id))
        return [(log.actor_user_id, log.action, log.changed_fields) for log in logs]


@pytest.fixture
def team(make_user, set_permission):
    """최고관리자, 회원 관리를 켠 중간·일반 관리자, 사용자 둘"""
    ids = {
        "boss1": make_user("boss1", "SUPER"),
        "mid01": make_user("mid01", "MIDDLE"),
        "mid02": make_user("mid02", "MIDDLE"),
        "gen01": make_user("gen01", "GENERAL"),
        "user1": make_user("user1", "USER"),
        "user2": make_user("user2", "USER"),
    }
    open_members(set_permission, "MIDDLE", "CREATE", "UPDATE", "STATUS")
    open_members(set_permission, "GENERAL", "CREATE", "UPDATE", "STATUS")
    return ids


# ---------- 목록과 상세 ----------


def test_보이는_회원은_자기보다_낮은_역할만(team, browser):
    def seen(login_id):
        answer = browser(login_id).get(URL).json()
        assert answer["total"] == len(answer["items"]) and answer["size"] == 20 and answer["page"] == 1
        return sorted(item["login_id"] for item in answer["items"])

    assert seen("boss1") == sorted(team)  # 최고관리자는 자기와 모두(Q-22)
    assert seen("mid01") == ["gen01", "user1", "user2"]
    assert seen("gen01") == ["user1", "user2"]


def test_목록의_칸과_순서(team, browser):
    item = browser("boss1").get(URL).json()["items"][0]
    assert set(item) == {"id", "login_id", "display_name", "email", "phone", "role", "status", "join_route", "created_at"}
    assert item["login_id"] == "user2"  # 나중에 가입한 회원부터
    assert "password_hash" not in item


def test_검색과_거르기(team, browser, make_user):
    fox = make_user("kimfox", "USER", status="INACTIVE")
    with transaction() as db:
        db.get(User, fox).display_name = "Fox 김"
    me = browser("boss1")

    def found(query):
        return [item["login_id"] for item in me.get(f"{URL}?{query}").json()["items"]]

    assert found("q=KIMF") == ["kimfox"]  # 아이디의 일부, 대소문자 무시
    assert found("q=fox") == ["kimfox"]  # 이름의 일부
    assert found("q=%20%20") == found("")  # 빈칸만이면 거르지 않음
    assert found("q=%25") == []  # %는 글자 그대로
    assert found("q=_") == []
    assert sorted(found("role=MIDDLE")) == ["mid01", "mid02"]
    assert found("status=INACTIVE") == ["kimfox"]
    assert found("role=USER&status=ACTIVE") == ["user2", "user1"]
    assert browser("gen01").get(f"{URL}?role=MIDDLE").json()["items"] == []  # 볼 수 없는 역할


@pytest.mark.parametrize(
    ("query", "field", "message"),
    [
        ("role=ADMIN", "role", "조회 조건을 확인해 주세요: 역할"),
        ("status=GONE", "status", "조회 조건을 확인해 주세요: 상태"),
        ("page=0", "page", "조회 조건을 확인해 주세요: 쪽 번호"),
    ],
)
def test_목록의_조건이_틀리면_400(team, browser, query, field, message):
    answer = browser("boss1").get(f"{URL}?{query}")
    assert (answer.status_code, answer.json()) == (400, {"code": "INVALID_FILTER", "message": message, "field": field})


def test_쪽을_나눈다(make_user, browser):
    make_user("boss1", "SUPER")
    for number in range(25):
        make_user(f"user{number:02}", "USER")
    me = browser("boss1")
    second = me.get(f"{URL}?page=2").json()
    assert (second["total"], len(second["items"]), second["page"]) == (26, 6, 2)


def test_상세(team, browser):
    answer = browser("boss1").get(f"{URL}/{team['user1']}")
    body = answer.json()
    assert answer.status_code == 200
    assert (body["login_id"], body["role"], body["deleted_at"]) == ("user1", "USER", None)
    assert (body["can_update"], body["can_change_status"], body["can_change_role"]) == (True, True, True)
    # 최고관리자 자신은 화면에서 바꿀 수 없다.
    me = browser("boss1").get(f"{URL}/{team['boss1']}").json()
    assert (me["can_update"], me["can_change_status"], me["can_change_role"]) == (False, False, False)
    # 위임이 없는 중간관리자는 볼 수만 있다.
    mid = browser("mid01").get(f"{URL}/{team['user1']}").json()
    assert (mid["can_update"], mid["can_change_status"], mid["can_change_role"]) == (False, False, False)


def test_상세의_404와_403(team, browser):
    assert browser("boss1").get(f"{URL}/999999").json() == NOT_FOUND
    gen = browser("gen01")
    for target in ("boss1", "mid01", "gen01"):  # 높은 역할, 같은 역할, 자기
        answer = gen.get(f"{URL}/{team[target]}")
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert browser("boss1").get(f"{URL}/abc").status_code == 400


def test_로그인과_권한(team, browser, set_permission):
    stranger = browser()
    assert stranger.get(URL).status_code == 401
    assert stranger.send("POST", URL, NEW_MEMBER).status_code == 401
    assert browser("user1").get(URL).json() == FORBIDDEN  # 사용자에게는 없는 메뉴
    assert browser("boss1").send("POST", URL, NEW_MEMBER, csrf="x").json()["code"] == "CSRF_INVALID"
    # 처음 권한 표대로면 중간·일반 관리자의 회원 관리는 꺼져 있다(NFR-13).
    set_permission("MIDDLE", "MEMBERS", "ACCESS", False)
    assert browser("mid01").get(URL).json() == FORBIDDEN


# ---------- 등록 ----------


def test_등록은_사용자_역할로만(team, browser):
    answer = browser("gen01").send("POST", URL, {**NEW_MEMBER, "phone": None})
    assert answer.status_code == 201
    body = answer.json()
    assert (body["login_id"], body["display_name"], body["email"]) == ("new_user1", "새 회원", "new@example.com")
    assert (body["role"], body["status"], body["join_route"], body["phone"]) == ("USER", "ACTIVE", "ADMIN", None)
    assert member_logs(body["id"]) == [(team["gen01"], "CREATE", None)]
    assert browser().log_in("new_user1").status_code == 200


def test_등록_입력과_중복(team, browser):
    boss = browser("boss1")
    answer = boss.send("POST", URL, {**NEW_MEMBER, "role": "SUPER"})
    assert (answer.status_code, answer.json()["field"]) == (400, "role")
    answer = boss.send("POST", URL, {**NEW_MEMBER, "password_confirm": "different pass 1"})
    assert answer.json() == {"code": "VALIDATION_ERROR", "message": "확인값이 다릅니다", "field": "password_confirm"}
    # 비워서 보낸 비밀번호 칸은 “필수 항목입니다”(Q-219)
    answer = boss.send("POST", URL, {**NEW_MEMBER, "password": "", "password_confirm": ""})
    assert [(e["field"], e["message"]) for e in answer.json()["errors"]] == [
        ("password", "필수 항목입니다"), ("password_confirm", "필수 항목입니다"),
    ]  # fmt: skip
    answer = boss.send("POST", URL, {**NEW_MEMBER, "email": "abc@"})  # Q-190: 가입과 같은 칸 문구
    assert answer.json() == {"code": "VALIDATION_ERROR", "message": "이메일 형식이 올바르지 않습니다", "field": "email"}
    answer = boss.send("POST", URL, {**NEW_MEMBER, "phone": "0101234"})
    assert answer.json() == {"code": "VALIDATION_ERROR", "message": "숫자 10~11자리로 입력하세요", "field": "phone"}
    assert boss.send("POST", URL, {**NEW_MEMBER, "login_id": "USER1"}).json()["code"] == "DUPLICATE_LOGIN_ID"
    answer = boss.send("POST", URL, {**NEW_MEMBER, "email": "user1@example.com"})
    assert (answer.status_code, answer.json()["code"], answer.json()["field"]) == (409, "DUPLICATE_EMAIL", "email")
    with transaction() as db:
        assert db.scalar(select(User).where(User.login_id == "new_user1")) is None


def test_더10_등록권을_거두면_등록은_403(team, browser, set_permission):
    mid = browser("mid01")
    set_permission("MIDDLE", "MEMBERS", "CREATE", False)
    assert mid.send("POST", URL, NEW_MEMBER).json() == FORBIDDEN
    assert mid.get(URL).status_code == 200  # 조회는 된다
    with transaction() as db:
        assert db.scalar(select(User).where(User.login_id == "new_user1")) is None


# ---------- 고치기 ----------


def test_최고관리자가_회원_정보를_고친다(team, browser):
    answer = browser("boss1").send("PATCH", f"{URL}/{team['user1']}", PROFILE)
    assert answer.status_code == 200
    body = answer.json()
    assert (body["display_name"], body["email"], body["phone"]) == ("고친 이름", "fixed@example.com", None)
    assert member_logs(team["user1"]) == [(team["boss1"], "UPDATE", "display_name,email")]
    # 같은 값이면 기록하지 않는다.
    browser("boss1").send("PATCH", f"{URL}/{team['user1']}", PROFILE)
    assert len(member_logs(team["user1"])) == 1


def test_고치기_입력과_이메일_중복(team, browser):
    boss = browser("boss1")
    answer = boss.send("PATCH", f"{URL}/{team['user1']}", {**PROFILE, "email": "user2@example.com"})
    assert (answer.status_code, answer.json()["code"]) == (409, "DUPLICATE_EMAIL")
    answer = boss.send("PATCH", f"{URL}/{team['user1']}", {"display_name": "", "email": "x", "phone": "1"})
    assert (answer.status_code, len(answer.json()["errors"])) == (400, 3)
    assert answer.json()["errors"][1:] == [  # Q-190: 가입과 같은 칸 문구
        {"field": "email", "message": "이메일 형식이 올바르지 않습니다"},
        {"field": "phone", "message": "숫자 10~11자리로 입력하세요"},
    ]
    answer = boss.send("PATCH", f"{URL}/{team['user1']}", {**PROFILE, "role": "SUPER"})
    assert (answer.status_code, answer.json()["field"]) == (400, "role")
    assert user(team["user1"]).display_name == "김하나"


def test_더10_위임이_없거나_범위_밖이면_고치지_못한다(team, browser):
    mid = browser("mid01")
    target = f"{URL}/{team['user1']}"
    assert mid.send("PATCH", target, PROFILE).json() == FORBIDDEN  # 위임 없음
    delegate(team["mid01"], "GENERAL", "MEMBERS", "UPDATE", team["boss1"])  # 다른 역할의 위임
    delegate(team["mid01"], "USER", "MEMBERS", "STATUS", team["boss1"])  # 다른 기능의 위임
    delegate(team["mid01"], "USER", "RESULTS", "UPDATE", team["boss1"])  # 다른 메뉴의 위임
    assert mid.send("PATCH", target, PROFILE).json() == FORBIDDEN
    assert mid.send("POST", f"{target}/password", {"new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD}).json() == FORBIDDEN
    assert user(team["user1"]).display_name == "김하나"
    # 셋이 모두 맞는 위임(Q-85)
    delegate(team["mid01"], "USER", "MEMBERS", "UPDATE", team["boss1"])
    assert mid.send("PATCH", target, PROFILE).status_code == 200
    assert member_logs(team["user1"])[-1][0] == team["mid01"]


def test_더10_동급과_상위는_고치지_못한다(team, browser):
    delegate(team["mid01"], "GENERAL", "MEMBERS", "UPDATE", team["boss1"])
    mid = browser("mid01")
    for target in ("mid02", "mid01", "boss1"):
        answer = mid.send("PATCH", f"{URL}/{team[target]}", PROFILE)
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert mid.send("PATCH", f"{URL}/{team['gen01']}", PROFILE).status_code == 200


def test_꺼진_위임으로는_못_고친다(team, browser):
    delegate(team["mid01"], "USER", "MEMBERS", "UPDATE", team["boss1"], active=False)
    assert browser("mid01").send("PATCH", f"{URL}/{team['user1']}", PROFILE).json() == FORBIDDEN


def test_수정권을_거두면_위임이_있어도_403(team, browser, set_permission):
    delegate(team["mid01"], "USER", "MEMBERS", "UPDATE", team["boss1"])
    set_permission("MIDDLE", "MEMBERS", "UPDATE", False)
    assert browser("mid01").send("PATCH", f"{URL}/{team['user1']}", PROFILE).json() == FORBIDDEN


def test_최고관리자의_정보와_비밀번호는_화면에서_못_바꾼다(team, browser, make_user):
    other = make_user("boss2", "SUPER")
    boss = browser("boss1")
    password = {"new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD}
    for target in (team["boss1"], other):  # 자기와 다른 최고관리자
        assert boss.send("PATCH", f"{URL}/{target}", PROFILE).json() == FORBIDDEN
        assert boss.send("POST", f"{URL}/{target}/password", password).json() == FORBIDDEN
    assert boss.get("/api/auth/me").status_code == 200


# ---------- 새 비밀번호 ----------


def test_더11_새_비밀번호(team, browser):
    target = browser("user1")
    body = {"new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD}
    answer = browser("boss1").send("POST", f"{URL}/{team['user1']}/password", body)
    assert (answer.status_code, answer.content) == (204, b"")
    assert target.get("/api/auth/me").status_code == 401  # 남은 로그인도 끝남
    assert browser().log_in("user1", PASSWORD).json()["code"] == "LOGIN_FAILED"
    assert browser().log_in("user1", NEW_PASSWORD).status_code == 200
    assert member_logs(team["user1"]) == [(team["boss1"], "PASSWORD_ISSUE", "password_hash")]


def test_새_비밀번호_입력(team, browser):
    boss = browser("boss1")
    path = f"{URL}/{team['user1']}/password"
    answer = boss.send("POST", path, {"new_password": "short", "new_password_confirm": "short2"})
    assert answer.status_code == 400
    assert [e["field"] for e in answer.json()["errors"]] == ["new_password", "new_password_confirm"]
    answer = boss.send("POST", path, {"new_password": NEW_PASSWORD})
    assert (answer.status_code, answer.json()["field"]) == (400, "new_password_confirm")
    # 비워서 보낸 새 비밀번호·확인은 “필수 항목입니다”(Q-219, 회원 상세도 같음)
    answer = boss.send("POST", path, {"new_password": "", "new_password_confirm": ""})
    assert [(e["field"], e["message"]) for e in answer.json()["errors"]] == [
        ("new_password", "필수 항목입니다"), ("new_password_confirm", "필수 항목입니다"),
    ]  # fmt: skip
    answer = boss.send("POST", path, {"new_password": NEW_PASSWORD, "new_password_confirm": ""})
    assert answer.json() == {"code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "new_password_confirm"}
    assert browser().log_in("user1", PASSWORD).status_code == 200
    assert boss.send("POST", f"{URL}/999999/password", {"new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD}).json() == NOT_FOUND


# ---------- 켜고 끄기 ----------


def test_S10_회원을_끄면_남은_로그인도_401(team, browser):
    target = browser("user1")
    answer = browser("boss1").send("POST", f"{URL}/{team['user1']}/status", {"active": False})
    assert (answer.status_code, answer.json()["status"]) == (200, "INACTIVE")
    assert target.get("/api/auth/me").status_code == 401
    with transaction() as db:
        assert all(s.revoked_at for s in db.scalars(select(LoginSession).where(LoginSession.user_id == team["user1"])))
    assert browser().log_in("user1").json()["code"] == "LOGIN_FAILED"
    # 다시 켜면 로그인된다.
    answer = browser("boss1").send("POST", f"{URL}/{team['user1']}/status", {"active": True})
    assert answer.json()["status"] == "ACTIVE"
    assert browser().log_in("user1").status_code == 200
    assert [log[1] for log in member_logs(team["user1"])] == ["DEACTIVATE", "ACTIVATE"]


def test_같은_상태면_기록하지_않는다(team, browser):
    answer = browser("boss1").send("POST", f"{URL}/{team['user1']}/status", {"active": True})
    assert answer.status_code == 200
    assert member_logs(team["user1"]) == []


@pytest.mark.parametrize("body", [{"active": "false"}, {"active": 0}, {}, {"active": False, "x": 1}])
def test_상태_입력(team, browser, body):
    answer = browser("boss1").send("POST", f"{URL}/{team['user1']}/status", body)
    assert answer.status_code == 400
    assert user(team["user1"]).status == "ACTIVE"


def test_상태_변경에는_STATUS_위임이_필요하다(team, browser):
    mid = browser("mid01")
    path = f"{URL}/{team['user1']}/status"
    delegate(team["mid01"], "USER", "MEMBERS", "UPDATE", team["boss1"])
    assert mid.send("POST", path, {"active": False}).json() == FORBIDDEN
    assert mid.send("DELETE", f"{URL}/{team['user1']}").json() == FORBIDDEN
    delegate(team["mid01"], "USER", "MEMBERS", "STATUS", team["boss1"])
    assert mid.send("POST", path, {"active": False}).status_code == 200
    assert mid.send("POST", f"{URL}/{team['mid02']}/status", {"active": False}).json() == FORBIDDEN  # 동급


# ---------- 마지막 최고관리자 ----------


def test_S11_마지막_최고관리자는_409(team, browser):
    boss = browser("boss1")
    me = team["boss1"]
    for method, path, body in (
        ("POST", f"{URL}/{me}/status", {"active": False}),
        ("DELETE", f"{URL}/{me}", None),
        ("PUT", f"{URL}/{me}/role", {"role": "MIDDLE"}),
    ):
        answer = boss.send(method, path, body)
        assert (answer.status_code, answer.json()) == (409, LAST_SUPER)
    found = user(me)
    assert (found.role, found.status) == ("SUPER", "ACTIVE")
    assert boss.get("/api/auth/me").status_code == 200
    assert member_logs(me) == []


def test_S11_다른_최고관리자를_화면에서_끄려_하면_403(team, browser, make_user):
    other = make_user("boss2", "SUPER")
    boss = browser("boss1")
    for target in (other, team["boss1"]):
        for method, path, body in (
            ("POST", f"{URL}/{target}/status", {"active": False}),
            ("DELETE", f"{URL}/{target}", None),
            ("PUT", f"{URL}/{target}/role", {"role": "MIDDLE"}),
        ):
            answer = boss.send(method, path, body)
            assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert user(other).status == "ACTIVE"


def test_꺼진_최고관리자를_켜거나_지우는_것도_화면에서_못_한다(team, browser, make_user):
    other = make_user("boss2", "SUPER", status="INACTIVE")
    boss = browser("boss1")
    assert boss.send("POST", f"{URL}/{other}/status", {"active": True}).json() == FORBIDDEN
    # 대상이 꺼져 있으면 켜진 최고관리자는 줄지 않는다. 그래서 409가 아니라 403이다.
    assert boss.send("DELETE", f"{URL}/{other}").json() == FORBIDDEN
    assert user(other).status == "INACTIVE"


# ---------- 삭제 ----------


def test_더03_삭제한_회원의_아이디는_못_쓰고_이메일은_쓴다(team, browser, client):
    target = browser("user1")
    delegate(team["user1"], "USER", "MEMBERS", "UPDATE", team["boss1"])  # 지우면 그 회원의 위임도 끈다
    answer = browser("boss1").send("DELETE", f"{URL}/{team['user1']}")
    assert (answer.status_code, answer.content) == (204, b"")
    found = user(team["user1"])
    assert (found.status, found.display_name, found.email, found.phone, found.password_hash) == (
        "DELETED", "삭제한 회원", None, None, None,
    )  # fmt: skip
    assert (found.login_id, found.role) == ("user1", "USER") and found.deleted_at is not None
    assert target.get("/api/auth/me").status_code == 401
    with transaction() as db:
        assert db.scalars(select(Delegation.is_active)).all() == [False]
    assert member_logs(team["user1"]) == [
        (team["boss1"], "DELETE", "status,display_name,email,phone,password_hash")
    ]
    signup = {**NEW_MEMBER, "login_id": "user1", "email": "user1@example.com"}
    answer = client.post("/api/auth/signup", json=signup)
    assert (answer.status_code, answer.json()["code"]) == (409, "DUPLICATE_LOGIN_ID")
    assert client.post("/api/auth/signup", json={**signup, "login_id": "user1b"}).status_code == 201


def test_지운_회원은_보이고_바꾸면_404(team, browser):
    boss = browser("boss1")
    target = team["user1"]
    boss.send("DELETE", f"{URL}/{target}")
    detail = boss.get(f"{URL}/{target}").json()
    assert (detail["status"], detail["display_name"], detail["can_update"]) == ("DELETED", "삭제한 회원", False)
    assert "user1" in [item["login_id"] for item in boss.get(f"{URL}?status=DELETED").json()["items"]]
    password = {"new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD}
    for method, path, body in (
        ("PATCH", f"{URL}/{target}", PROFILE),
        ("POST", f"{URL}/{target}/password", password),
        ("POST", f"{URL}/{target}/status", {"active": True}),
        ("DELETE", f"{URL}/{target}", None),
        ("PUT", f"{URL}/{target}/role", {"role": "GENERAL"}),
    ):
        answer = boss.send(method, path, body)
        assert (answer.status_code, answer.json()) == (404, DELETED), (method, path)
    assert user(target).status == "DELETED"


def test_삭제에_칸을_보내면_400(team, browser):
    answer = browser("boss1").send("DELETE", f"{URL}/{team['user1']}", {"reason": "x"})
    assert answer.status_code == 400
    assert user(team["user1"]).status == "ACTIVE"


def test_없는_회원은_404(team, browser):
    boss = browser("boss1")
    for method, path, body in (
        ("PATCH", f"{URL}/999999", PROFILE),
        ("POST", f"{URL}/999999/status", {"active": False}),
        ("DELETE", f"{URL}/999999", None),
        ("PUT", f"{URL}/999999/role", {"role": "GENERAL"}),
    ):
        assert boss.send(method, path, body).json() == NOT_FOUND


# ---------- 역할 ----------


def test_역할_바꾸기와_위임_끄기(team, browser):
    target = team["gen01"]
    delegate(target, "USER", "MEMBERS", "UPDATE", team["boss1"])
    answer = browser("boss1").send("PUT", f"{URL}/{target}/role", {"role": "MIDDLE"})
    assert (answer.status_code, answer.json()["role"]) == (200, "MIDDLE")
    assert member_logs(target) == [(team["boss1"], "ROLE_CHANGE", "role")]
    with transaction() as db:
        delegation = db.scalars(select(Delegation)).one()
        assert (delegation.is_active, delegation.revoked_by) == (False, team["boss1"])
        logs = [(log.kind, log.change_type, log.before_value, log.after_value) for log in db.scalars(select(PermissionLog).order_by(PermissionLog.id))]
    assert logs == [("DELEGATION", "REVOKE", "true", "false"), ("ROLE", "CHANGE", "GENERAL", "MIDDLE")]
    # 다음 요청부터 새 역할이다. 중간관리자는 다른 중간관리자를 볼 수 없다.
    assert browser("mid01").get(f"{URL}/{target}").json() == FORBIDDEN


def test_역할은_최고관리자만_아래_세_역할_사이에서(team, browser, set_permission):
    target = f"{URL}/{team['user1']}/role"
    delegate(team["mid01"], "USER", "MEMBERS", "UPDATE", team["boss1"])
    assert browser("mid01").send("PUT", target, {"role": "GENERAL"}).json() == FORBIDDEN
    boss = browser("boss1")
    assert boss.send("PUT", target, {"role": "SUPER"}).json() == FORBIDDEN
    answer = boss.send("PUT", target, {"role": "ADMIN"})
    assert (answer.status_code, answer.json()["field"]) == (400, "role")
    assert user(team["user1"]).role == "USER"
    # 회원 관리 메뉴를 끄면 최고관리자도 못 한다(메뉴 켜짐은 늘 함께 본다).
    with transaction() as db:
        db.scalars(select(Menu).where(Menu.code == "MEMBERS")).one().is_active = False
    assert boss.send("PUT", target, {"role": "GENERAL"}).json() == FORBIDDEN


def test_같은_역할이면_그대로(team, browser):
    delegate(team["gen01"], "USER", "MEMBERS", "UPDATE", team["boss1"])
    assert browser("boss1").send("PUT", f"{URL}/{team['gen01']}/role", {"role": "GENERAL"}).status_code == 200
    assert member_logs(team["gen01"]) == []
    with transaction() as db:
        assert db.scalars(select(Delegation.is_active)).all() == [True]


def test_설명서의_오류(app):
    paths = app.openapi()["paths"]
    assert set(paths[URL]["get"]["responses"]) == {"200", "400", "401", "403", "500"}
    assert set(paths[f"{URL}/{{member_id}}/status"]["post"]["responses"]) == {"200", "400", "401", "403", "404", "409", "500"}
    assert set(paths[URL]["post"]["responses"]) == {"201", "400", "401", "403", "409", "500"}
    for methods in paths.values():
        for operation in methods.values():
            assert "422" not in operation["responses"]


# ---------- 목록의 상태 처음 값(Q-157) ----------


def test_Q157_상태를_고르지_않으면_삭제한_회원도_보인다(team, browser):
    boss = browser("boss1")
    boss.send("DELETE", f"{URL}/{team['user1']}")
    answer = boss.get(URL).json()
    assert answer["total"] == len(team)
    gone = next(item for item in answer["items"] if item["id"] == team["user1"])
    assert (gone["login_id"], gone["display_name"], gone["status"]) == ("user1", "삭제한 회원", "DELETED")
    assert "user1" not in [item["login_id"] for item in boss.get(f"{URL}?status=ACTIVE").json()["items"]]


# ---------- 회원 작업 기록(Q-161) ----------


def logs_url(user_id: int) -> str:
    return f"{URL}/{user_id}/logs"


def test_Q161_회원_작업_기록(team, browser):
    boss = browser("boss1")
    target = team["user1"]
    with transaction() as db:  # 서버 명령으로 만든 기록은 작업자가 없다
        db.add(MemberLog(target_user_id=target, action="CREATE"))
    boss.send("PATCH", f"{URL}/{target}", PROFILE)
    boss.send("POST", f"{URL}/{target}/password", {"new_password": NEW_PASSWORD, "new_password_confirm": NEW_PASSWORD})
    boss.send("POST", f"{URL}/{target}/status", {"active": False})
    answer = boss.get(logs_url(target))
    assert answer.status_code == 200
    page = answer.json()
    assert (page["total"], page["page"], page["size"]) == (4, 1, 20)
    items = page["items"]
    assert set(items[0]) == {"id", "action", "changed_fields", "actor_login_id", "actor_name", "created_at"}
    assert [item["action"] for item in items] == ["DEACTIVATE", "PASSWORD_ISSUE", "UPDATE", "CREATE"]  # 최근 것부터
    assert items[2]["changed_fields"] == ["display_name", "email"]  # 전화번호는 처음부터 비어 있었다
    assert (items[0]["actor_login_id"], items[0]["actor_name"]) == ("boss1", "김하나")
    assert (items[3]["actor_login_id"], items[3]["actor_name"], items[3]["changed_fields"]) == (None, None, [])
    assert len(items[0]["created_at"]) == 19 and items[0]["created_at"][10] == " "
    # 다른 회원의 기록은 섞이지 않는다.
    assert boss.get(logs_url(team["user2"])).json()["items"] == []


def test_Q161_지운_회원의_기록도_보인다(team, browser):
    boss = browser("boss1")
    target = team["user1"]
    boss.send("POST", f"{URL}/{target}/status", {"active": False})
    boss.send("DELETE", f"{URL}/{target}")
    items = boss.get(logs_url(target)).json()["items"]
    assert [item["action"] for item in items] == ["DELETE", "DEACTIVATE"]
    assert items[0]["changed_fields"] == ["status", "display_name", "email", "phone", "password_hash"]


def test_Q161_볼_수_없는_역할은_403_없으면_404(team, browser, set_permission):
    mid, gen = browser("mid01"), browser("gen01")
    assert mid.get(logs_url(team["user1"])).status_code == 200
    assert mid.get(logs_url(team["gen01"])).status_code == 200
    for who, target in ((mid, "mid02"), (mid, "mid01"), (mid, "boss1"), (gen, "gen01"), (gen, "mid01")):
        answer = who.get(logs_url(team[target]))
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN), target
    boss = browser("boss1")
    assert boss.get(logs_url(team["boss1"])).status_code == 200  # 최고관리자는 모두
    assert boss.get(logs_url(999999)).json() == NOT_FOUND
    answer = boss.get(f"{logs_url(team['user1'])}?page=0")
    assert (answer.status_code, answer.json()["field"]) == (400, "page")
    assert browser().get(logs_url(team["user1"])).status_code == 401
    assert browser("user2").get(logs_url(team["user1"])).json() == FORBIDDEN
    set_permission("MIDDLE", "MEMBERS", "READ", False)
    assert mid.get(logs_url(team["user1"])).json() == FORBIDDEN


def test_Q161_기록은_20줄씩(team, browser):
    with transaction() as db:
        for _ in range(25):
            db.add(MemberLog(target_user_id=team["user1"], actor_user_id=team["boss1"], action="UPDATE", changed_fields="phone"))
    boss = browser("boss1")
    first, second = (boss.get(f"{logs_url(team['user1'])}?page={n}").json() for n in (1, 2))
    assert (first["total"], len(first["items"]), len(second["items"]), second["page"]) == (25, 20, 5, 2)
    assert first["items"][0]["id"] > first["items"][-1]["id"] > second["items"][0]["id"]


def test_Q161_기록_주소의_설명서(app):
    responses = app.openapi()["paths"][f"{URL}/{{member_id}}/logs"]["get"]["responses"]
    assert set(responses) == {"200", "400", "401", "403", "404", "500"}
