"""오류 모양, 500과 CORS, 서버 확인 주소"""

import logging
import re
from decimal import Decimal
from typing import Annotated

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BeforeValidator, Field, ValidationError
from sqlalchemy import URL, event, text
from sqlalchemy.orm import Session

from app.core import db as app_db
from app.core import error_codes
from app.core.config import ROOT_DIR, Settings
from app.core.db import DbSession
from app.core.error_codes import ERRORS
from app.core.errors import AppError, input_error
from app.core.openapi import error_responses
from app.schemas.common import DecimalText, ErrorLine, ErrorResponse, InModel, KstDateTime, PageNumber

SECRET = "my-secret-value-12345"


def _nickname(value: object) -> object:
    raise input_error("별명을 다시 정해 주세요")


class ItemIn(InModel):
    code: str


class NestedIn(InModel):
    items: list[ItemIn]
    nickname: Annotated[str, BeforeValidator(_nickname)] = ""


class ProbeIn(InModel):
    name: Annotated[str, Field(min_length=2, max_length=5)]
    at: KstDateTime


class ProbeOut(InModel):
    at: KstDateTime
    rate: DecimalText


@pytest.fixture
def client(app: FastAPI):
    """시험에서만 쓰는 주소를 더한다."""

    @app.get("/api/probe", responses=error_responses("INVALID_FILTER"))
    def get_probe(page: PageNumber = 1):
        return {"page": page}

    @app.get("/api/probe/{number}")
    def get_number(number: int):
        return number

    @app.post("/api/probe", response_model=ProbeOut)
    def post_probe(body: ProbeIn):
        return ProbeOut(at=body.at, rate=Decimal("51.81500000"))

    @app.post("/api/probe/{number}")
    def post_number(number: int, body: ProbeIn, page: PageNumber = 1):
        return number

    @app.put("/api/probe", responses=error_responses("VERSION_CONFLICT"))
    def put_probe():
        raise AppError("VERSION_CONFLICT", current={"status": "DONE"})

    @app.post("/api/nested")
    def post_nested(body: NestedIn):
        return None

    @app.get("/api/boom")
    def boom():
        raise RuntimeError(SECRET)

    @app.post("/api/boom")
    def post_boom():
        raise RuntimeError(SECRET)

    @app.get("/api/bad-sql")
    def bad_sql(db: DbSession):
        db.execute(text("SELECT * FROM no_such_table WHERE a = :a"), {"a": SECRET})

    @app.get("/api/commit-fails")
    def commit_fails(db: DbSession):
        def fail(_session: Session):
            raise RuntimeError(SECRET)

        event.listen(db, "before_commit", fail)
        return {"saved": True}

    return TestClient(app)


def test_서버_확인(client):
    response = client.get("/api/health")
    assert (response.status_code, response.json()) == (200, {"status": "ok"})


def test_DB에_연결하지_못하면_500(client, engine, origin):
    # 닫힌 포트로 연결한다.
    app_db.set_engine(app_db.make_engine(URL.create("mysql+pymysql", "u", SECRET, "127.0.0.1", 1, "x")))
    try:
        response = client.get("/api/health", headers={"Origin": origin})
    finally:
        app_db.set_engine(engine)
    assert response.status_code == 500
    assert response.headers["access-control-allow-origin"] == origin
    body = response.json()
    assert set(body) == {"code", "message", "trace_id"}
    assert (body["code"], body["message"]) == ("INTERNAL_ERROR", "데이터를 불러오지 못했습니다")


