"""로그인 쿠키. 정한 쿠키는 오류 응답에도 붙는다."""

from fastapi import Request
from starlette.datastructures import MutableHeaders
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import get_settings

COOKIE_NAME = "session_token"
COOKIE_PATH = "/api"
SESSION_SECONDS = 8 * 60 * 60


def _header(token: str, max_age: int) -> str:
    response = Response()
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=max_age,
        path=COOKIE_PATH,
        secure=get_settings().cookie_secure,
        httponly=True,
        samesite="lax",
    )
    return response.headers["set-cookie"]


def send_cookie(request: Request, token: str) -> None:
    """쿠키를 새로 주거나 8시간으로 늘린다."""
    request.scope["session_cookie"][:] = [_header(token, SESSION_SECONDS)]


def drop_cookie(request: Request) -> None:
    request.scope["session_cookie"][:] = [_header("", 0)]


class SessionCookieMiddleware:
    """TraceMiddleware보다 바깥에 둔다. 그래야 500에도 늘린 쿠키가 붙는다."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        cookies: list[str] = []
        scope["session_cookie"] = cookies

        async def send_with_cookie(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for cookie in cookies:
                    headers.append("set-cookie", cookie)
            await send(message)

        await self.app(scope, receive, send_with_cookie)
