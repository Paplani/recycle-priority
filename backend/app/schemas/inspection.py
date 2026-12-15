"""점검 요청과 조치 요청의 입력과 출력(설계.md 3.5·4.4절, 요구사항 FR-13·14).

사유는 앞뒤 빈칸을 빼고 1~500자(Q-23). 빈칸이면 REASON_REQUIRED, 500자를 넘으면 VALIDATION_ERROR.
처리 상태와 결과의 짝(Q-26): 완료 = 수거 필요·현장 확인 필요, 보류 = 보류 중.
"""

from typing import Annotated, Any, Literal

from fastapi import Query
from pydantic import BaseModel, BeforeValidator, Field, WithJsonSchema, model_validator

from app.core.error_codes import ERRORS, MSG_HANDLE_REASON_REQUIRED, MSG_MISSING, MSG_REASON_TOO_LONG
from app.core.errors import input_error
from app.models.work import REQUEST_RESULTS, REQUEST_STATUSES
from app.schemas.common import DecimalText, InModel, KstDateTime, Page
from app.schemas.result import PeriodOut, _one_of

REASON_LENGTH = 500
BIN_ID_LENGTH = 50

StatusName = Literal["RECEIVED", "REVIEWING", "DONE", "HELD", "CANCELLED"]
ResultName = Literal["NEED_COLLECT", "NEED_CHECK", "ON_HOLD"]
assert set(StatusName.__args__) == set(REQUEST_STATUSES)  # type: ignore[attr-defined]
assert set(ResultName.__args__) == set(REQUEST_RESULTS)  # type: ignore[attr-defined]

# 끝내는 상태마다 고를 수 있는 결과(Q-26)
RESULTS_FOR = {"DONE": ("NEED_COLLECT", "NEED_CHECK"), "HELD": ("ON_HOLD",)}

_INVALID = ERRORS["VALIDATION_ERROR"].message


class _Mark:
    """칸을 보기 전에 짝을 견주어 남긴 표시. 칸의 검사에서 정한 오류로 바뀐다(Q-112: 틀린 칸을 모두 알림)."""

    def __init__(self, code: str, message: str) -> None:
        self.code, self.message = code, message


def _reason_text(value: Any, required_message: str) -> str | None:
    if isinstance(value, _Mark):
        raise input_error(value.message, value.code)
    if value is None:
        return None
    if not isinstance(value, str):
        raise input_error(_INVALID)
    text = value.strip()
    if not text:
        raise input_error(required_message, "REASON_REQUIRED")
    if len(text) > REASON_LENGTH:
        raise input_error(MSG_REASON_TOO_LONG)
    return text


def _check_request_reason(value: Any) -> str:
    text = _reason_text(value, ERRORS["REASON_REQUIRED"].message)
    if text is None:  # 칸을 안 보낸 것도 빈칸이다
        raise input_error(ERRORS["REASON_REQUIRED"].message, "REASON_REQUIRED")
    return text


def _check_handle_reason(value: Any) -> str | None:
    return _reason_text(value, MSG_HANDLE_REASON_REQUIRED)


def _check_result(value: Any) -> Any:
    if isinstance(value, _Mark):
        raise input_error(value.message, value.code)
    return value


def _check_version(value: Any) -> int:
    """참·거짓이나 글자는 받지 않는다."""
    if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 2**31 - 1:
        return value
    raise input_error(_INVALID)


def _check_bin_id(value: Any) -> str:
    if not isinstance(value, str):
        raise input_error(_INVALID)
    if not value:
        raise input_error(MSG_MISSING)
    return value


Version = Annotated[int, BeforeValidator(_check_version), WithJsonSchema({"type": "integer", "minimum": 1})]
_ReasonSchema = WithJsonSchema({"type": "string", "maxLength": REASON_LENGTH})


class InspectionIn(InModel):
    bin_id: Annotated[str, BeforeValidator(_check_bin_id)]
    period_start: KstDateTime
    reason: Annotated[str, BeforeValidator(_check_request_reason), _ReasonSchema] = Field(
        default=None, validate_default=True
    )