@pytest.mark.parametrize("path", ["/", "/api", "/api/no-such", "/api/health/"])
def test_없는_주소(client, path):
    response = client.get(path, follow_redirects=False)
    assert response.status_code == 404
    assert response.json() == {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다"}


@pytest.mark.parametrize(
    ("body", "code", "field"),
    [
        ({"name": SECRET, "at": "2026-11-28 00:00:00"}, "VALIDATION_ERROR", "name"),
        ({"name": "가", "at": "2026-11-28 00:00:00"}, "VALIDATION_ERROR", "name"),
        ({"at": "2026-11-28 00:00:00"}, "VALIDATION_ERROR", "name"),
        ({"name": ["a"], "at": "2026-11-28 00:00:00"}, "VALIDATION_ERROR", "name"),
        ({"name": "가나", "at": "2026-11-28 00:00:00", "role": SECRET}, "VALIDATION_ERROR", "role"),
        ({"name": "가나", "at": "2026-11-28T00:00:00"}, "INVALID_DATETIME", "at"),
        ({"name": "가나", "at": "2026-11-28"}, "INVALID_DATETIME", "at"),
        ({"name": "가나", "at": "2026-02-30 00:00:00"}, "INVALID_DATETIME", "at"),
        ({"name": "가나", "at": 1764255600}, "INVALID_DATETIME", "at"),
    ],
)
def test_잘못된_입력(client, body, code, field):
    response = client.post("/api/probe", json=body)
    assert response.status_code == 400
    result = response.json()
    assert set(result) == {"code", "message", "field"}
    assert (result["code"], result["field"]) == (code, field)
    assert SECRET not in response.text
    if code == "INVALID_DATETIME":
        assert result["message"] == "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요."


# 방법이 틀린 요청(Q-111)
@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", "/api/health"),
        ("PUT", "/api/health"),
        ("PATCH", "/api/health"),
        ("DELETE", "/api/health"),
        ("OPTIONS", "/api/health"),
        ("HEAD", "/api/health"),
        ("FOO", "/api/health"),
        ("DELETE", "/api/probe"),
        ("PUT", "/api/probe/1"),
        ("POST", "/docs"),
        ("POST", "/openapi.json"),
    ],
)
def test_방법이_틀리면_404(client, origin, method, path):
    response = client.request(method, path, headers={"Origin": origin})
    assert response.status_code == 404
    assert "allow" not in response.headers
    assert response.headers["access-control-allow-origin"] == origin
    if method != "HEAD":
        assert response.json() == {"code": "NOT_FOUND", "message": "대상을 찾을 수 없습니다"}


AT = "2026-11-28 00:00:00"


# 여러 칸이 틀림(Q-112), 기본 문구(Q-113), 정하지 않은 칸(Q-114)
@pytest.mark.parametrize(
    ("body", "expected"),
    [
        (
            {"name": SECRET, "at": SECRET},
            [("name", "5자까지 쓸 수 있습니다"), ("at", "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.")],
        ),
        # 첫 칸이 INVALID_DATETIME이어도 코드는 VALIDATION_ERROR다.
        (
            {"name": "가나", "at": SECRET, "role": SECRET},
            [("at", "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요."), ("role", "보낼 수 없는 항목입니다")],
        ),
        ({}, [("name", "필수 항목입니다"), ("at", "필수 항목입니다")]),
        (
            {"name": "가", "role": SECRET, "x": 1},
            [
                ("name", "2자 이상 입력하세요"),
                ("at", "필수 항목입니다"),
                ("role", "보낼 수 없는 항목입니다"),
                ("x", "보낼 수 없는 항목입니다"),
            ],
        ),
        # 이름을 보일 수 없는 칸은 이유만 준다.
        ({"name": 1, "at": AT, "<b>": 1}, [("name", "입력한 값을 확인해 주세요"), (None, "보낼 수 없는 항목입니다")]),
    ],
)
def test_여러_칸이_틀리면_모두_알린다(client, body, expected):
    response = client.post("/api/probe", json=body)
    assert response.status_code == 400
    lines = [{"field": f, "message": m} if f else {"message": m} for f, m in expected]
    assert response.json() == {
        "code": "VALIDATION_ERROR",
        "message": expected[0][1],
        "field": expected[0][0],
        "errors": lines,
    }
    assert SECRET not in response.text
    assert "<b>" not in response.text


def test_첫_칸의_이름을_보일_수_없으면_field가_없다(client):
    response = client.post("/api/probe", json={"name": "가나", "at": AT, "<b>": 1, "role": 1})
    assert response.json() == {
        "code": "VALIDATION_ERROR",
        "message": "보낼 수 없는 항목입니다",
        "errors": [{"message": "보낼 수 없는 항목입니다"}, {"field": "role", "message": "보낼 수 없는 항목입니다"}],
    }


