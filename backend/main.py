"""서버 시작점. 실행: .venv/bin/python -m uvicorn main:app --host localhost --port 8000"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    admin_inspections, admin_members, admin_permissions, admin_queue, auth, bins, chatbot, dashboard, health,
    inspections, me, presets, raw, replay, results,
)  # fmt: skip
from app.core.config import get_settings
from app.core.errors import add_error_handlers
from app.core.logging import setup_logging
from app.core.middleware import TraceMiddleware
from app.core.openapi import use_own_openapi
from app.core.route import ApiRoute
from app.core.session_cookie import SessionCookieMiddleware
from app.services import results as result_service


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    setup_logging()
    # 24시간 지난 묶음과 못 지운 Excel. 실패해도 서버는 켠다(설계.md 3.3절).
    await run_in_threadpool(result_service.startup_cleanup)
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="재활용 수거함 수거 우선순위",
        version="1.0",
        lifespan=lifespan,
        redoc_url=None,
        redirect_slashes=False,  # 끝에 /를 붙인 주소는 없는 주소다(404)
    )
    app.router.route_class = ApiRoute
    add_error_handlers(app)
    use_own_openapi(app)
    # 나중에 더한 것이 바깥이다. CORS를 바깥에 두어 500에도 CORS 헤더가 붙게 한다.
    app.add_middleware(TraceMiddleware)
    app.add_middleware(SessionCookieMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[get_settings().frontend_origin],
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
        allow_credentials=True,
        expose_headers=["Content-Disposition"],  # 화면이 CSV의 파일 이름을 읽는다(설계.md 4.9절)
    )
    for module in (
        health, auth, me, dashboard, bins, inspections, results, raw, admin_members, admin_permissions,
        admin_inspections, presets, chatbot, admin_queue, replay,
    ):  # fmt: skip
        app.include_router(module.router)
    return app


app = create_app()
