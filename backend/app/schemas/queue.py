"""수거 작업 대기 목록의 입력과 출력(설계.md 3.5·4.7절, 요구사항 FR-27, Q-103·109).

담당자는 앞뒤 빈칸을 빼고 1~50자. 예정일은 날짜만 뜻하므로 `YYYY-MM-DD 00:00:00`(다르면 400 INVALID_DATETIME, 설계 4.1절)이고
오늘(한국시간)부터 고를 수 있다(지난 날짜는 400 VALIDATION_ERROR “예정일은 오늘부터 고를 수 있습니다”).
고칠 때는 예정일을 바꿀 때만 오늘부터를 본다(Q-171). 지금 저장된 값과 견주어야 하므로 그 검사는 services/queue.update가 한다.
다른 칸이 틀려 update까지 가지 못해도 그 검사를 함께 해 틀린 칸을 모두 알린다(api/admin_queue의 more_input_errors, 재E4-2).
예정일이 비었으면(빈 글자·빈칸·null) INVALID_DATETIME이 아니라 400 VALIDATION_ERROR “필수 항목입니다”(설계 4.1절, 사용자 입장 QA P-2).
"""

from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import Query
from pydantic import AfterValidator, BaseModel, BeforeValidator, TypeAdapter, ValidationError, WithJsonSchema

from app.core import clock
from app.core.error_codes import ERRORS, MSG_DUE_DATE, MSG_MISSING, MSG_TOO_LONG
from app.core.errors import input_error
from app.schemas.common import InModel, KstDateTime, Page, check_date_only
from app.schemas.inspection import PersonOut
from app.schemas.result import _one_of

ASSIGNEE_LENGTH = 50
STATUSES = ("WAITING", "DONE")

_INVALID = ERRORS["VALIDATION_ERROR"].message


def _check_assignee(value: Any) -> str:
    if value is not None and not isinstance(value, str):
        raise input_error(_INVALID)
    text = (value or "").strip()
    if not text:
        raise input_error(MSG_MISSING)
    if len(text) > ASSIGNEE_LENGTH:
        raise input_error(MSG_TOO_LONG.format(n=ASSIGNEE_LENGTH))
    return text


def is_past(value: datetime) -> bool:
    """오늘(한국시간)보다 앞인 날짜인가. 오늘은 지난 날짜가 아니다."""
    return value.date() < clock.now_kst().date()


def _check_due_date(value: datetime) -> datetime:
    value = check_date_only(value)
    if is_past(value):
        raise input_error(MSG_DUE_DATE)
    return value


def _require_date(value: Any) -> Any:
    """빈 예정일은 시각 형식 오류가 아니라 빈 필수 칸이다(사용자 입장 QA P-2). 모양 검사는 그 뒤 KstDateTime이 한다."""
    if value is None or (isinstance(value, str) and not value.strip()):
        raise input_error(MSG_MISSING)
    return value


def _check_bin_id(value: Any) -> str:
    if not isinstance(value, str):
        raise input_error(_INVALID)
    if not value:
        raise input_error(MSG_MISSING)
    return value


Assignee = Annotated[
    str, BeforeValidator(_check_assignee), WithJsonSchema({"type": "string", "minLength": 1, "maxLength": 50})
]
DueDate = Annotated[
    KstDateTime,
    BeforeValidator(_require_date),
    AfterValidator(_check_due_date),
    WithJsonSchema({"type": "string", "example": "2026-12-05 00:00:00"})
]
# 고치기: 모양만 본다. 오늘부터는 저장된 값과 다를 때만(Q-171, services/queue.update)
EditDueDate = Annotated[
    KstDateTime,
    BeforeValidator(_require_date),
    AfterValidator(check_date_only),
    WithJsonSchema({"type": "string", "example": "2026-12-05 00:00:00"})
]


_EDIT_DUE_DATE = TypeAdapter(EditDueDate)


def read_edit_due_date(value: Any) -> datetime | None:
    """고치기의 예정일을 날짜로 읽는다. 비었거나 모양이 틀리면 없음(그 오류는 입력 모양 검사가 이미 냈다)."""
    try:
        return _EDIT_DUE_DATE.validate_python(value)
    except ValidationError:
        return None


def due_date_error(value: Any) -> dict[str, Any]:
    """입력 모양 오류와 같은 모양의 예정일 오류 한 줄(“예정일은 오늘부터 고를 수 있습니다”, 재E4-2)."""
    return {
        "type": "app_input",
        "loc": ("body", "due_date"),
        "msg": MSG_DUE_DATE,
        "input": value,
        "ctx": {"code": "VALIDATION_ERROR", "text": MSG_DUE_DATE},
    }


class QueueIn(InModel):
    bin_id: Annotated[str, BeforeValidator(_check_bin_id)]
    period_start: KstDateTime
    assignee: Assignee
    due_date: DueDate


class QueueEditIn(InModel):
    assignee: Assignee
    due_date: EditDueDate


StatusName = Literal["WAITING", "DONE"]


class QueueItemOut(BaseModel):
    id: int
    bin_id: str
    bin_name: str
    zone_id: str
    zone_name: str
    period_start: KstDateTime  # 담을 때 본 기간
    assignee: str
    due_date: KstDateTime
    status: StatusName
    overdue: bool  # 대기이고 예정일이 오늘(한국시간)보다 앞이면 참. “예정일 지남”
    created_by: PersonOut
    created_at: KstDateTime
    updated_by: PersonOut | None  # 담은 뒤 고치거나 완료한 사람
    updated_at: KstDateTime
    done_by: PersonOut | None
    done_at: KstDateTime | None


QueuePage = Page[QueueItemOut]


class OverdueCountOut(BaseModel):
    """할 일 수(FR-34). 예정일이 지난 대기 수(목록의 `overdue: true`와 같은 규칙). 99+·0 숨김은 화면이 한다."""

    overdue: int


# 목록의 상태 조건. 정한 값이 아니면 400 INVALID_FILTER와 field
QueueStatusFilter = Annotated[str | None, BeforeValidator(_one_of("상태", STATUSES)), Query()]