def test_주소와_글이_함께_틀려도_모두_알린다(client):
    result = client.post("/api/probe/abc?page=0", json={"name": "가"}).json()
    assert result["code"] == "VALIDATION_ERROR"
    assert [line["field"] for line in result["errors"]] == ["number", "page", "name", "at"]
    assert result["errors"][1]["message"] == "조회 조건을 확인해 주세요: 쪽 번호"


def test_안쪽_칸도_모두_알리고_정한_문구가_먼저다(client):
    response = client.post("/api/nested", json={"items": [{"code": "a"}, {}, {"code": "b", "z": 1}], "nickname": "가"})
    assert response.json() == {
        "code": "VALIDATION_ERROR",
        "message": "필수 항목입니다",
        "field": "items.1.code",
        "errors": [
            {"field": "items.1.code", "message": "필수 항목입니다"},
            {"field": "items.2.z", "message": "보낼 수 없는 항목입니다"},
            {"field": "nickname", "message": "별명을 다시 정해 주세요"},
        ],
    }


def test_오류의_칸이_설명서에_있다(client):
    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    top, line = schemas["ErrorResponse"], schemas["ErrorLine"]
    assert "#/components/schemas/ErrorLine" in str(top["properties"]["errors"])
    responses = [
        client.post("/api/health"),
        client.get("/api/no-such"),
        client.post("/api/probe", json={"name": "가", "at": AT}),
        client.post("/api/probe", json={"<b>": 1}),
        client.post("/api/probe/abc?page=0", json={}),
        client.get("/api/probe?page=0"),
        client.put("/api/probe"),
        client.get("/api/boom"),
    ]
    for response in responses:
        body = response.json()
        assert set(top["required"]) <= set(body) <= set(top["properties"])
        ErrorResponse.model_validate(body, strict=True)
        for item in body.get("errors", []):
            assert set(line["required"]) <= set(item) <= set(line["properties"])
            ErrorLine.model_validate(item, strict=True)


def test_받은_상태가_설명서에_있다(client):
    paths = client.get("/openapi.json").json()["paths"]
    tried = [
        ("get", "/api/health", client.get("/api/health")),
        ("post", "/api/probe", client.post("/api/probe", json={})),
        ("post", "/api/probe", client.post("/api/probe", json={"name": "가", "at": AT})),
        ("post", "/api/probe/{number}", client.post("/api/probe/abc?page=0", json={})),
        ("get", "/api/probe", client.get("/api/probe?page=0")),
        ("put", "/api/probe", client.put("/api/probe")),
    ]
    for method, path, response in tried:
        assert str(response.status_code) in paths[path][method]["responses"]
    # 없는 방법은 설명서에도 없다.
    assert set(paths["/api/health"]) == {"get"}


@pytest.mark.parametrize("content", [b"{", b"", b"[]", b"\xff\xfe"])
def test_읽을_수_없는_글(client, content):
    response = client.post("/api/probe", content=content, headers={"Content-Type": "application/json"})
    assert response.status_code == 400
    assert response.json()["code"] == "VALIDATION_ERROR"
    assert "field" not in response.json()


def test_주소의_값이_틀리면_400(client):
    response = client.get("/api/probe/abc")
    assert response.status_code == 400
    assert response.json()["field"] == "number"


@pytest.mark.parametrize("page", ["0", "-1", "abc", "1.5", "", "9999999999999999999"])
def test_쪽_번호가_틀리면_400(client, page):
    response = client.get("/api/probe", params={"page": page})
    assert response.status_code == 400
    assert response.json() == {
        "code": "INVALID_FILTER",
        "message": "조회 조건을 확인해 주세요: 쪽 번호",
        "field": "page",
    }


def test_쪽_번호(client):
    assert client.get("/api/probe").json() == {"page": 1}
    assert client.get("/api/probe?page=3").json() == {"page": 3}


def test_시각과_소수의_모양(client):
    response = client.post("/api/probe", json={"name": "가나", "at": "2026-11-28 09:05:00"})
    assert response.json() == {"at": "2026-11-28 09:05:00", "rate": "51.815"}


def test_지금_상태를_함께_준다(client):
    response = client.put("/api/probe")
    assert response.status_code == 409
    assert response.json() == {
        "code": "VERSION_CONFLICT",
        "message": "다른 사람이 먼저 바꿨습니다",
        "current": {"status": "DONE"},
    }


