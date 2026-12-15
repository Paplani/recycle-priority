"""함께 쓰는 입력과 출력 모양(설계.md 4.1절)."""

import re
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from fastapi import Body, Query
from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, PlainSerializer, WithJsonSchema

from app.core.error_codes import ERRORS
from app.core.errors import input_error

PAGE_SIZE = 20
DATETIME_FORMAT = "%Y-%m-%d %H:%M:%S"
_DATETIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}")


def _parse_datetime(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value
    try:
        if isinstance(value, str) and _DATETIME.fullmatch(value):
            return datetime.strptime(value, DATETIME_FORMAT)
    except ValueError:  # 2026-02-30처럼 모양은 맞지만 없는 날짜
        pass
    raise input_error(ERRORS["INVALID_DATETIME"].message, "INVALID_DATETIME")


# 받을 때와 줄 때 모두 YYYY-MM-DD HH:mm:ss
KstDateTime = Annotated[
    datetime,
    BeforeValidator(_parse_datetime),
    PlainSerializer(lambda v: v.strftime(DATETIME_FORMAT), return_type=str),
    WithJsonSchema({"type": "string", "example": "2026-11-28 00:00:00"}),
]


def check_date_only(value: datetime) -> datetime:
    """날짜만 뜻하는 값(예정일, 적재일)은 시각이 00:00:00이어야 한다(설계.md 4.1절)."""
    if value.time() != datetime.min.time():
        raise input_error(ERRORS["INVALID_DATETIME"].message, "INVALID_DATETIME")
    return value


# 날짜만 뜻하는 값. 모양은 KstDateTime과 같고 시각은 00:00:00만 받는다.
KstDate = Annotated[KstDateTime, AfterValidator(check_date_only)]


def _decimal_text(value: Decimal) -> str:
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


# 소수는 글자로 준다. 51.81500000 → "51.815"
DecimalText = Annotated[
    Decimal,
    PlainSerializer(_decimal_text, return_type=str),
    WithJsonSchema({"type": "string", "example": "51.815"}),
]


def _parse_page(value: Any) -> int:
    text = str(value)
    if re.fullmatch(r"[0-9]{1,9}", text) and int(text) >= 1:
        return int(text)
    raise input_error(ERRORS["INVALID_FILTER"].message.format(item="쪽 번호"), "INVALID_FILTER")


PageNumber = Annotated[int, BeforeValidator(_parse_page), Query()]


class InModel(BaseModel):
    """받는 모양. 정하지 않은 칸을 보내면 400이다."""

    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class EmptyIn(InModel):
    """입력 칸이 없는 저장 주소의 모양. 칸을 하나라도 보내면 400이다."""


# 입력 칸이 없는 저장 주소에 쓴다. 본문을 안 보내도 된다. 예: def log_out(login: Login, body: NoFields = None)
NoFields = Annotated[EmptyIn | None, Body()]


class Page[T](BaseModel):
    items: list[T]
    total: int
    page: int
    size: int = PAGE_SIZE


class NoRowsOut(BaseModel):
    """CSV로 받을 줄이 없을 때(설계.md 4.9절)"""

    row_count: Literal[0] = 0


class ErrorLine(BaseModel):
    row: int | None = None
    field: str | None = None
    message: str
    # FILE_CONFLICT만: 수거함, 최신 상태 파일의 값, 시간대 파일의 값(설계.md 3.3절 검사 8, Q-208)
    bin_id: str | None = None
    latest_value: str | None = None
    hourly_value: str | None = None


class ErrorResponse(BaseModel):
    """모든 오류의 모양. 해당하지 않는 칸은 응답에 없다."""

    code: str
    message: str
    field: str | None = None
    row: int | None = None
    trace_id: str | None = None
    errors: list[ErrorLine] | None = None
    error_count: int | None = None
    current: Any | None = None
    retry_after_seconds: int | None = None
    file_id: int | None = None  # 결과 파일의 줄 오류. 오류 줄 CSV를 받을 때 쓴다


class HealthResponse(BaseModel):
    status: str