class CancelIn(InModel):
    version: Version


class HandleIn(InModel):
    """관리자의 처리. 완료와 보류는 이유와 결과가 함께 있어야 한다. 검토 중은 결과를 고르지 않는다."""

    version: Version
    status: StatusName
    result: Annotated[ResultName | None, BeforeValidator(_check_result)] = None
    reason: Annotated[str | None, BeforeValidator(_check_handle_reason), _ReasonSchema] = None

    @model_validator(mode="before")
    @classmethod
    def _pair(cls, data: Any) -> Any:
        if not isinstance(data, dict) or data.get("status") not in REQUEST_STATUSES:
            return data
        status, result, reason = data["status"], data.get("result"), data.get("reason")
        marks: dict[str, _Mark] = {}
        allowed = RESULTS_FOR.get(status)
        if allowed is not None:
            if result is None:
                marks["result"] = _Mark("RESULT_REQUIRED", ERRORS["RESULT_REQUIRED"].message)
            elif result in REQUEST_RESULTS and result not in allowed:
                marks["result"] = _Mark("RESULT_MISMATCH", ERRORS["RESULT_MISMATCH"].message)
            if reason is None:
                marks["reason"] = _Mark("REASON_REQUIRED", MSG_HANDLE_REASON_REQUIRED)
        else:
            # 검토 중(과 다른 상태)으로 바꿀 때는 결과를 고르지 않는다. 이유는 없어도 된다.
            if result is not None and result in REQUEST_RESULTS:
                marks["result"] = _Mark("RESULT_MISMATCH", ERRORS["RESULT_MISMATCH"].message)
            if isinstance(reason, str) and not reason.strip():
                data = {**data, "reason": None}
        return {**data, **marks} if marks else data


# ---------- 출력 ----------


class OutModel(BaseModel):
    pass


class SnapshotOut(OutModel):
    """수거함 하나의 최신 상태 값. 요청할 때 값과 지금 값이 같은 모양이다."""

    period: PeriodOut
    state: Literal["OVER", "NORMAL", "UNKNOWN"]
    measured_at: KstDateTime | None
    fill_pct: DecimalText | None
    threshold_pct: DecimalText


class PersonOut(OutModel):
    id: int
    login_id: str
    display_name: str


class InspectionItemOut(OutModel):
    """내 점검 요청의 한 줄과 상세"""

    id: int
    bin_id: str
    bin_name: str
    zone_id: str
    zone_name: str
    period_start: KstDateTime
    reason: str  # 요청 사유
    status: StatusName
    result: ResultName | None
    handle_reason: str | None  # 처리 이유
    created_at: KstDateTime
    handled_at: KstDateTime | None
    version: int
    requested: SnapshotOut  # 요청할 때 값


class AdminInspectionItemOut(InspectionItemOut):
    requester: PersonOut
    handler: PersonOut | None


class InspectionLogOut(OutModel):
    from_status: StatusName | None  # 처음 접수한 줄은 비어 있다
    to_status: StatusName
    result: ResultName | None
    reason: str | None
    actor: PersonOut
    created_at: KstDateTime


class AdminInspectionOut(AdminInspectionItemOut):
    current: SnapshotOut | None  # 가장 최근 기간의 값. 그 기간에 이 수거함이 없거나 결과가 없으면 비어 있다
    logs: list[InspectionLogOut]  # 오래된 것부터


InspectionPage = Page[InspectionItemOut]
AdminInspectionPage = Page[AdminInspectionItemOut]

# 목록의 상태 조건. 정한 값이 아니면 400 INVALID_FILTER와 field
RequestStatusFilter = Annotated[str | None, BeforeValidator(_one_of("상태", REQUEST_STATUSES)), Query()]


class ReceivedCountOut(OutModel):
    """할 일 수(FR-34). 접수 상태인 요청 수. 99+로 줄이거나 0을 숨기는 것은 화면이 한다."""

    received: int
