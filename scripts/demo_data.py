"""데모 자료 넣기. scripts/demo_setup.sh가 backend/ 안에서 부른다: .venv/bin/python ../scripts/demo_data.py <명령>

- check-db        데모 계정 말고 다른 회원이 있으면 멈춘다(읽기만 함)
- check-password  비밀번호의 길이, 이미 있는 데모 계정의 비밀번호와 같은지(읽기만 함)
- fill            결과 Excel 4묶음, 점검 요청 3건, 대기 목록 2건. 이미 있는 것은 건너뛴다

비밀번호는 환경 변수 DEMO_PASSWORD로만 받고 화면과 기록에 쓰지 않는다.
fill은 DB에 바로 쓰지 않고 실제 API로 넣는다. 비어 있는 포트에 이 프로그램 안에서 서버를 켜므로, 이 프로그램이 어떻게 끝나도
서버가 남지 않고 이미 켜 둔 서버(8000)와도 겹치지 않는다.
"""

import os
import signal
import socket
import sys
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import timedelta
from pathlib import Path
from typing import Any

signal.signal(signal.SIGINT, signal.SIG_DFL)  # 불러오는 동안 멈추면 조용히 끝난다. main()이 되돌린다

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import httpx
import uvicorn
from pydantic_core import PydanticCustomError
from sqlalchemy import inspect, text
from sqlalchemy.exc import OperationalError

from app.cli.accounts import TEST_ACCOUNTS
from app.core import clock
from app.core.config import get_settings
from app.core.db import get_engine
from app.core.security import verify_password
from app.schemas.member import check_password
from app.services.result_excel import KINDS, ResultSheet, check_file, out_row

FIRST_ADMIN = "demo_admin"
ADMIN, USER = "test_super", "test_user"
DEMO_ACCOUNTS = (FIRST_ADMIN, *(login_id for login_id, _, _ in TEST_ACCOUNTS))
ROLE_NAMES = {"SUPER": "최고관리자", "MIDDLE": "중간관리자", "GENERAL": "일반 관리자", "USER": "사용자"}

# 같은 기간끼리 묶는다. 뒤의 폴더가 앞의 결과를 바꾼다.
RESULT_FOLDERS = (("2026-11-28",), ("2026-11-29",), ("2026-11-30", "2026-11-30갱신"))

# 사유와 담당자로 이미 넣은 것인지 안다. 첫 요청은 관리자가 검토를 시작한다.
REASONS = (
    "수거함이 거의 차서 뚜껑이 잘 닫히지 않습니다. 확인 부탁드립니다.",
    "수거함 옆에 재활용품이 쌓이기 시작했습니다. 빨리 비워 주세요.",
    "며칠째 가득 차 있는 것 같습니다. 언제 수거하는지 알고 싶습니다.",
)
ASSIGNEES = ("수거 1조", "수거 2조")  # 예정일은 차례로 내일, 모레

BAD_LENGTH = 2  # demo_setup.sh가 비밀번호를 다시 묻는 종료 코드
SERVER_WAIT = 30  # 초


class Stop(Exception):
    """화면에 그대로 보이고 멈추는 글"""


def read_password() -> str:
    return os.environ.pop("DEMO_PASSWORD", "")


# ---------- DB 보기(읽기만 함) ----------


def read_users(columns: str) -> list[Any] | None:
    """회원 줄. 회원 표가 없으면(새 DB) None"""
    try:
        with get_engine().connect() as connection:
            if not inspect(connection).has_table("users"):
                return None
            return list(connection.execute(text(f"SELECT {columns} FROM users ORDER BY id")))
    except OperationalError as error:
        if error.orig is not None and error.orig.args[:1] == (1045,):
            raise Stop(
                "DB에 로그인하지 못했습니다. .env의 DB 비밀번호가 DB를 처음 켤 때 정한 것과 다릅니다.\n"
                "그때 쓰던 .env를 저장소 맨 위에 두고 다시 실행하세요. DB는 바꾸지 않았습니다."
            ) from None
        raise Stop("DB에 연결하지 못했습니다. .env의 DB_HOST와 DB_PORT를 확인하고 다시 실행하세요.") from None


def check_db() -> None:
    users = read_users("login_id")
    others = sum(user.login_id not in DEMO_ACCOUNTS for user in users or ())
    if others:
        raise Stop(
            f"이미 쓰고 있는 DB입니다(데모 계정이 아닌 회원 {others}명). 자료가 섞이지 않게 멈췄습니다.\n"
            "DB의 계정과 자료는 하나도 바꾸지 않았습니다. 데모는 새로 받은 저장소의 빈 DB에서 준비하세요."
        )
    print("새 DB입니다." if not users else "이 명령으로 준비하던 DB입니다. 이어서 합니다.")


