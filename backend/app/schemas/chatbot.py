"""챗봇의 입력과 출력(설계.md 4.7절, 요구사항 FR-26).

질문은 `question_id`나 `text` 가운데 하나로 보낸다. 둘 다 없으면 question_id에 “필수 항목입니다”,
둘 다 보내면 text에 “보낼 수 없는 항목입니다”.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, WithJsonSchema, model_validator

from app.core.error_codes import ERRORS, MSG_MISSING, MSG_NOT_ALLOWED_FIELD, MSG_TOO_LONG
from app.core.errors import input_error
from app.schemas.common import DecimalText, InModel, KstDateTime
from app.schemas.result import PeriodOut
from app.services.chatbot import QUESTION_IDS

TEXT_LENGTH = 200

_INVALID = ERRORS["VALIDATION_ERROR"].message


class _Mark:
    """칸을 보기 전에 두 칸을 견주어 남긴 표시. 그 칸의 검사에서 오류가 된다."""

    def __init__(self, message: str) -> None:
        self.message = message


def _check_question_id(value: Any) -> Any:
    if isinstance(value, _Mark):
        raise input_error(value.message)
    if value is not None and value not in QUESTION_IDS:
        raise input_error(_INVALID)
    return value


def _check_text(value: Any) -> str | None:
    if isinstance(value, _Mark):
        raise input_error(value.message)
    if value is None:
        return None
    if not isinstance(value, str):
        raise input_error(_INVALID)
    text = value.strip()
    if not text:
        raise input_error(MSG_MISSING)
    if len(text) > TEXT_LENGTH:
        raise input_error(MSG_TOO_LONG.format(n=TEXT_LENGTH))
    return text


class AskIn(InModel):
    question_id: Annotated[
        str | None, BeforeValidator(_check_question_id), WithJsonSchema({"enum": list(QUESTION_IDS)})
    ] = None
    text: Annotated[
        str | None, BeforeValidator(_check_text), WithJsonSchema({"type": "string", "maxLength": TEXT_LENGTH})
    ] = None
    period_start: KstDateTime | None = None  # 숫자 질문에만 쓴다. 없으면 숫자 질문은 NO_DATA(Q-172)
    zone_id: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _one_question(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        has_id, has_text = data.get("question_id") is not None, data.get("text") is not None
        if has_id and has_text:
            return {**data, "text": _Mark(MSG_NOT_ALLOWED_FIELD)}
        if not has_id and not has_text:
            return {**data, "question_id": _Mark(MSG_MISSING)}
        return data


Kind = Literal["MEANING", "FILTER", "NUMBER"]


class QuestionOut(BaseModel):
    id: str
    kind: Kind  # 뜻·필터(화면 사용법)·숫자
    text: str


class QuestionsOut(BaseModel):
    questions: list[QuestionOut]


class AnswerOut(BaseModel):
    """ANSWER: 답. NO_DATA: 숫자 질문인데 그 기간의 결과가 없거나 기간을 안 보냄(text는 “조건에 맞는 데이터가 없습니다”).
    반영된 결과가 하나도 없으면 text는 “반영된 결과가 없습니다. 관리자가 결과를 반영하면 볼 수 있습니다.”이고
    period는 비어 있다(Q-224).
    UNKNOWN: 하나로 정하지 못함, 수거함·구역 ID나 날짜가 든 숫자 질문(Q-189·223)
    (text는 “이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:”, questions에 11개)."""

    type: Literal["ANSWER", "NO_DATA", "UNKNOWN"]
    question_id: str | None  # 답한 질문. UNKNOWN이면 비어 있다
    text: str
    value: DecimalText | None  # 숫자 질문의 값(대시보드와 같은 값, 반올림 전). 계산 불가면 비어 있다
    unit: str | None  # 개, 건, %
    period: PeriodOut | None  # 숫자 질문이 본 기간(NO_DATA면 물은 기간, 기간을 안 보냈으면 비어 있다)
    questions: list[QuestionOut] | None
