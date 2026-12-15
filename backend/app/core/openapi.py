"""API 설명서(/docs, openapi.json). 422 대신 실제로 주는 오류를 적는다."""

from typing import Any

from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi

from app.core.error_codes import ERRORS
from app.schemas.common import ErrorResponse

_REF = "#/components/schemas/ErrorResponse"
_CSRF_PARAMETER = {
    "name": "X-CSRF-Token",
    "in": "header",
    "required": True,
    "schema": {"type": "string"},
}
_UNUSED = ("HTTPValidationError", "ValidationError")


def error_responses(*codes: str) -> dict[int | str, dict[str, Any]]:
    """주소마다 낼 수 있는 오류를 적는다. 예: responses=error_responses("UNAUTHENTICATED", "FORBIDDEN")"""
    by_status: dict[int, list[str]] = {}
    for code in codes:
        status = ERRORS[code].status
        assert status is not None, f"{code}는 서버 명령에서만 쓴다"
        by_status.setdefault(status, []).append(code)
    return {
        status: {"model": ErrorResponse, "description": ", ".join(names)}
        for status, names in by_status.items()
    }


def use_own_openapi(app: FastAPI) -> None:
    def build() -> dict[str, Any]:
        if app.openapi_schema:
            return app.openapi_schema
        schema = get_openapi(title=app.title, version=app.version, routes=app.routes)
        for path in schema.get("paths", {}).values():
            for method, operation in path.items():
                responses = operation["responses"]
                # 로그인한 뒤의 바꾸는 요청에는 CSRF 토큰이 필요하다.
                if "security" in operation and method != "get":
                    operation.setdefault("parameters", []).append(_CSRF_PARAMETER)
                # 우리가 400을 적었어도 FastAPI는 입력이 있는 주소마다 422를 넣는다.
                if responses.pop("422", None) is not None:
                    responses.setdefault(
                        "400",
                        {
                            "description": "VALIDATION_ERROR",
                            "content": {"application/json": {"schema": {"$ref": _REF}}},
                        },
                    )
        schemas = schema.setdefault("components", {}).setdefault("schemas", {})
        for name in _UNUSED:
            schemas.pop(name, None)
        schemas.setdefault(
            "ErrorResponse",
            ErrorResponse.model_json_schema(ref_template="#/components/schemas/{model}"),
        )
        app.openapi_schema = schema
        return schema

    app.openapi = build  # type: ignore[method-assign]
