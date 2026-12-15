"""원본 CSV를 읽고 검사한다. DB는 쓰지 않는다 (요구사항.md FR-21, 6절)

- 날짜나 숫자를 읽을 수 없는 줄, 0~100 밖의 숫자, 빈 필수값, 기준 목록에 없는 수거함의 줄은
  글자 그대로 이유와 함께 따로 모으고 나머지는 넣는다(Q-130~132).
- 파일 모양이 다르거나(Q-133) DB에 그대로 담을 수 없는 값이면 IMPORT_INVALID로 멈춘다.
"""

import csv
import hashlib
import io
import re
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, DecimalException
from pathlib import Path
from typing import Any

from app.core.error_codes import ERRORS
from app.core.errors import AppError
from app.models import RawBin, RawBinCollection, RawBinMeasurement
from app.models.base import Base

TEXT, NUMBER, TIME = "글자로", "숫자로", "시각으로"
_NUMBER = re.compile(r"-?[0-9]+(\.[0-9]+)?")
_TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}")


@dataclass(frozen=True)
class RawSpec:
    """원본 파일 하나. 첫 열이 그 파일의 ID다."""

    file_name: str
    model: type[Base]
    columns: dict[str, str]

    @property
    def id_column(self) -> str:
        return next(iter(self.columns))


MASTER = RawSpec(
    "master.csv",
    RawBin,
    {
        "bin_id": TEXT,
        "bin_name": TEXT,
        "zone_id": TEXT,
        "zone_name": TEXT,
        "bin_type": TEXT,
        "threshold_pct": NUMBER,
    },
)
MEASUREMENTS = RawSpec(
    "measurements.csv",
    RawBinMeasurement,
    {"measurement_id": TEXT, "bin_id": TEXT, "measured_at": TIME, "fill_pct": NUMBER},
)
COLLECTIONS = RawSpec(
    "collections.csv",
    RawBinCollection,
    {"collection_id": TEXT, "bin_id": TEXT, "collected_at": TIME},
)
# 수거함이 먼저다. 나머지가 수거함을 가리킨다.
SPECS = (MASTER, MEASUREMENTS, COLLECTIONS)


@dataclass
class RawData:
    """읽은 파일 하나. 행 번호는 헤더가 1행이다."""

    rows: list[dict[str, Any]] = field(default_factory=list)
    errors: list[dict[str, Any]] = field(default_factory=list)

    @property
    def row_count(self) -> int:
        return len(self.rows) + len(self.errors)


