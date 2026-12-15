"""지난 자료 재생(설계.md 4.9절, FR-32). 규칙은 services/replay.py, 본문을 다시 쓰는 일은 services/replay_cache.py."""

from typing import Annotated

from fastapi import Depends, Request
from fastapi.responses import Response

from app.core.auth import require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.replay import NoRawOut, ReplayOut
from app.services import replay_cache
from app.services.sessions import CurrentLogin

router = new_router("/api", "지난 자료 재생")

CanRead = Annotated[CurrentLogin, Depends(require_permission("REPLAY", "READ"))]


def _accepts_gzip(request: Request) -> bool:
    """Accept-Encoding에 gzip이 있는지. `gzip;q=0`은 받지 않겠다는 뜻이다."""
    for part in ",".join(request.headers.getlist("Accept-Encoding")).split(","):
        name, *params = (text.strip().lower() for text in part.split(";"))
        if name != "gzip":
            continue
        quality = next((text[2:] for text in params if text.startswith("q=")), "1")
        try:
            return float(quality) > 0
        except ValueError:
            return False
    return False


@router.get(
    "/replay",
    response_model=ReplayOut | NoRawOut,
    responses=error_responses("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR"),
)
def get_replay(login: CanRead, db: DbSession, request: Request) -> Response:
    """원본의 측정·수거 전부. 범위는 고정이다. 받는 쪽이 gzip을 읽을 수 있으면 줄여서 준다(이 주소의 200만)."""
    body = replay_cache.get(db)
    headers = {"Vary": "Accept-Encoding"}
    if not _accepts_gzip(request):
        return Response(body.plain, media_type="application/json", headers=headers)
    headers["Content-Encoding"] = "gzip"
    return Response(body.packed, media_type="application/json", headers=headers)
