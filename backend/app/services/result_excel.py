"""결과 Excel을 읽고 검사한다(설계.md 3.3절의 검사 순서 1~7). DB는 쓰지 않는다.

앞에서 걸리면 뒤는 하지 않는다. 6번(줄마다)은 모든 줄을 본다.
행 번호는 Excel에서 보는 번호다(헤더가 1행).
"""

import io
import math
import re
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal, DecimalException, InvalidOperation
from typing import Any

from openpyxl import load_workbook

from app.core.error_codes import (
    ERRORS,
    MSG_DUPLICATE_KEY,
    MSG_HOUR_NOT_ON_HOUR,
    MSG_ID_NOT_TEXT,
    MSG_PERIOD_DIFFERENT,
    MSG_PERIOD_EMPTY,
    MSG_TOGETHER,
)

KINDS = ("bin_latest", "bin_hourly")
MAX_BYTES = 10 * 1024 * 1024
MAX_ROWS = 10_000  # 데이터 줄(빈 줄과 헤더는 세지 않음, Q-177)
SHEET = "result"
PERIOD_HOURS = 12
PREVIEW_ROWS = 10
SHOWN_ERRORS = 200  # 응답에 넣는 오류 줄 수(설계.md 4.1절)
_INT_MAX = 2_147_483_647  # DB의 INT

# 칸의 종류
ID, TEXT, NAME, TIME, PCT, COUNT, FLAG = "id", "text", "name", "time", "pct", "count", "flag"

# 원문 2절의 칸과 순서. (종류, 필수인지)
COLUMNS: dict[str, dict[str, tuple[str, bool]]] = {
    "bin_latest": {
        "period_start": (TIME, True),
        "period_end": (TIME, True),
        "zone_id": (ID, True),
        "zone_name": (NAME, True),
        "bin_id": (ID, True),
        "bin_name": (NAME, True),
        "bin_type": (TEXT, True),
        "measured_at": (TIME, False),
        "last_collected_at": (TIME, False),
        "fill_pct": (PCT, False),
        "threshold_pct": (PCT, True),
        "is_over_threshold": (FLAG, False),
    },
    "bin_hourly": {
        "period_start": (TIME, True),
        "period_end": (TIME, True),
        "zone_id": (ID, True),
        "zone_name": (NAME, True),
        "bin_id": (ID, True),
        "bin_name": (NAME, True),
        "hour_start": (TIME, True),
        "measurement_count": (COUNT, True),
        "over_count": (COUNT, True),
        "avg_fill_pct": (PCT, False),
    },
}
KEYS = {"bin_latest": ("bin_id",), "bin_hourly": ("bin_id", "hour_start")}
KIND_NAMES = {"bin_latest": "최신 상태", "bin_hourly": "시간대"}  # 화면의 결과 종류 이름(KIND_MISMATCH, FILE_CONFLICT)
_LENGTH = {ID: 50, TEXT: 50, NAME: 200}  # DB 칸의 길이
_DECIMAL = re.compile(r"-?[0-9]+(\.[0-9]+)?")  # 앞뒤 빈칸이 없는 십진수(Q-129)
_COUNT = re.compile(r"[0-9]+")
_TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}")

