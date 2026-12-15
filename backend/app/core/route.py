"""주소 하나의 틀. 깨진 JSON을 로그인과 권한 확인보다 먼저 거절하지 않게 한다(설계.md 2절의 순서).

입력 모양이 틀렸을 때 DB를 봐야 아는 칸 오류도 함께 알려야 하는 주소는 `more_input_errors`를 붙인다(재E4-2, Q-112).
"""

import json
import logging
from collections.abc import Callable, Coroutine, Sequence
from typing import Any

from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute

logger = logging.getLogger("app")

# (주소 값, 입력 모양 오류, 받은 글) → 더할 오류를 넣은 오류 목록. 더할 것이 없으면 받은 목록을 그대로 돌려준다.
MoreInputErrors = Callable[[dict[str, Any], list[dict[str, Any]], Any], list[dict[str, Any]]]


class _LateJsonRequest(Request):
    async def json(self) -> Any:
        """읽을 수 없는 글이면 그대로 넘긴다. 로그인과 권한을 본 뒤의 입력 확인에서 400이 된다."""
        body = await self.body()
        try:
            data = await super().json()
            # 짝이 없는 글자 조각(예: \ud800)은 DB에 저장할 수 없다. 읽을 수 없는 글로 본다.
            if b"\\ud" in body.lower() or b"\xed" in body:
                json.dumps(data, ensure_ascii=False).encode()
        except (ValueError, RecursionError):
            return body
        return data


def more_input_errors(check: MoreInputErrors) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    """주소 함수에 붙인다. 로그인과 권한을 본 뒤 입력 모양이 틀렸을 때만 `check`를 부른다(DB를 읽을 수 있다)."""

    def mark(endpoint: Callable[..., Any]) -> Callable[..., Any]:
        endpoint.more_input_errors = check  # type: ignore[attr-defined]
        return endpoint

    return mark


class ApiRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()
        more: MoreInputErrors | None = getattr(self.endpoint, "more_input_errors", None)

        async def handle(request: Request) -> Response:
            late = _LateJsonRequest(request.scope, request.receive)
            if more is None:
                return await handler(late)
            try:
                return await handler(late)
            except RequestValidationError as exc:
                errors: Sequence[Any] = exc.errors()
                try:
                    merged = await run_in_threadpool(more, dict(late.path_params), list(errors), exc.body)
                except Exception:  # 더 보지 못하면 입력 모양 오류만 지금처럼 준다
                    logger.exception("more_input_errors failed: %s", self.path)
                    raise exc from None
                if len(merged) == len(errors):
                    raise
                raise RequestValidationError(merged, body=exc.body, endpoint_ctx=exc.endpoint_ctx) from None

        return handle


def new_router(prefix: str, tag: str) -> APIRouter:
    """모든 주소는 이 함수로 만든 묶음에 둔다."""
    return APIRouter(prefix=prefix, tags=[tag], route_class=ApiRoute)