def check_demo_password() -> int:
    password = read_password()
    try:
        check_password(password)
    except PydanticCustomError as error:
        print(error.message(), file=sys.stderr)
        return BAD_LENGTH
    for user in read_users("login_id, status, password_hash") or ():
        if user.login_id not in DEMO_ACCOUNTS:
            continue
        if user.status != "ACTIVE":
            raise Stop(f"{user.login_id} 계정이 꺼졌거나 지워져서 이어서 할 수 없습니다. 아무것도 바꾸지 않았습니다.")
        if not verify_password(password, user.password_hash):
            raise Stop(
                f"{user.login_id} 계정이 이미 있고, 비밀번호가 지금 준 것과 다릅니다. 아무것도 바꾸지 않았습니다.\n"
                "처음 정한 비밀번호로 다시 실행하세요."
            )
    return 0


# ---------- 실제 API ----------


@contextmanager
def running_server() -> Iterator[str]:
    """비어 있는 포트에 서버를 켜고 주소를 준다. 끝나면 이 서버만 끈다."""
    os.environ["COOKIE_SECURE"] = "false"  # 이 서버는 http다. .env가 true여도 여기서는 쿠키를 받는다
    get_settings.cache_clear()
    from main import app

    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))  # 빈 번호는 운영체제가 고른다
        port = listener.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, log_config=None, access_log=False))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + SERVER_WAIT
            while not server.started:
                if not thread.is_alive() or time.monotonic() > deadline:
                    raise Stop("서버를 켜지 못했습니다. backend/logs/app.log를 확인하세요.")
                time.sleep(0.05)
            yield f"http://127.0.0.1:{port}"
        finally:
            server.should_exit = True
            thread.join(10)


class Api:
    """로그인한 한 사람. 출처(Origin)와 CSRF 토큰을 화면처럼 보낸다."""

    def __init__(self, address: str, login_id: str, password: str) -> None:
        self.client = httpx.Client(
            base_url=address, headers={"Origin": get_settings().frontend_origin}, timeout=120, trust_env=False
        )
        self.call("POST", "/api/auth/login", f"{login_id} 로그인", json={"login_id": login_id, "password": password})
        token = self.call("GET", "/api/auth/csrf", f"{login_id} 로그인")["csrf_token"]
        self.client.headers["X-CSRF-Token"] = token

    def call(self, method: str, path: str, what: str, **options: Any) -> Any:
        try:
            response = self.client.request(method, path, **options)
        except httpx.HTTPError as error:
            raise Stop(f"{what}: 서버가 답하지 않았습니다({type(error).__name__}).") from None
        if response.is_success:
            return response.json() if response.content else None
        try:
            body = response.json()
            reason = f"{body['code']}: {body['message']}"
        except (ValueError, KeyError, TypeError):
            reason = f"HTTP {response.status_code}"
        raise Stop(f"{what}: {reason}")

    def all_items(self, path: str, what: str, **params: Any) -> list[dict[str, Any]]:
        """쪽을 모두 이어 붙인다."""
        items: list[dict[str, Any]] = []
        page = 1
        while True:
            found = self.call("GET", path, what, params={**params, "page": page})
            items += found["items"]
            if not found["items"] or len(items) >= found["total"]:
                return items
            page += 1


# ---------- 결과 Excel ----------


def read_result(folder: str, kind: str) -> tuple[bytes, ResultSheet]:
    path = ROOT / "docs" / "syncbox" / folder / f"{kind}.xlsx"
    try:
        content = path.read_bytes()
    except OSError:
        raise Stop(f"결과 Excel을 읽지 못했습니다: {path.relative_to(ROOT)}") from None
    return content, check_file(path.name, len(content), content, kind, kind, None)


def apply_result(admin: Api, folder: str) -> None:
    what = f"결과 {folder}"
    bundle = f"/api/admin/results/bundles/{admin.call('POST', '/api/admin/results/bundles', what)['id']}"
    try:
        for kind in KINDS:
            content, _ = read_result(folder, kind)
            admin.call(
                "POST", f"{bundle}/files", what, data={"kind": kind, "pin": kind}, files={"file": (f"{kind}.xlsx", content)}
            )
        admin.call("POST", f"{bundle}/apply", what)
    except BaseException:
        # 올리다 만 묶음을 남기지 않는다. 이미 반영됐으면 서버가 아무것도 바꾸지 않는다.
        try:
            admin.call("DELETE", bundle, what)
        except Stop:
            pass
        raise
    print(f"{what}: 반영했습니다.")


def folders_to_apply(admin: Api, folders: tuple[str, ...], applied: set[str]) -> tuple[str, ...]:
    """아직 반영하지 않은 폴더. 같은 기간의 결과가 둘이면 지금 반영된 내용을 견줘 어디까지 했는지 본다."""
    kind = "bin_latest"
    sheets = [read_result(folder, kind)[1] for folder in folders]
    start = f"{sheets[0].period_start:%Y-%m-%d %H:%M:%S}"
    if start not in applied:
        return folders
    now = admin.all_items("/api/admin/results/rows/latest", "반영된 결과 보기", period_start=start)
    key: Callable[[dict[str, Any]], str] = lambda row: row["bin_id"]
    for number, sheet in enumerate(sheets, 1):
        if sorted((out_row(kind, row) for row in sheet.rows), key=key) == sorted(now, key=key):
            return folders[number:]
    print(f"{start} 기간에는 다른 결과가 반영되어 있어 그대로 둡니다.")
    return ()