MSG_REQUIRED = "필수값이 비었습니다"
MSG_NOT_TEXT = "글자여야 합니다"
MSG_SPACES = "앞뒤에 빈칸이 있습니다"
MSG_NOT_NUMBER = "숫자가 아닙니다"
MSG_RANGE = "0~100이 아닙니다"
MSG_PLACES = "소수 여덟 자리를 넘습니다"
MSG_NOT_COUNT = "0 이상의 정수가 아닙니다"
MSG_NOT_FLAG = "0이나 1이 아닙니다"
MSG_NOT_TIME = "YYYY-MM-DD HH:mm:ss 형식이 아닙니다"
# 결과 키가 겹칩니다({first}행과 같음). {first}는 같은 키가 처음 나온 줄(Q-229)
MSG_DUPLICATE_KEY_REASON = MSG_DUPLICATE_KEY.split(": ", 1)[1]
MSG_MISMATCH = "값이 서로 맞지 않습니다"  # MSG_VALUES_MISMATCH의 이유
MSG_TOGETHER_REASON = MSG_TOGETHER.split(": ", 1)[1]  # 세 칸은 함께 채우거나 함께 비움(Q-227)
MSG_AVG = "측정 건수와 맞지 않습니다"  # MSG_AVG_MISMATCH의 이유
MSG_UNKNOWN_BIN = "등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요"  # Q-183
MSG_TIME_ORDER = "측정 시각은 최근 수거 뒤, 기간 끝 전이어야 합니다"  # Q-182
MSG_HOUR_OUTSIDE = ERRORS["HOUR_INVALID"].message.split(": ", 1)[1]  # 시간대가 기간 밖입니다(Q-229)
MSG_HOUR_NOT_ON_HOUR_REASON = MSG_HOUR_NOT_ON_HOUR.split(": ", 1)[1]  # 시간대는 정시여야 합니다(Q-229)
MSG_PERIOD = "기간이 올바르지 않습니다"
MSG_PERIOD_BLANK = MSG_PERIOD_EMPTY.split(": ", 1)[1]  # 기간이 비었습니다(Q-208)
MSG_PERIOD_OTHER = MSG_PERIOD_DIFFERENT.split(": ", 1)[1]  # 다른 줄과 기간이 다릅니다(Q-208)
_PERIOD_MESSAGES = {
    MSG_PERIOD: ERRORS["PERIOD_INVALID"].message,
    MSG_PERIOD_BLANK: MSG_PERIOD_EMPTY,
    MSG_PERIOD_OTHER: MSG_PERIOD_DIFFERENT,
}
MSG_ID_REASON = MSG_ID_NOT_TEXT.split(": ", 1)[1]  # ID는 텍스트로 다시 가져오세요


@dataclass(frozen=True)
class Problem:
    """오류 줄 하나. 파일 전체의 오류는 row와 column이 없다. reason에는 행과 열을 넣지 않는다.

    FILE_CONFLICT는 bin_id와 두 파일의 값(latest_value, hourly_value)을 더한다(설계.md 3.3절 검사 8, Q-208).
    """

    code: str
    reason: str
    row: int | None = None
    column: str | None = None
    bin_id: str | None = None
    latest_value: str | None = None
    hourly_value: str | None = None

    def message(self) -> str:
        """사용자에게 보일 문구(요구사항 6절)"""
        if self.code == "HOUR_INVALID":  # 열 없이 “(행): 이유”(Q-229)
            return f"{self.row}행: {self.reason}"
        if self.code == "PERIOD_INVALID":
            return _PERIOD_MESSAGES[self.reason].format(row=self.row)
        if self.row is not None and self.column is not None:
            return f"{self.row}행 {self.column}: {self.reason}"
        return self.reason


class FileRejected(Exception):
    """검사에 걸림. problems의 첫째가 응답의 code·message·row·field가 된다."""

    def __init__(self, problems: list[Problem], message: str | None = None) -> None:
        super().__init__(problems[0].code)
        self.problems = problems
        self.code = problems[0].code
        self.message = message or problems[0].message()


def _fail(code: str, reason: str | None = None, row: int | None = None, column: str | None = None) -> FileRejected:
    return FileRejected([Problem(code, reason or ERRORS[code].message, row, column)])


@dataclass
class ResultSheet:
    """검사를 통과한 파일. rows의 값은 DB에 넣을 값이다."""

    kind: str
    period_start: datetime
    period_end: datetime
    rows: list[dict[str, Any]] = field(default_factory=list)
    row_nos: list[int] = field(default_factory=list)

    def preview(self) -> list[dict[str, Any]]:
        return [out_row(self.kind, row) for row in self.rows[:PREVIEW_ROWS]]


