"""조회 조건 저장의 입력과 출력(설계.md 3.5·4.7절, 요구사항 FR-25, Q-104).

이름은 앞뒤 빈칸을 빼고 1~30자. 상태·정렬·정렬 방향은 목록(`/api/bins`)과 같은 값만 받는다(틀리면 400 INVALID_FILTER).
구역과 유형이 있는지는 DB를 보아야 하므로 services/presets.py가 본다.
"""

from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, WithJsonSchema

from app.core.error_codes import ERRORS, MSG_PRESET_NAME, MSG_TOO_LONG
from app.core.errors import input_error
from app.schemas.common import InModel, KstDateTime
from app.schemas.result import _one_of
from app.services.metrics import ORDERS, SORT_KEYS, STATES

NAME_LENGTH = 30
Q_LENGTH = 200  # list_presets.q
ID_LENGTH = 50  # list_presets.zone_id, bin_type

_INVALID = ERRORS["VALIDATION_ERROR"].message


def _check_name(value: Any) -> str:
    if value is not None and not isinstance(value, str):
        raise input_error(_INVALID)
    text = (value or "").strip()
    if not 1 <= len(text) <= NAME_LENGTH:
        raise input_error(MSG_PRESET_NAME)
    return text


def _text(length: int, strip: bool) -> Any:
    """글자 조건. 검색어는 목록처럼 앞뒤 빈칸을 빼고, 비면 거르지 않는 것(None)으로 저장한다."""

    def check(value: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise input_error(_INVALID)
        if strip:
            value = value.strip() or None
            if value is None:
                return None
        if len(value) > length:
            raise input_error(MSG_TOO_LONG.format(n=length))
        return value

    return check


def _text_schema(length: int) -> WithJsonSchema:
    return WithJsonSchema({"type": "string", "maxLength": length, "nullable": True})


_Name = Annotated[
    str, BeforeValidator(_check_name), WithJsonSchema({"type": "string", "minLength": 1, "maxLength": NAME_LENGTH})
]
_Query = Annotated[str | None, BeforeValidator(_text(Q_LENGTH, strip=True)), _text_schema(Q_LENGTH)]
# 구역과 유형은 목록과 같이 글자 그대로 견준다(빈칸을 빼지 않음). 전체는 칸을 안 보내거나 null.
_Exact = Annotated[str | None, BeforeValidator(_text(ID_LENGTH, strip=False)), _text_schema(ID_LENGTH)]


def _choice(item: str, allowed: Any) -> Any:
    return Annotated[str | None, BeforeValidator(_one_of(item, allowed)), WithJsonSchema({"enum": list(allowed)})]


class PresetIn(InModel):
    name: _Name
    q: _Query = None
    zone_id: _Exact = None
    bin_type: _Exact = None
    state: _choice("상태", STATES) = None  # type: ignore[valid-type]
    sort: _choice("정렬", SORT_KEYS) = None  # type: ignore[valid-type]
    order: _choice("정렬 방향", ORDERS) = None  # type: ignore[valid-type]


class PresetOut(BaseModel):
    id: int
    name: str
    q: str | None
    zone_id: str | None
    bin_type: str | None
    state: str | None
    sort: str | None
    order: str | None
    created_at: KstDateTime


class PresetListOut(BaseModel):
    items: list[PresetOut]  # 저장한 순서(오래된 것부터). 많아야 10개라 쪽을 나누지 않는다
