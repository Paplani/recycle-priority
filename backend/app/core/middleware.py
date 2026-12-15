"""요청마다 추적 번호를 붙이고, 잡지 못한 오류를 500으로 바꾼다.

CORS보다 안쪽에 둔다. 그래야 500 응답에도 CORS 헤더가 붙는다.
"""

import logging
import secrets
import time
import traceback

from sqlalchemy.exc import DBAPIError
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import internal_error_response

logger = logging.getLogger("app")


def describe_error(exc: BaseException) -> str:
    """오류의 종류와 난 곳만 적는다. 오류 글에는 SQL이나 값이 들어 있을 수 있어 적지 않는다."""
    parts: list[str] = []
    current: BaseException | None = exc
    while current is not None and len(parts) < 5:
        name = type(current).__name__
        if isinstance(current, DBAPIError) and current.orig is not None:
            number = current.orig.args[0] if current.orig.args else None
            if isinstance(number, int):
                name += f"({number})"
        frames = traceback.extract_tb(current.__traceback__)[-6:]
        where = " > ".join(f"{f.filename.rsplit('/', 1)[-1]}:{f.lineno} {f.name}" for f in frames)
        parts.append(f"{name} [{where}]")
        current = current.__cause__ or current.__context__
    return " <- ".join(parts)


class TraceMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        trace_id = scope["trace_id"] = secrets.token_hex(8)
        started_at = time.perf_counter()
        status: int | None = None

        async def send_and_note(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, send_and_note)
        except Exception as exc:
            logger.error("trace=%s %s", trace_id, describe_error(exc))
            if status is None:
                response = internal_error_response(scope["method"], scope["path"], trace_id)
                await response(scope, receive, send_and_note)
            # 응답을 보내던 중이면 다시 보낼 수 없다. 연결만 끝난다.
        finally:
            elapsed = (time.perf_counter() - started_at) * 1000
            # 주소의 ? 뒤(검색어)는 적지 않는다.
            logger.info("trace=%s %s %r %s %.0fms", trace_id, scope["method"], scope["path"], status, elapsed)