# ---------- 1. 확장자, 크기, 읽히는지 ----------


def _is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _header_index(header: tuple[Any, ...]) -> dict[str, int]:
    """칸 이름 → 몇째 칸. 같은 이름이 또 있으면 앞의 것."""
    names: dict[str, int] = {}
    for index, value in enumerate(header):
        if value is not None:
            names.setdefault(str(value).strip(), index)
    return names


@dataclass
class _Sheet:
    """result 시트에서 읽은 것. rows는 빈 줄을 뺀 데이터 줄의 (행 번호, {몇째 칸: 값})이고 쓸 칸만 담는다."""

    header: tuple[Any, ...]
    rows: list[tuple[int, dict[int, Any]]]


def _read_sheet(content: bytes, kind: str) -> _Sheet | None:
    """result 시트. 시트가 없으면 None. 읽을 수 없으면 FILE_READ, 데이터 줄이 10,000줄을 넘으면 ROW_LIMIT.

    시트가 적어 둔 범위(dimension)는 믿지 않는다. 범위를 A1:XFD1048576으로 적은 작은 파일도
    실제 칸만 읽는다. 데이터 줄은 쓸 칸(헤더에서 찾은 원문의 칸)만 담는다.
    """
    try:
        book = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        try:
            if SHEET not in book.sheetnames:
                return None
            sheet = book[SHEET]
            sheet.reset_dimensions()
            header: tuple[Any, ...] = ()
            wanted: list[int] = []
            rows: list[tuple[int, dict[int, Any]]] = []
            for row_no, values in enumerate(sheet.iter_rows(values_only=True), 1):
                if row_no == 1:
                    header = tuple(values)
                    names = _header_index(header)
                    wanted = sorted({names[name] for name in COLUMNS[kind] if name in names})
                    continue
                if all(_is_blank(value) for value in values):
                    continue  # 빈 줄
                if len(rows) == MAX_ROWS:
                    raise _fail("ROW_LIMIT")  # 읽기를 멈춘다
                rows.append((row_no, {index: values[index] for index in wanted if index < len(values)}))
            return _Sheet(header, rows)
        finally:
            book.close()
    except FileRejected:
        raise
    except (zipfile.BadZipFile, KeyError, ValueError, TypeError, OSError, EOFError, IndexError, AttributeError):
        raise _fail("FILE_READ") from None
    except Exception:  # openpyxl이 깨진 파일에 던지는 오류는 여러 가지다
        raise _fail("FILE_READ") from None


# ---------- 칸 하나 읽기 ----------


def _round_second(value: datetime) -> datetime:
    """Excel 날짜는 실수라 마이크로초가 붙을 수 있다. 가까운 초로 맞춘다."""
    rounded = value.replace(microsecond=0)
    return rounded + timedelta(seconds=1) if value.microsecond >= 500_000 else rounded


def _parse_time(value: Any) -> datetime | str:
    if isinstance(value, datetime):
        return _round_second(value.replace(tzinfo=None))
    if isinstance(value, str) and _TIME.fullmatch(value):
        try:
            return datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
        except ValueError:
            pass
    return MSG_NOT_TIME


def _parse_decimal(value: Any) -> Decimal | str:
    if isinstance(value, bool):
        return MSG_NOT_NUMBER
    if isinstance(value, int):
        number = Decimal(value)
    elif isinstance(value, float):
        if not math.isfinite(value):
            return MSG_NOT_NUMBER
        number = Decimal(repr(value))  # 가장 짧은 십진 표기. 55.17은 55.17로
    elif isinstance(value, str) and _DECIMAL.fullmatch(value):
        try:
            number = Decimal(value)
        except InvalidOperation:
            return MSG_NOT_NUMBER
    else:
        return MSG_NOT_NUMBER
    try:
        too_fine = number != round(number, 8)
    except DecimalException:
        # 10^20 이상은 소수 여덟 자리로 맞출 수 없다(정밀도 28자리). 0~100 밖이므로 범위로 알린다.
        too_fine = False
    if too_fine:
        return MSG_PLACES
    if not 0 <= number <= 100:
        return MSG_RANGE
    return number


