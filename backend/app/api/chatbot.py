"""챗봇(설계.md 4.7절, FR-26). 오른쪽 아래 단추로 여는 창이 부른다. 대화는 저장하지 않는다."""

from typing import Annotated, Any

from fastapi import Depends

from app.core.auth import require_permission
from app.core.db import DbSession
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.chatbot import AnswerOut, AskIn, QuestionsOut
from app.services import chatbot
from app.services.sessions import CurrentLogin

router = new_router("/api/chatbot", "챗봇")

CanRead = Annotated[CurrentLogin, Depends(require_permission("CHATBOT", "READ"))]


@router.get("/questions", response_model=QuestionsOut, responses=error_responses("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR"))
def list_questions(login: CanRead) -> Any:
    """질문 11개(뜻 5, 필터 3, 숫자 3)"""
    return {"questions": chatbot.question_list()}


@router.post(
    "/ask",
    response_model=AnswerOut,
    responses=error_responses(
        "VALIDATION_ERROR", "INVALID_DATETIME", "INVALID_FILTER", "UNAUTHENTICATED", "CSRF_INVALID", "FORBIDDEN",
        "INTERNAL_ERROR",
    ),  # fmt: skip
)
def ask(body: AskIn, login: CanRead, db: DbSession) -> Any:
    """`question_id`나 `text` 하나. 숫자 질문은 DASHBOARD.READ도 있어야 한다(없으면 403).
    숫자는 대시보드와 같은 계산으로 `period_start`, `zone_id`(없으면 전체) 조건에서 답한다.
    `period_start`는 선택이다. 뜻·필터는 기간 없이 답하고, 숫자는 기간이 없으면 NO_DATA(`period` 없음).
    그 기간의 결과가 없으면 NO_DATA, 없는 구역은 400 INVALID_FILTER. 글이 질문 하나로 정해지지 않으면 UNKNOWN과 질문 목록."""
    return chatbot.ask(db, login, body.question_id, body.text, body.period_start, body.zone_id)