@pytest.mark.parametrize("path", ["/api/boom", "/api/bad-sql", "/api/commit-fails"])
def test_500에도_CORS가_있고_안의_내용은_없다(client, origin, caplog, path):
    with caplog.at_level(logging.INFO, logger="app"):
        response = client.get(path, headers={"Origin": origin})
    assert response.status_code == 500
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"
    body = response.json()
    assert set(body) == {"code", "message", "trace_id"}
    assert (body["code"], body["message"]) == ("INTERNAL_ERROR", "데이터를 불러오지 못했습니다")
    # 기록은 추적 번호로 찾을 수 있고, 값과 SQL은 없다.
    assert body["trace_id"] in caplog.text
    for hidden in (SECRET, "no_such_table", "SELECT"):
        assert hidden not in response.text
        assert hidden not in caplog.text


def test_저장_중_오류의_문구(client):
    body = client.post("/api/boom").json()
    assert (body["code"], body["message"]) == (
        "INTERNAL_ERROR",
        "저장하지 못했습니다. 잠시 후 다시 시도하세요",
    )


def test_검색어는_기록에_남지_않는다(client, caplog):
    with caplog.at_level(logging.INFO, logger="app"):
        client.get("/api/probe", params={"q": SECRET})
    assert "/api/probe" in caplog.text
    assert SECRET not in caplog.text