def _parse_count(value: Any) -> int | str:
    if isinstance(value, bool):
        return MSG_NOT_COUNT
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        value = int(value)
    if isinstance(value, str) and _COUNT.fullmatch(value):
        value = int(value)
    if isinstance(value, int) and 0 <= value <= _INT_MAX:
        return value
    return MSG_NOT_COUNT


def _parse_flag(value: Any) -> bool | str:
    if isinstance(value, bool):
        return MSG_NOT_FLAG
    if isinstance(value, (int, float)) and value in (0, 1):
        return value == 1
    if isinstance(value, str) and value in ("0", "1"):
        return value == "1"
    return MSG_NOT_FLAG


def _parse_text(kind: str, value: Any) -> str:
    if not isinstance(value, str):
        # 숫자로 바뀐 ID(원문 115행)
        raise ValueError(MSG_ID_REASON if kind == ID else MSG_NOT_TEXT)
    if kind in (ID, TEXT) and value != value.strip():
        # DB는 끝의 빈칸을 같은 글자로 보아 ID가 섞인다.
        raise ValueError(MSG_SPACES)
    if len(value) > _LENGTH[kind]:
        raise ValueError(f"{_LENGTH[kind]}자를 넘습니다")
    return value


def parse_cell(kind: str, value: Any) -> Any:
    """칸 하나의 값. 잘못됐으면 ValueError(이유)."""
    if kind in (ID, TEXT, NAME):
        return _parse_text(kind, value)
    parsed = {TIME: _parse_time, PCT: _parse_decimal, COUNT: _parse_count, FLAG: _parse_flag}[kind](value)
    if isinstance(parsed, str):
        raise ValueError(parsed)
    return parsed


# ---------- 검사 ----------


def _header(header: tuple[Any, ...], kind: str) -> dict[str, int]:
    """칸 이름 → 몇째 칸. 정한 칸 말고 다른 칸은 보지 않는다."""
    names = _header_index(header)
    missing = [name for name in COLUMNS[kind] if name not in names]
    if missing:
        message = ERRORS["HEADER_MISSING"].message.format(columns=", ".join(missing))
        raise FileRejected([Problem("HEADER_MISSING", message)])
    return names


def _check_kind(header: tuple[Any, ...], kind: str) -> None:
    """고른 종류의 열이 다 있지는 않고 다른 종류의 열은 모두 있으면 KIND_MISMATCH(설계.md 3.3절, Q-208).

    두 종류의 열이 모두 있는 헤더는 고른 종류로 받는다.
    """
    names = _header_index(header)
    other = KINDS[1 - KINDS.index(kind)]
    if all(name in names for name in COLUMNS[kind]) or not all(name in names for name in COLUMNS[other]):
        return
    raise _fail("KIND_MISMATCH", ERRORS["KIND_MISMATCH"].message.format(kind=KIND_NAMES[other]))


def _cells(values: dict[int, Any], index: int) -> Any:
    value = values.get(index)
    return None if _is_blank(value) else value


