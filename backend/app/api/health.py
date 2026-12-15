from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import HealthResponse
from app.services import health

router = new_router("/api", "서버 확인")


@router.get("/health", response_model=HealthResponse, responses=error_responses("INTERNAL_ERROR"))
def get_health(db: DbSession) -> HealthResponse:
    health.check_db(db)
    return HealthResponse(status="ok")