def test_CORS는_정한_출처와_헤더만(client, origin):
    asked = {"Access-Control-Request-Method": "PATCH", "Access-Control-Request-Headers": "content-type,x-csrf-token"}
    ok = client.options("/api/health", headers={"Origin": origin, **asked})
    assert ok.status_code == 200
    assert ok.headers["access-control-allow-origin"] == origin
    assert ok.headers["access-control-allow-credentials"] == "true"
    for bad in ("http://127.0.0.1:5173", "http://evil.example"):
        response = client.get("/api/health", headers={"Origin": bad})
        assert "access-control-allow-origin" not in response.headers
    not_listed = client.options(
        "/api/health",
        headers={"Origin": origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-other"},
    )
    assert not_listed.status_code == 400


def test_설명서에_422가_없다(client):
    schema = client.get("/openapi.json").json()
    assert "422" not in str(schema)
    assert "HTTPValidationError" not in schema["components"]["schemas"]
    paths = schema["paths"]
    assert set(paths["/api/health"]["get"]["responses"]) == {"200", "500"}
    ref = {"$ref": "#/components/schemas/ErrorResponse"}
    for path, method in (("/api/probe", "post"), ("/api/probe", "get"), ("/api/probe/{number}", "get")):
        assert paths[path][method]["responses"]["400"]["content"]["application/json"]["schema"] == ref
    assert set(paths["/api/probe"]["put"]["responses"]) == {"200", "409"}
    assert client.get("/docs").status_code == 200


def test_설정이_빠져도_비밀번호가_오류에_없다(monkeypatch):
    for name in ("DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "TEST_DB_NAME"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("DB_PASSWORD", SECRET)
    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None)
    assert SECRET not in str(error.value)


# 같은 코드를 받고 화면이 상황에 따라 고르는 문구(서버는 그 코드의 기본 문구를 준다).
# 401 UNAUTHENTICATED: 쓰던 창의 저장·보내기는 화면이 “로그인이 끝나 보내지 못했습니다”(설계.md 5.2절, Q-191)
# 400 INVALID_DATETIME 등: 날짜만 받는 칸(별도 데이터 날짜 칸, 대기 목록 예정일)의 틀린 값(설계.md 4.1절, Q-209)
# 1.25(Q-215~228)에 더한 화면 문구. 코드가 있는 6절 줄의 문구는 첫 시험이 이 목록으로 건너뛰고,
# 코드가 없는 줄(–)의 문구는 아래 test_화면_문구는_요구사항_6절에_그대로_있다가 6절에 글자 그대로 있는지 본다.
SCREEN_MESSAGES = {
    "로그인이 끝나 보내지 못했습니다",
    "날짜를 다시 골라 주세요",
    # Q-215 결과 반영의 “지금 상태 확인” 뒤
    "올라갔습니다",
    "올라가지 않았습니다. 다시 올려 주세요",
    "반영되지 않았습니다. 다시 반영해 주세요",
    # Q-216 답을 못 받은 뒤 다시 보냄(409 DUPLICATE_LOGIN_ID, 400 CURRENT_PASSWORD_MISMATCH)
    "이미 쓰는 아이디입니다. 방금 가입이 됐을 수 있으니 로그인해 보세요.",
    "현재 비밀번호가 맞지 않습니다. 방금 바뀌었을 수 있으니 새 비밀번호를 현재 비밀번호 칸에 써 보세요.",
    # Q-217 잠김의 남은 시간이 0이 됨
    "이제 다시 로그인할 수 있습니다",
    # Q-219 비밀번호 칸의 한 줄
    "확인값이 달랐습니다. 비밀번호를 다시 입력해 주세요",
    "비밀번호는 12~128자로 입력하세요. 비밀번호를 다시 입력해 주세요",
    "현재 비밀번호가 맞지 않습니다. 비밀번호를 다시 입력해 주세요",
    "비밀번호를 다시 입력해 주세요",
    # Q-220 쓰던 메뉴의 권한이 사라진 뒤 누른 단추(403 FORBIDDEN)
    "이 메뉴를 볼 권한이 없어졌습니다",
    # Q-221 권한 없음 안내 화면, 최고관리자 상세
    "권한은 최고관리자에게 문의하세요. 확인을 누르면 로그아웃합니다.",
    "최고관리자는 서버 명령으로만 바꿀 수 있습니다.",
    # Q-222 기간 비교의 차이 칸
    "비교할 수 없습니다(고른 기간에 잰 값이 없음)",
    "비교할 수 없습니다(비교 기간에 잰 값이 없음)",
    "비교할 수 없습니다(두 기간 모두 잰 값이 없음)",
    # Q-225 점검 처리 충돌 뒤 사유
    "(저장되지 않음)",
    # Q-226 조회 조건 10개(409 PRESET_LIMIT도)
    "10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.",
    # Q-228 통과한 파일도 버림
    "앞에서 통과한 최신 상태 파일도 버렸습니다. 바른 파일을 다시 올려 주세요",
    "앞에서 통과한 시간대 파일도 버렸습니다. 바른 파일을 다시 올려 주세요",
    # Q-252 CSV를 만드는 중 서버 오류(500 INTERNAL_ERROR)
    "파일을 만들지 못했습니다. 잠시 후 다시 시도하세요",
}


def test_화면_문구는_요구사항_6절에_그대로_있다():
    """SCREEN_MESSAGES가 6절에 없는 글자를 품어 첫 시험을 헛되이 건너뛰지 않게 한다"""
    document = ROOT_DIR / "요구사항.md"
    if not document.exists():
        pytest.skip("요구사항.md가 없음")
    section = document.read_text(encoding="utf-8").split("## 6. 오류 처리 표", 1)[1]
    missing = {message for message in SCREEN_MESSAGES if message not in section}
    assert not missing, missing


def test_오류_코드와_문구가_요구사항_6절과_같다():
    document = ROOT_DIR / "요구사항.md"
    if not document.exists():
        pytest.skip("요구사항.md가 없음")
    section = document.read_text(encoding="utf-8").split("## 6. 오류 처리 표", 1)[1]
    messages = {spec.message for spec in ERRORS.values()}
    messages |= {v for k, v in vars(error_codes).items() if k.startswith("MSG_")}
    seen = set()
    for line in section.splitlines():
        cells = [c.strip() for c in line.strip("|").split("|")]
        if not line.startswith("| ") or len(cells) < 6 or cells[0] == "상황":
            continue
        codes = re.findall(r"`([A-Z_]+)`", cells[2])
        if "NETWORK" in codes or "RESULT_UNKNOWN" in codes or not codes:
            continue
        code = codes[0]
        assert code in ERRORS, code
        seen.add(code)
        status = ERRORS[code].status
        assert cells[1] == ("–" if status is None else str(status)), code
        # 기본 문구 다섯 가지(Q-113)는 한 칸에 /로 나뉘어 있다. n은 채울 자리다.
        if cells[0].startswith("“항목별 이유”"):
            # 끝의 괄호는 덧붙인 설명이다(“(이메일·휴대전화는 Q-190 문구)”)
            defaults = {re.sub(r" \(.*\)$", "", m).replace("n자", "{n}자") for m in cells[3].split(" / ")}
            assert len(defaults) == 5
            assert defaults <= messages, defaults - messages
            assert {"이메일 형식이 올바르지 않습니다", "숫자 10~11자리로 입력하세요"} <= messages  # Q-190
            continue
        # 채울 자리가 있는 문구와 “항목별 이유”, “칸마다 이유”는 빼고 글자 그대로 견준다.
        # “(문의 번호)”·“(문의 번호 표시)”는 화면이 trace_id로 보이는 줄이다(Q-202, 옛 “추적 ID”).
        message = re.sub(r" \((문의 번호|문의 번호 표시|현재 상태|파일·행·열)\)$", "", cells[3])
        if message in SCREEN_MESSAGES:
            continue
        if "(" not in message and " / " not in message and message not in ("항목별 이유", "칸마다 이유"):
            assert message in messages, message
    assert seen == set(ERRORS)


def test_한_칸에_나뉜_새_문구도_요구사항_6절과_같다():
    """6절에서 ` / `로 나뉘거나 채울 자리가 있어 위 시험이 건너뛰는 서버 문구(Q-204·208·210·217·227·229)"""
    document = ROOT_DIR / "요구사항.md"
    if not document.exists():
        pytest.skip("요구사항.md가 없음")
    section = document.read_text(encoding="utf-8").split("## 6. 오류 처리 표", 1)[1]
    rows: dict[str, list[str]] = {}
    for line in section.splitlines():
        cells = [c.strip() for c in line.strip("|").split("|")]
        if line.startswith("| ") and len(cells) >= 6:
            rows.setdefault(cells[2].split(" ")[0].strip("`"), []).append(cells[3])

    def parts(message: str) -> set[str]:
        # 앞의 “빈칸: ”, “순서 칸: ” 같은 말머리를 뗀다
        return {part.split(": ", 1)[1] if ": " in part[:16] else part for part in message.split(" / ")}

    kind = ERRORS["KIND_MISMATCH"].message
    assert set(rows["KIND_MISMATCH"][0].split(" / ")) == {kind.format(kind=k) for k in ("시간대", "최신 상태")}
    period = {m.replace("{row}행", "(행)") for m in (error_codes.MSG_PERIOD_EMPTY, error_codes.MSG_PERIOD_DIFFERENT)}
    assert parts(rows["PERIOD_INVALID"][0]) == {*period, ERRORS["PERIOD_INVALID"].message.replace("{row}행", "(행)")}
    menu = next(m for m in rows["VALIDATION_ERROR"] if "이름을 쓰세요" in m)
    assert parts(menu) == {error_codes.MSG_MENU_NAME, error_codes.MSG_MENU_ORDER_NUMBER, error_codes.MSG_MENU_ORDER_RANGE}
    # FILE_CONFLICT: “두 파일의 내용이 다릅니다: (수거함, 열) (최신 상태 (값) / 시간대 (값))”
    conflict = ERRORS["FILE_CONFLICT"].message.format(detail="(수거함, 열) (최신 상태 (값) / 시간대 (값))")
    assert rows["FILE_CONFLICT"] == [conflict]

    # 1.25(Q-227·229): 채울 자리가 있어 첫 시험이 건너뛰는 결과 파일 줄 문구
    def blanks(message: str) -> str:
        return message.replace("{row}행", "(행)").replace("{column}", "(열)").replace("{first}", "(앞 행)")

    assert parts(rows["HOUR_INVALID"][0]) == {
        blanks(ERRORS["HOUR_INVALID"].message), blanks(error_codes.MSG_HOUR_NOT_ON_HOUR),
    }  # fmt: skip
    for message in (error_codes.MSG_DUPLICATE_KEY, error_codes.MSG_TOGETHER, error_codes.MSG_VALUES_MISMATCH):
        assert blanks(message) in rows["ROW_INVALID"], message
    # Q-217: 서버 문구는 앞 조각, 0이 된 뒤의 글은 화면이 고른다
    locked, after = rows["LOGIN_LOCKED"][0].split(" / ")
    assert locked == ERRORS["LOGIN_LOCKED"].message.replace("{remaining}", "(남은 시간)")
    assert after.split(": ", 1)[1] in SCREEN_MESSAGES