def _period(data: list[tuple[int, dict[str, Any]]]) -> tuple[datetime, datetime]:
    """4. 모든 줄이 같은 한 쌍이고 시작이 정각이며 길이가 12시간인지"""
    period: tuple[datetime, datetime] | None = None
    for row_no, cells in data:
        times = []
        for name in ("period_start", "period_end"):
            value = cells[name]
            if value is None:
                raise _fail("PERIOD_INVALID", MSG_PERIOD_BLANK, row_no, name)
            parsed = _parse_time(value)
            if not isinstance(parsed, datetime):
                raise _fail("PERIOD_INVALID", MSG_PERIOD, row_no, name)
            times.append(parsed)
        start, end = times
        if period is None:
            if start.minute or start.second:
                raise _fail("PERIOD_INVALID", MSG_PERIOD, row_no, "period_start")
            period = (start, end)
        elif start != period[0]:  # 첫 데이터 줄과 견준다
            raise _fail("PERIOD_INVALID", MSG_PERIOD_OTHER, row_no, "period_start")
        elif end != period[1]:
            raise _fail("PERIOD_INVALID", MSG_PERIOD_OTHER, row_no, "period_end")
    assert period is not None
    if period[1] - period[0] != timedelta(hours=PERIOD_HOURS):
        raise _fail("PERIOD_LENGTH")
    return period


def _check_row(
    kind: str, row_no: int, cells: dict[str, Any], period: tuple[datetime, datetime], bin_ids: set[str] | None
) -> tuple[dict[str, Any], list[Problem]]:
    """6. 줄 하나. 기간은 4에서 봤다."""
    problems: list[Problem] = []
    values: dict[str, Any] = {"period_start": period[0], "period_end": period[1]}
    bad: set[str] = set()
    for name, (column_kind, required) in COLUMNS[kind].items():
        if name in values:
            continue
        value = cells[name]
        if value is None:
            values[name] = None
            if required:
                problems.append(Problem("ROW_INVALID", MSG_REQUIRED, row_no, name))
                bad.add(name)
            continue
        try:
            values[name] = parse_cell(column_kind, value)
        except ValueError as error:
            problems.append(Problem("ROW_INVALID", str(error), row_no, name))
            values[name] = None
            bad.add(name)

    if bin_ids is not None and "bin_id" not in bad and values["bin_id"] not in bin_ids:
        problems.append(Problem("UNKNOWN_BIN", MSG_UNKNOWN_BIN, row_no, "bin_id"))
    if kind == "bin_latest":
        together = ("measured_at", "fill_pct", "is_over_threshold")
        if not bad & set(together):
            present = [values[name] is not None for name in together]
            if any(present) and not all(present):  # 열은 첫 빈 칸(Q-227)
                column = together[present.index(False)]
                problems.append(Problem("ROW_INVALID", MSG_TOGETHER_REASON, row_no, column))
            elif all(present) and "threshold_pct" not in bad:
                # 초과는 적재율 > 기준. 같으면 초과가 아니다(요구사항 1.2절).
                if values["is_over_threshold"] != (values["fill_pct"] > values["threshold_pct"]):
                    problems.append(Problem("ROW_INVALID", MSG_MISMATCH, row_no, "is_over_threshold"))
        problems.extend(_time_order(row_no, values, bad, period[1]))
    else:
        hour = values["hour_start"]
        if "hour_start" not in bad:
            # 기간 밖이 앞선다. 기간 밖이면서 정시도 아니면 기간 밖 문구 하나(Q-229)
            if not period[0] <= hour < period[1]:
                problems.append(Problem("HOUR_INVALID", MSG_HOUR_OUTSIDE, row_no, "hour_start"))
            elif hour.minute or hour.second:
                problems.append(Problem("HOUR_INVALID", MSG_HOUR_NOT_ON_HOUR_REASON, row_no, "hour_start"))
        if not bad & {"measurement_count", "over_count"}:
            count = values["measurement_count"]
            if values["over_count"] > count:
                problems.append(Problem("ROW_INVALID", MSG_MISMATCH, row_no, "over_count"))
            if "avg_fill_pct" not in bad and (count == 0) != (values["avg_fill_pct"] is None):
                problems.append(Problem("ROW_INVALID", MSG_AVG, row_no, "avg_fill_pct"))
    return values, problems


