"""오류 하나의 모양(설계.md 4.1절)과, 오류를 그 모양으로 바꾸는 곳."""

import logging
import re
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic_core import PydanticCustomError
from starlette.exceptions import HTTPException

from app.core.error_codes import (
    ERRORS,
    MSG_LOGIN_SERVER_ERROR,
    MSG_LOGOUT_SERVER_ERROR,
    MSG_MISSING,
    MSG_NOT_ALLOWED_FIELD,
    MSG_SAVE_FAILED,
    MSG_TOO_LONG,
    MSG_TOO_SHORT,
)

logger = logging.getLogger("app")

_FIELD_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,49}")


class AppError(Exception):
    """서버가 던지는 오류는 이것 하나다. 상태와 문구를 안 적으면 error_codes.py의 값을 쓴다."""

    def __init__(
        self,
        code: str,
        status: int | None = None,
        message: str | None = None,
        field: str | None = None,
        row: int | None = None,
        **extra: Any,  # errors, error_count, current, retry_after_seconds, file_id
    ) -> None:
        spec = ERRORS[code]
        super().__init__(code)
        self.code = code
        self.status = status or spec.status or 500
        self.message = message or spec.message
        self.field = field
        self.row = row
        self.extra = extra


def error_body(
    code: str,
    message: str,
    field: str | None = None,
    row: int | None = None,
    trace_id: str | None = None,
    **extra: Any,
) -> dict[str, Any]:
    body = {"code": code, "message": message, "field": field, "row": row, "trace_id": trace_id, **extra}
    return {key: value for key, value in body.items() if value is not None}


_SERVER_ERROR_MESSAGES = {  # 따로 정한 문구(Q-116)
    ("POST", "/api/auth/login"): MSG_LOGIN_SERVER_ERROR,
    ("POST", "/api/auth/logout"): MSG_LOGOUT_SERVER_ERROR,
    # 챗봇 묻기는 POST지만 조회다(요구사항 6절 “챗봇의 숫자 질문: 조회 실패”).
    ("POST", "/api/chatbot/ask"): ERRORS["INTERNAL_ERROR"].message,
}


def internal_error_response(method: str, path: str, trace_id: str) -> JSONResponse:
    """500. 조회인지 저장인지에 따라 문구가 다르다(요구사항 6절)."""
    default = ERRORS["INTERNAL_ERROR"].message if method in ("GET", "HEAD") else MSG_SAVE_FAILED
    message = _SERVER_ERROR_MESSAGES.get((method, path), default)
    return JSONResponse(error_body("INTERNAL_ERROR", message, trace_id=trace_id), status_code=500)


def input_error(message: str, code: str = "VALIDATION_ERROR") -> PydanticCustomError:
    """입력 모양(schemas)에서 던지는 오류. 문구를 사용자에게 그대로 보인다."""
    return PydanticCustomError("app_input", "{text}", {"text": message, "code": code})


def _reason(error: dict[str, Any]) -> tuple[str, str]:
    """입력 오류 하나의 (코드, 문구). 입력한 값은 문구에 넣지 않는다."""
    kind, ctx = error["type"], error.get("ctx", {})
    if kind == "app_input":
        return ctx["code"], ctx["text"]
    messages = {
        "missing": MSG_MISSING,
        "extra_forbidden": MSG_NOT_ALLOWED_FIELD,
        "string_too_short": MSG_TOO_SHORT.format(n=ctx.get("min_length")),
        "string_too_long": MSG_TOO_LONG.format(n=ctx.get("max_length")),
    }
    return "VALIDATION_ERROR", messages.get(kind, ERRORS["VALIDATION_ERROR"].message)


def _field_name(loc: tuple[Any, ...]) -> str | None:
    """('body', 'changes', 0, 'role') → 'changes.0.role'. 글이 목록이면 ('body', 0, 'name') → '0.name'.
    글 전체가 잘못됐으면 없음."""
    parts = loc[1:]
    if not parts or not isinstance(parts[0], (str, int)) or isinstance(parts[0], bool):
        return None
    if any(isinstance(p, str) and not _FIELD_NAME.fullmatch(p) for p in parts):
        return None
    return ".".join(str(p) for p in parts)


def _error_line(error: dict[str, Any]) -> dict[str, str]:
    """errors의 한 줄. 이름을 보일 수 없는 칸이면 field를 뺀다."""
    field = _field_name(error["loc"])
    return {**({"field": field} if field else {}), "message": _reason(error)[1]}


def add_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def on_app_error(request: Request, exc: AppError) -> JSONResponse:
        trace_id = request.scope["trace_id"] if exc.status >= 500 else None
        if trace_id:
            logger.error("trace=%s code=%s", trace_id, exc.code)
        body = error_body(exc.code, exc.message, exc.field, exc.row, trace_id, **exc.extra)
        return JSONResponse(body, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def on_invalid_input(request: Request, exc: RequestValidationError) -> JSONResponse:
        # 한 칸에 오류가 여럿이면 첫 번째만 쓴다.
        by_field: dict[tuple[Any, ...], dict[str, Any]] = {}
        for error in exc.errors():
            by_field.setdefault(error["loc"], error)
        errors = list(by_field.values())
        code, message = _reason(errors[0])
        field = _field_name(errors[0]["loc"])
        if len(errors) == 1:
            body = error_body(code, message, field)
        else:
            # 틀린 칸이 둘 이상이면 코드는 늘 VALIDATION_ERROR다(요구사항 6절, Q-112).
            code = "VALIDATION_ERROR"
            body = error_body(code, message, field, errors=[_error_line(error) for error in errors])
        return JSONResponse(body, status_code=ERRORS[code].status)

    @app.exception_handler(HTTPException)
    async def on_http_error(request: Request, exc: HTTPException):
        # 방법이 틀린 요청(405)은 없는 주소와 똑같이 404로 준다(Q-111).
        code = {400: "VALIDATION_ERROR", 404: "NOT_FOUND", 405: "NOT_FOUND"}.get(exc.status_code)
        if code is None:
            return await http_exception_handler(request, exc)
        return JSONResponse(error_body(code, ERRORS[code].message), status_code=ERRORS[code].status)
