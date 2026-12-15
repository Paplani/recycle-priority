"""원본 조회의 입력과 출력(설계.md 4.6절)"""

import re
from collections.abc import Callable
from decimal import Decimal
from typing import Annotated, Any

from fastapi import Query
from pydantic import BaseModel, BeforeValidator, ConfigDict, WithJsonSchema

from app.core.error_codes import ERRORS
from app.core.errors import input_error
from app.schemas.common import DecimalText, KstDateTime, Page

# 소수점 아래까지 받는다. 지수(1e2)·NaN·앞뒤 빈칸은 받지 않는다.
_NUMBER = re.compile(r"-?[0-9]{1,15}(\.[0-9]{1,15})?")
PERCENT_LOW, PERCENT_HIGH = Decimal(0), Decimal(100)


def _percent(item: str) -> Callable[[Any], Decimal | None]:
    """0~100 사이의 숫자(경계 포함, 소수 받음). 밖이거나 숫자가 아니면 400 INVALID_FILTER(Q-164)."""

    def check(value: Any) -> Decimal | None:
        if value is None:
            return None
        text = str(value)
        if _NUMBER.fullmatch(text):
            number = Decimal(text)
            if PERCENT_LOW <= number <= PERCENT_HIGH:
                return number
        raise input_error(ERRORS["INVALID_FILTER"].message.format(item=item), "INVALID_FILTER")

    return check


def _percent_query(item: str):
    return Annotated[
        Decimal | None,
        BeforeValidator(_percent(item)),
        WithJsonSchema({"type": "string", "example": "80.5", "description": "0~100 (소수 받음)"}),
        Query(),
    ]


FillMin = _percent_query("적재율 최소")
FillMax = _percent_query("적재율 최대")
ThresholdMin = _percent_query("경보 기준 최소")
ThresholdMax = _percent_query("경보 기준 최대")


class _Row(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RawBinOut(_Row):
    """master.csv 한 줄. 원문의 칸 이름과 순서 + 파일, 줄 번호, 넣은 시각, 적재일"""

    bin_id: str
    bin_name: str
    zone_id: str
    zone_name: str
    bin_type: str
    threshold_pct: DecimalText
    file_id: int
    row_no: int
    loaded_at: KstDateTime
    first_loaded_at: KstDateTime


class RawMeasurementOut(_Row):
    """measurements.csv 한 줄"""

    measurement_id: str
    bin_id: str
    measured_at: KstDateTime
    fill_pct: DecimalText
    file_id: int
    row_no: int
    loaded_at: KstDateTime


class RawCollectionOut(_Row):
    """collections.csv 한 줄"""

    collection_id: str
    bin_id: str
    collected_at: KstDateTime
    file_id: int
    row_no: int
    loaded_at: KstDateTime


RawBinPage = Page[RawBinOut]
RawMeasurementPage = Page[RawMeasurementOut]
RawCollectionPage = Page[RawCollectionOut]