def _time_order(row_no: int, values: dict[str, Any], bad: set[str], period_end: datetime) -> list[Problem]:
    """최신 상태의 시각 순서: 최근 수거 < 측정 < 기간 끝, 최근 수거 < 기간 끝(Q-182).

    같은 초도 어긴 것이다. 빈 칸(미확인의 측정, 수거 이력 없음)이나 이미 틀린 칸이 낀 비교는 건너뛴다.
    칸은 어긴 시각 칸이다. 앞의 두 비교는 measured_at, 셋째는 last_collected_at.
    """
    measured = None if "measured_at" in bad else values["measured_at"]
    collected = None if "last_collected_at" in bad else values["last_collected_at"]
    problems: list[Problem] = []
    if measured is not None and (
        (collected is not None and not collected < measured) or not measured < period_end
    ):
        problems.append(Problem("ROW_INVALID", MSG_TIME_ORDER, row_no, "measured_at"))
    if collected is not None and not collected < period_end:
        problems.append(Problem("ROW_INVALID", MSG_TIME_ORDER, row_no, "last_collected_at"))
    return problems


def check_file(
    file_name: str, size: int, content: bytes, kind: str, pin: str, bin_ids: set[str] | None
) -> ResultSheet:
    """검사 1~6. 걸리면 FileRejected. bin_ids는 DB의 원본 수거함 ID다.

    None이면 5번과 등록된 수거함 검사를 건너뛴다(이미 통과해 저장한 파일을 다시 읽을 때).
    """
    # 1. 확장자 → 크기 → 읽히는지
    if not file_name.lower().endswith(".xlsx"):
        raise _fail("FILE_TYPE")
    if size > MAX_BYTES:
        raise _fail("FILE_TOO_LARGE")
    read = _read_sheet(content, kind)  # 데이터 줄이 10,000줄을 넘으면 여기서 ROW_LIMIT(Q-177)
    # 2. 고른 종류와 Pin
    if pin != kind:
        raise _fail("PIN_MISMATCH")
    # 3. 시트, 종류가 다른 파일, 헤더, 데이터 줄
    if read is None:
        raise _fail("SHEET_MISSING")
    _check_kind(read.header, kind)
    names = _header(read.header, kind)
    data = [
        (row_no, {name: _cells(values, names[name]) for name in COLUMNS[kind]}) for row_no, values in read.rows
    ]
    if not data:
        raise FileRejected([Problem("EMPTY_FILE", ERRORS["EMPTY_FILE"].message, None, "file")])
    # 4. 기간
    period = _period(data)
    # 5. 원본 수거함
    if bin_ids is not None and not bin_ids:
        raise _fail("MASTER_EMPTY")
    # 6. 줄마다. 모든 줄을 본다.
    sheet = ResultSheet(kind, *period)
    problems: list[Problem] = []
    first_rows: dict[tuple[Any, ...], int] = {}  # 키 → 그 키가 처음 나온 줄
    key_names = KEYS[kind]
    for row_no, cells in data:
        values, row_problems = _check_row(kind, row_no, cells, period, bin_ids)
        key = tuple(values[name] for name in key_names)
        if None not in key:
            if key in first_rows:  # 세 줄 이상 겹쳐도 모두 처음 줄을 가리킨다(Q-229)
                reason = MSG_DUPLICATE_KEY_REASON.format(first=first_rows[key])
                row_problems.append(Problem("ROW_INVALID", reason, row_no, key_names[-1]))
            else:
                first_rows[key] = row_no
        problems.extend(row_problems)
        sheet.rows.append(values)
        sheet.row_nos.append(row_no)
    if problems:
        raise FileRejected(problems)
    return sheet


def warnings(sheet: ResultSheet, bin_ids: set[str]) -> dict[str, Any]:
    """7. 알리기만 한다(Q-35). 최신 상태는 빠진 수거함, 시간대는 빠진 줄 수(수거함 수 × 12 − 줄 수)."""
    if sheet.kind == "bin_latest":
        found = {row["bin_id"] for row in sheet.rows}
        return {"missing_bins": sorted(bin_ids - found), "missing_hour_rows": None}
    return {"missing_bins": [], "missing_hour_rows": max(len(bin_ids) * PERIOD_HOURS - len(sheet.rows), 0)}