def sha256_of(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def invalid(file_name: str, reason: str, row: int | None = None) -> AppError:
    if row is None:  # 파일 전체의 문제
        return AppError("IMPORT_INVALID", message=f"{file_name}: {reason}")
    message = ERRORS["IMPORT_INVALID"].message.format(file=file_name, row=row, reason=reason)
    return AppError("IMPORT_INVALID", message=message, row=row)


def read_bytes(folder: Path) -> dict[str, bytes]:
    contents = {}
    for spec in SPECS:
        try:
            contents[spec.file_name] = (folder / spec.file_name).read_bytes()
        except OSError:
            raise invalid(spec.file_name, "파일을 읽을 수 없습니다") from None
    return contents


def _decode(file_name: str, content: bytes) -> str:
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        row = content.count(b"\n", 0, error.start) + 1
        raise invalid(file_name, "UTF-8 글자가 아닙니다", row) from None


def _records(file_name: str, text: str) -> Iterator[tuple[int, list[str], str]]:
    """(행 번호, 칸, 글자 그대로). 빈 줄은 건너뛴다."""
    used: list[str] = []

    def lines() -> Iterator[str]:
        for line in io.StringIO(text, newline=""):
            used.append(line)
            yield line

    reader = csv.reader(lines(), strict=True)
    row_no = 0
    while True:
        row_no += 1
        try:
            cells = next(reader)
        except StopIteration:
            return
        except csv.Error:
            raise invalid(file_name, "CSV로 읽을 수 없습니다", row_no) from None
        raw_text = "".join(used).rstrip("\r\n")
        used.clear()
        if cells:
            yield row_no, cells, raw_text


def _check_header(spec: RawSpec, header: list[str]) -> None:
    missing = [name for name in spec.columns if name not in header]
    if missing:
        raise invalid(spec.file_name, f"열이 빠졌습니다({', '.join(missing)})", 1)
    if len(header) != len(spec.columns):
        raise invalid(spec.file_name, "열이 더 있거나 겹칩니다", 1)


def _text_problem(spec: RawSpec, name: str, value: str) -> str | None:
    if value != value.strip():
        # DB는 끝의 빈칸을 같은 글자로 보아 ID가 섞인다.
        return "앞뒤에 빈칸이 있습니다"
    limit = spec.model.__table__.c[name].type.length
    return f"{limit}자를 넘습니다" if len(value) > limit else None


def _number_problem(value: Decimal) -> str | None:
    """따로 남길 이유. 소수 여덟 자리를 넘는 값은 DB에 그대로 담을 수 없어 멈춘다."""
    try:
        too_fine = value != round(value, 8)
    except DecimalException:
        # 10^20 이상은 소수 여덟 자리로 맞출 수 없다(정밀도 28자리). 0~100 밖이므로 그 줄만 따로 남긴다(Q-130).
        too_fine = False
    if too_fine:
        raise ValueError("소수 여덟 자리를 넘습니다")
    return None if 0 <= value <= 100 else "0~100이 아닙니다"


def _parse_time(value: str) -> datetime | None:
    if not _TIME.fullmatch(value):
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None


def _parse_line(spec: RawSpec, cells: dict[str, str], row_no: int) -> tuple[dict[str, Any], list[str]]:
    """칸의 값과, 그 줄을 따로 남길 이유들. 따로 남길 칸의 값은 글자 그대로다."""
    values: dict[str, Any] = {}
    reasons: list[str] = []
    for name, kind in spec.columns.items():
        value: Any = cells[name]
        reason = None
        if not value.strip():
            reason = "필수값이 비었습니다"
        elif kind == TEXT:
            if problem := _text_problem(spec, name, value):
                raise invalid(spec.file_name, f"{name} {problem}", row_no)
        elif kind == NUMBER and _NUMBER.fullmatch(value):
            number = Decimal(value)
            try:
                reason = _number_problem(number)
            except ValueError as error:
                raise invalid(spec.file_name, f"{name} {error}", row_no) from None
            if reason is None:
                value = number
        elif kind == TIME and (time := _parse_time(value)) is not None:
            value = time
        else:
            reason = f"{kind} 읽을 수 없습니다"
        if reason:
            reasons.append(f"{name}: {reason}")
        values[name] = value
    return values, reasons


def parse(spec: RawSpec, content: bytes, bin_ids: set[str] | None = None) -> RawData:
    """bin_ids: 기준 목록에 들어간 수거함. 기준 목록을 읽을 때는 주지 않는다."""
    file_name, id_column = spec.file_name, spec.id_column
    records = _records(file_name, _decode(file_name, content))
    _, header, _ = next(records, (1, [], ""))
    _check_header(spec, header)
    data = RawData()
    seen: dict[str, dict[str, Any]] = {}
    for row_no, cells, raw_text in records:
        if len(cells) != len(header):
            raise invalid(file_name, "칸 수가 헤더와 다릅니다", row_no)
        values, reasons = _parse_line(spec, dict(zip(header, cells, strict=True)), row_no)
        key = values[id_column]
        first = seen.setdefault(key, values) if isinstance(key, str) and key.strip() else values
        if first is not values and bin_ids is None:
            raise invalid(file_name, f"{id_column}가 겹칩니다({key})", row_no)
        if first != values:  # 똑같은 줄이 겹치는 것은 그대로 넣는다.
            raise invalid(file_name, f"같은 {id_column}의 값이 다릅니다({key})", row_no)
        bin_id = values["bin_id"]
        if bin_ids is not None and bin_id.strip() and bin_id not in bin_ids:
            # 기준값을 읽을 수 없어 따로 남긴 수거함도 여기에 든다(Q-132).
            reasons.append(f"bin_id: 기준 목록에 없는 수거함입니다({bin_id})")
        if reasons:
            data.errors.append({"row_no": row_no, "raw_text": raw_text, "reason": ", ".join(reasons)})
        else:
            data.rows.append({"row_no": row_no, **values})
    if not data.row_count:
        raise invalid(file_name, "데이터 줄이 없습니다")
    return data


def parse_all(contents: dict[str, bytes]) -> dict[str, RawData]:
    master = parse(MASTER, contents[MASTER.file_name])
    bin_ids = {row["bin_id"] for row in master.rows}
    result = {MASTER.file_name: master}
    for spec in (MEASUREMENTS, COLLECTIONS):
        result[spec.file_name] = parse(spec, contents[spec.file_name], bin_ids)
    return result