def fill_results(admin: Api) -> None:
    current = admin.call("GET", "/api/admin/results/current", "반영된 결과 보기")
    applied = {item["period"]["start"] for item in current["items"]}
    count = 0
    for folders in RESULT_FOLDERS:
        for folder in folders_to_apply(admin, folders, applied):
            apply_result(admin, folder)
            count += 1
    if not count:
        print("결과 Excel: 새로 반영할 것이 없습니다.")


# ---------- 점검 요청, 대기 목록 ----------


class Recommended:
    """가장 최근 기간의 “수거 권장” 수거함을 위에서부터 하나씩 준다. 이미 쓴 수거함은 뺀다."""

    def __init__(self, user: Api, used: set[str]) -> None:
        self.user, self.used = user, used
        self.period = ""
        self.bins: list[str] | None = None

    def next(self) -> str | None:
        what = "수거 권장 보기"
        if self.bins is None:
            self.period = max(period["start"] for period in self.user.call("GET", "/api/periods", what))
            board = self.user.call("GET", "/api/dashboard", what, params={"period_start": self.period})
            self.bins = [line["bin_id"] for line in board["recommended"]]
        for bin_id in self.bins:
            if bin_id not in self.used:
                self.used.add(bin_id)
                return bin_id
        return None


def fill_work(admin: Api, user: Api) -> None:
    requests = user.all_items("/api/inspections", "점검 요청 보기")
    queue = admin.all_items("/api/admin/queue", "대기 목록 보기")
    bins = Recommended(user, {item["bin_id"] for item in (*requests, *queue)})

    added = 0
    by_reason = {item["reason"]: item for item in requests}
    for reason in REASONS:
        if reason in by_reason or (bin_id := bins.next()) is None:
            continue
        body = {"bin_id": bin_id, "period_start": bins.period, "reason": reason}
        by_reason[reason] = user.call("POST", "/api/inspections", "점검 요청", json=body)
        added += 1
    print(f"점검 요청: {added}건을 넣었습니다(이미 있던 것 {len(requests)}건).")

    first = by_reason.get(REASONS[0])
    if first is not None and first["status"] == "RECEIVED":
        body = {"version": first["version"], "status": "REVIEWING"}
        admin.call("PATCH", f"/api/admin/inspections/{first['id']}", "점검 요청 검토 시작", json=body)
        print("점검 요청 1건의 검토를 시작했습니다.")

    added = 0
    today = clock.now_kst().date()
    for days, assignee in enumerate(ASSIGNEES, 1):
        if any(item["assignee"] == assignee for item in queue) or (bin_id := bins.next()) is None:
            continue
        due_date = f"{today + timedelta(days=days)} 00:00:00"
        body = {"bin_id": bin_id, "period_start": bins.period, "assignee": assignee, "due_date": due_date}
        admin.call("POST", "/api/admin/queue", "대기 목록에 담기", json=body)
        added += 1
    print(f"대기 목록: {added}건을 담았습니다(이미 있던 것 {len(queue)}건).")


# ---------- 안내 ----------


def show_guide() -> None:
    print("\n준비가 끝났습니다. 저장소 맨 위에서 터미널 두 개에 하나씩 실행하세요.\n")
    print("  (cd backend && .venv/bin/python -m uvicorn main:app --host localhost --port 8000)")
    print("  npm --prefix frontend run dev -- --host localhost --port 5173 --strictPort")
    print("\n브라우저에서 http://localhost:5173 을 엽니다. 로그인 아이디(비밀번호는 조금 전에 정한 것 하나):\n")
    for user in read_users("login_id, role") or ():
        print(f"  {user.login_id:<13} {ROLE_NAMES[user.role]}")


def fill() -> None:
    password = read_password()
    with running_server() as address:
        # 로그아웃하지 않는다. 서버는 로그아웃할 때 그 사람이 다른 창에서 올리던 묶음까지 버린다.
        admin, user = Api(address, ADMIN, password), Api(address, USER, password)
        fill_results(admin)
        fill_work(admin, user)
    show_guide()


COMMANDS: dict[str, Callable[[], int | None]] = {
    "check-db": check_db, "check-password": check_demo_password, "fill": fill,
}  # fmt: skip


def main() -> int:
    if len(sys.argv) != 2 or sys.argv[1] not in COMMANDS:
        print(f"명령: {', '.join(COMMANDS)}", file=sys.stderr)
        return 1
    signal.signal(signal.SIGINT, signal.default_int_handler)
    try:
        return COMMANDS[sys.argv[1]]() or 0
    except Stop as error:
        print(f"\n{error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130  # 안내는 demo_setup.sh가 한다
    except Exception as error:
        # 오류 글에는 접속 정보나 입력이 있을 수 있어 종류만 보인다.
        print(f"\n끝내지 못했습니다({type(error).__name__}). backend/logs/app.log를 확인하세요.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