_CONFLICT_COLUMNS = ("zone_id", "zone_name", "bin_name")  # 두 파일에서 견주는 열과 그 차례


def check_pair(latest: ResultSheet, hourly: ResultSheet, new_kind: str, new_name: str) -> None:
    """8. 두 파일이 모이면: 기간이 같은지, 두 파일에 모두 있는 수거함의 이름·구역이 같은지(Q-36)."""
    new = latest if new_kind == "bin_latest" else hourly
    other = hourly if new is latest else latest
    if new.period_start != other.period_start or new.period_end != other.period_end:
        column = "period_start" if new.period_start != other.period_start else "period_end"
        row = new.row_nos[0]
        base = ERRORS["PERIOD_MISMATCH"].message
        raise FileRejected(
            [Problem("PERIOD_MISMATCH", base, row, column)], message=f"{base} ({new_name} {row}행 {column})"
        )
    names = {row["bin_id"]: row for row in latest.rows}
    problems = []
    for row in hourly.rows:
        first = names.get(row["bin_id"])
        if first is None:
            continue
        # “다른 곳”은 (수거함, 열) 하나다. 한 수거함에서 다른 열이 여럿이면 열마다 한 줄(재점검 E5-17)
        for column in _CONFLICT_COLUMNS:
            if row[column] != first[column]:
                # B001, zone_name (최신 상태 PZ001 / 시간대 PZ002) (설계.md 3.3절 검사 8)
                latest_value, hourly_value = str(first[column]), str(row[column])
                detail = (
                    f"{row['bin_id']}, {column} ({KIND_NAMES['bin_latest']} {latest_value}"
                    f" / {KIND_NAMES['bin_hourly']} {hourly_value})"
                )
                reason = ERRORS["FILE_CONFLICT"].message.format(detail=detail)
                problems.append(
                    Problem("FILE_CONFLICT", reason, None, column, row["bin_id"], latest_value, hourly_value)
                )
    if problems:
        # 시간대 파일에는 한 수거함이 여러 줄이다. 같은 수거함·열·두 값의 되풀이는 한 줄로 둔다
        unique = list(dict.fromkeys(problems))
        # 수거함은 처음 나온 차례, 한 수거함 안에서는 열 차례(zone_id, zone_name, bin_name)
        bin_order = {bin_id: number for number, bin_id in enumerate(dict.fromkeys(p.bin_id for p in unique))}
        unique.sort(key=lambda p: (bin_order[p.bin_id], _CONFLICT_COLUMNS.index(p.column)))
        raise FileRejected(unique)


# ---------- 내보내기 ----------


def _out_value(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, Decimal):
        text = format(value, "f")
        return text.rstrip("0").rstrip(".") if "." in text else text
    return value


def out_row(kind: str, row: Any) -> dict[str, Any]:
    """원문의 칸 이름과 순서. 소수는 반올림하지 않은 글자(Q-139), 초과 여부는 0·1."""
    get = row.get if isinstance(row, dict) else lambda name: getattr(row, name)
    return {name: _out_value(get(name)) for name in COLUMNS[kind]}


def same_rows(kind: str, new: list[dict[str, Any]], old: list[Any]) -> bool:
    """줄 수, 키, 값이 모두 같은지. 숫자는 값으로 보고 줄 순서는 보지 않는다(설계.md 3.3절)."""
    if len(new) != len(old):
        return False
    names = list(COLUMNS[kind])
    keys = KEYS[kind]

    def table(rows: list[Any], get) -> dict[tuple[Any, ...], tuple[Any, ...]]:
        return {tuple(get(row, k) for k in keys): tuple(get(row, n) for n in names) for row in rows}

    return table(new, lambda row, name: row[name]) == table(old, getattr)
