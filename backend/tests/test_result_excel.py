"""결과 Excel 검사(설계.md 3.3절 검사 순서, Q-129, S-07). DB를 쓰지 않는다."""

import io
import re
import time
import zipfile
from datetime import datetime
from decimal import Decimal

import pytest
from openpyxl.worksheet._read_only import ReadOnlyWorksheet

from app.services import result_excel as rx
from app.services.result_excel import FileRejected
from tests.xlsx_tools import (
    SAMPLE_DIR, SYNCBOX_DIR, csv_to_xlsx, hourly_line, hourly_rows, latest_line, many_rows, master_bin_ids, read_csv, xlsx,
)  # fmt: skip

BINS = {"B001", "B002"}
# 요구사항 6절의 글자 그대로(Q-227·229)
TOGETHER = "측정 시각·적재율·초과 여부는 함께 채우거나 함께 비워야 합니다"
OUTSIDE = "시간대가 기간 밖입니다"
NOT_ON_HOUR = "시간대는 정시여야 합니다"


def check(content: bytes, kind: str = "bin_latest", pin: str | None = None, name: str = "a.xlsx", bins=BINS):
    return rx.check_file(name, len(content), content, kind, pin or kind, bins)


def rejected(content: bytes, **options) -> FileRejected:
    with pytest.raises(FileRejected) as caught:
        check(content, **options)
    return caught.value


def problems(error: FileRejected) -> list[tuple]:
    return [(p.code, p.row, p.column, p.reason) for p in error.problems]


# ---------- 진짜 파일 ----------


def same_as_csv(kind: str, sheet: rx.ResultSheet) -> None:
    lines = read_csv(SYNCBOX_DIR / f"{kind}.csv")
    assert len(sheet.rows) == len(lines)
    for row, line in zip(sheet.rows, lines, strict=True):
        out = rx.out_row(kind, row)
        for name, text in line.items():
            got = out[name]
            if got is None:
                assert text == "", name
            elif name in ("fill_pct", "threshold_pct", "avg_fill_pct"):
                assert Decimal(got) == Decimal(text), name
            else:
                assert str(got) == text, name


@pytest.mark.skipif(not (SAMPLE_DIR / "master.csv").is_file(), reason="원본 폴더가 없음")
@pytest.mark.parametrize("kind", rx.KINDS)
def test_Numbers로_만든_11월28일_파일이_통과한다(kind):
    content = (SYNCBOX_DIR / f"{kind}.xlsx").read_bytes()
    bins = master_bin_ids()
    sheet = check(content, kind=kind, name=f"{kind}.xlsx", bins=bins)
    assert (sheet.period_start, sheet.period_end) == (datetime(2026, 11, 28), datetime(2026, 11, 28, 12))
    assert sheet.row_nos[0] == 2
    same_as_csv(kind, sheet)
    expected = {"missing_bins": [], "missing_hour_rows": None if kind == "bin_latest" else 0}
    assert rx.warnings(sheet, bins) == expected
    assert len(sheet.preview()) == 10


@pytest.mark.skipif(not (SAMPLE_DIR / "master.csv").is_file(), reason="원본 폴더가 없음")
@pytest.mark.parametrize("kind", rx.KINDS)
@pytest.mark.parametrize("numbers_as_text", [True, False], ids=["숫자가_글자", "숫자가_Excel_숫자"])
def test_Q129_숫자_칸은_글자도_Excel_숫자도_받는다(kind, numbers_as_text):
    sheet = check(csv_to_xlsx(kind, numbers_as_text), kind=kind, bins=master_bin_ids())
    same_as_csv(kind, sheet)


def test_미리보기는_반올림하지_않은_글자다():
    sheet = check(xlsx([latest_line(fill=55.123456, limit=80.0), latest_line("B002", fill="9.5", limit="9.25", over=1)]))
    first, second = sheet.preview()
    assert (first["fill_pct"], first["threshold_pct"], first["is_over_threshold"]) == ("55.123456", "80", 0)
    assert (second["fill_pct"], second["threshold_pct"], second["is_over_threshold"]) == ("9.5", "9.25", 1)
    assert first["last_collected_at"] is None and first["measured_at"] == "2026-11-28 01:00:00"


def test_Excel_날짜도_받고_가까운_초로_맞춘다():
    at = datetime(2026, 11, 28, 1, 2, 3, 600_000)
    sheet = check(xlsx([latest_line(measured_at=at, period_start=datetime(2026, 11, 28))]))
    assert sheet.rows[0]["measured_at"] == datetime(2026, 11, 28, 1, 2, 4)


def test_빈_줄은_건너뛰고_행_번호는_Excel의_번호다():
    content = xlsx([latest_line(), [None] * 12, latest_line(bin_id=5)])
    error = rejected(content)
    assert problems(error) == [("ROW_INVALID", 4, "bin_id", "ID는 텍스트로 다시 가져오세요")]
    assert error.message == "4행 bin_id: ID는 텍스트로 다시 가져오세요"


# ---------- 앞에서 걸리면 뒤는 보지 않는다 ----------


def test_1_확장자_크기_읽히는지():
    good = xlsx([latest_line()])
    assert rejected(good, name="a.xls").code == "FILE_TYPE"
    assert rejected(good, name="a.csv", pin="bin_hourly").code == "FILE_TYPE"
    assert check(good, name="A.XLSX").rows
    with pytest.raises(FileRejected) as caught:
        rx.check_file("a.xlsx", rx.MAX_BYTES + 1, good, "bin_latest", "bin_latest", BINS)
    assert caught.value.code == "FILE_TOO_LARGE"
    assert rx.check_file("a.xlsx", rx.MAX_BYTES, good, "bin_latest", "bin_latest", BINS).rows
    assert rejected(b"not excel").code == "FILE_READ"
    assert rejected(good[: len(good) // 2]).code == "FILE_READ"
    assert rejected(b"").code == "FILE_READ"


def test_Q229_깨진_파일의_문구는_다음_할_일을_말한다():
    error = rejected(b"not excel")
    assert error.message == "파일을 읽을 수 없습니다. Excel이나 Numbers에서 xlsx로 다시 저장해 올려 주세요"
    assert problems(error) == [("FILE_READ", None, None, error.message)]


def test_2_Pin():
    error = rejected(xlsx([latest_line()]), pin="bin_hourly")
    assert (error.code, error.message) == ("PIN_MISMATCH", "고른 결과 종류와 Pin이 맞지 않습니다")
    # 시트가 없어도 Pin이 먼저다
    assert rejected(xlsx([], sheet="Sheet1"), pin="bin_hourly").code == "PIN_MISMATCH"


def test_3_시트_헤더_데이터_줄():
    assert rejected(xlsx([latest_line()], sheet="Result")).code == "SHEET_MISSING"
    assert rejected(xlsx([latest_line()], sheet="result - 표 1")).code == "SHEET_MISSING"
    head = [name for name in rx.COLUMNS["bin_latest"] if name not in ("bin_id", "fill_pct")]
    error = rejected(xlsx([], head=head))
    assert (error.code, error.message) == ("HEADER_MISSING", "필요한 열이 없습니다: bin_id, fill_pct")
    # 헤더의 앞뒤 빈칸과 칸 순서, 다른 칸은 보지 않는다
    head = [" is_over_threshold ", "메모", *list(rx.COLUMNS["bin_latest"])[:-1]]
    line = latest_line()
    assert check(xlsx([[line[-1], "아무거나", *line[:-1]]], head=head)).rows[0]["bin_id"] == "B001"
    error = rejected(xlsx([[None] * 12, []]))
    assert (error.code, error.problems[0].column) == ("EMPTY_FILE", "file")


@pytest.mark.parametrize(
    ("chosen", "other", "message"),
    [
        ("bin_latest", "bin_hourly", "고른 결과 종류와 다른 파일입니다(시간대 파일로 보입니다)"),
        ("bin_hourly", "bin_latest", "고른 결과 종류와 다른 파일입니다(최신 상태 파일로 보입니다)"),
    ],
)
def test_3_종류가_다른_파일은_KIND_MISMATCH(chosen, other, message):
    """Q-208: result 시트 다음, 헤더 검사 앞. 파일 하나로 끝나는 오류라 줄 목록이 없다."""
    lines = hourly_rows() if other == "bin_hourly" else [latest_line()]
    error = rejected(xlsx(lines, kind=other), kind=chosen)
    assert (error.code, error.message) == ("KIND_MISMATCH", message)
    assert problems(error) == [("KIND_MISMATCH", None, None, message)]
    # 시트가 없으면 SHEET_MISSING이 먼저다
    assert rejected(xlsx(lines, kind=other, sheet="Result"), kind=chosen).code == "SHEET_MISSING"
    # Pin이 고른 종류와 다르면 PIN_MISMATCH가 먼저다
    assert rejected(xlsx(lines, kind=other), kind=chosen, pin=other).code == "PIN_MISMATCH"


def test_3_종류가_다른_파일이_아니면_HEADER_MISSING():
    # 다른 종류의 열이 하나라도 빠지면 KIND_MISMATCH가 아니다
    head = [name for name in rx.COLUMNS["bin_hourly"] if name != "avg_fill_pct"]
    assert rejected(xlsx([], head=head)).code == "HEADER_MISSING"
    # 두 종류의 열이 모두 있으면 고른 종류로 받는다
    both = list(dict.fromkeys([*rx.COLUMNS["bin_latest"], *rx.COLUMNS["bin_hourly"]]))
    line = dict(zip(rx.COLUMNS["bin_latest"], latest_line()))
    hour = dict(zip(rx.COLUMNS["bin_hourly"], hourly_line()))
    row = [line.get(name, hour.get(name)) for name in both]
    assert check(xlsx([row], head=both)).rows[0]["bin_id"] == "B001"


def test_4_기간_줄_문구():
    """Q-208: 빈칸, 첫 데이터 줄과 다름, 그 밖"""
    error = rejected(xlsx([latest_line(), latest_line("B002", period_end=None)]))
    assert (error.code, error.problems[0].row, error.problems[0].column) == ("PERIOD_INVALID", 3, "period_end")
    assert error.message == "3행: 기간이 비었습니다"
    assert rejected(xlsx([latest_line(period_start="  ")])).message == "2행: 기간이 비었습니다"
    error = rejected(xlsx([latest_line(), latest_line("B002", period_end="2026-11-29 00:00:00")]))
    assert (error.message, error.problems[0].column) == ("3행: 다른 줄과 기간이 다릅니다", "period_end")
    assert rejected(xlsx([latest_line(period_start="2026-11-28")])).message == "2행: 기간이 올바르지 않습니다"
    error = rejected(xlsx([latest_line(period_start="2026-11-28 00:30:00", period_end="2026-11-28 12:30:00")]))
    assert error.message == "2행: 기간이 올바르지 않습니다"  # 시작이 정각이 아님
    # 앞 줄과 같아도 시각이 아닌 값은 그 밖의 문구다
    error = rejected(xlsx([latest_line(), latest_line("B002", period_start="아무거나")]))
    assert error.message == "3행: 기간이 올바르지 않습니다"


def test_4_기간():
    error = rejected(xlsx([latest_line(), latest_line("B002", period_start="2026-11-28 12:00:00")]))
    assert (error.code, error.problems[0].row, error.problems[0].column) == ("PERIOD_INVALID", 3, "period_start")
    assert error.message == "3행: 다른 줄과 기간이 다릅니다"  # 첫 데이터 줄과 견줌(Q-208)
    error = rejected(xlsx([latest_line(), latest_line("B002", period_end="2026-11-29 00:00:00")]))
    assert (error.code, error.problems[0].column) == ("PERIOD_INVALID", "period_end")
    assert rejected(xlsx([latest_line(period_start=None)])).code == "PERIOD_INVALID"
    assert rejected(xlsx([latest_line(period_start="2026-11-28")])).code == "PERIOD_INVALID"
    error = rejected(xlsx([latest_line(period_start="2026-11-28 00:30:00", period_end="2026-11-28 12:30:00")]))
    assert error.code == "PERIOD_INVALID"
    error = rejected(xlsx([latest_line(period_end="2026-11-29 00:00:00")]))
    assert (error.code, error.message) == ("PERIOD_LENGTH", "기간은 12시간이어야 합니다")
    # 기간이 틀리면 줄 검사는 하지 않는다
    assert problems(rejected(xlsx([latest_line(bin_id=1, period_end="2026-11-29 00:00:00")])))[0][0] == "PERIOD_LENGTH"


def test_5_원본이_비었으면():
    error = rejected(xlsx([latest_line()]), bins=set())
    assert (error.code, error.message) == ("MASTER_EMPTY", "원본을 먼저 넣어 주세요")
    # 다시 읽을 때(None)는 원본을 보지 않는다
    assert check(xlsx([latest_line("B999")]), bins=None).rows[0]["bin_id"] == "B999"


# ---------- 6. 줄마다: 모든 줄을 본다 ----------


@pytest.mark.parametrize(
    ("values", "column", "reason"),
    [
        ({"zone_id": 1001}, "zone_id", "ID는 텍스트로 다시 가져오세요"),
        ({"bin_id": 1.0}, "bin_id", "ID는 텍스트로 다시 가져오세요"),
        ({"bin_name": 7}, "bin_name", "글자여야 합니다"),
        ({"bin_id": " B001"}, "bin_id", "앞뒤에 빈칸이 있습니다"),
        ({"zone_name": None}, "zone_name", "필수값이 비었습니다"),
        ({"threshold_pct": "  "}, "threshold_pct", "필수값이 비었습니다"),
        ({"fill_pct": "55%"}, "fill_pct", "숫자가 아닙니다"),
        ({"fill_pct": " 55"}, "fill_pct", "숫자가 아닙니다"),
        ({"fill_pct": "1,000"}, "fill_pct", "숫자가 아닙니다"),
        ({"fill_pct": True}, "fill_pct", "숫자가 아닙니다"),
        ({"fill_pct": "100.5", "is_over_threshold": "1"}, "fill_pct", "0~100이 아닙니다"),
        ({"threshold_pct": "-5"}, "threshold_pct", "0~100이 아닙니다"),
        ({"fill_pct": "1.123456789"}, "fill_pct", "소수 여덟 자리를 넘습니다"),
        # 반올림할 수 없는 큰 수(10^20 이상)도 값 오류다. 500이 아니다(관문 ② 지적 2).
        ({"fill_pct": "123456789012345678901234567890", "is_over_threshold": "1"}, "fill_pct", "0~100이 아닙니다"),
        ({"fill_pct": "123456789012345678901234567890.123456789"}, "fill_pct", "0~100이 아닙니다"),
        ({"threshold_pct": 1e300}, "threshold_pct", "0~100이 아닙니다"),
        ({"threshold_pct": 10**30}, "threshold_pct", "0~100이 아닙니다"),
        ({"is_over_threshold": "Y"}, "is_over_threshold", "0이나 1이 아닙니다"),
        ({"is_over_threshold": True}, "is_over_threshold", "0이나 1이 아닙니다"),
        ({"measured_at": "2026/11/28 01:00:00"}, "measured_at", "YYYY-MM-DD HH:mm:ss 형식이 아닙니다"),
        ({"measured_at": "2026-02-30 01:00:00"}, "measured_at", "YYYY-MM-DD HH:mm:ss 형식이 아닙니다"),
        ({"bin_type": "가" * 51}, "bin_type", "50자를 넘습니다"),
        # 세 칸 가운데 일부만 빔(Q-227). 열은 measured_at·fill_pct·is_over_threshold 차례로 첫 빈 칸
        ({"fill_pct": None}, "fill_pct", TOGETHER),
        ({"measured_at": None}, "measured_at", TOGETHER),
        ({"is_over_threshold": None}, "is_over_threshold", TOGETHER),
        ({"fill_pct": None, "is_over_threshold": None}, "fill_pct", TOGETHER),
        ({"measured_at": None, "is_over_threshold": None}, "measured_at", TOGETHER),
        ({"is_over_threshold": "1"}, "is_over_threshold", "값이 서로 맞지 않습니다"),
        ({"fill_pct": "80", "is_over_threshold": "1"}, "is_over_threshold", "값이 서로 맞지 않습니다"),
    ],
)
def test_최신_상태의_잘못된_칸(values, column, reason):
    error = rejected(xlsx([latest_line(), latest_line(**{"bin_id": "B002", **values})]))
    assert problems(error) == [("ROW_INVALID", 3, column, reason)]
    assert error.message == f"3행 {column}: {reason}"


ORDER = "측정 시각은 최근 수거 뒤, 기간 끝 전이어야 합니다"


@pytest.mark.parametrize(
    ("measured", "collected", "columns"),
    [
        ("2026-11-28 01:00:00", "2026-11-28 01:00:00", ["measured_at"]),  # 측정 = 수거 같은 초
        ("2026-11-28 01:00:00", "2026-11-28 01:00:01", ["measured_at"]),  # 측정이 수거보다 앞섬
        ("2026-11-28 12:00:00", None, ["measured_at"]),  # 측정 = 기간 끝
        ("2026-11-28 12:00:01", "2026-11-27 20:00:00", ["measured_at"]),  # 측정이 기간 끝 뒤
        (None, "2026-11-28 12:00:00", ["last_collected_at"]),  # 수거 = 기간 끝(미확인 측정)
        ("2026-11-28 11:00:00", "2026-11-28 12:00:00", ["measured_at", "last_collected_at"]),  # 수거 = 기간 끝
    ],
)
def test_Q182_최신_상태의_시각_순서가_틀리면(measured, collected, columns):
    fill = None if measured is None else "55.17"
    over = None if measured is None else "0"
    line = latest_line("B002", fill=fill, over=over, measured_at=measured, last_collected_at=collected)
    error = rejected(xlsx([latest_line(), line]))
    assert problems(error) == [("ROW_INVALID", 3, column, ORDER) for column in columns]
    assert error.message == f"3행 {columns[0]}: {ORDER}"


@pytest.mark.parametrize(
    ("measured", "collected"),
    [
        ("2026-11-28 01:00:00", "2026-11-28 00:59:59"),  # 정상: 수거 < 측정 < 기간 끝
        ("2026-11-28 11:59:59", "2026-11-27 23:00:00"),  # 기간 앞의 수거도 됨
        ("2026-11-28 01:00:00", None),  # 수거 이력 없음은 건너뜀
        (None, "2026-11-28 11:59:59"),  # 미확인(측정 없음)은 건너뜀
        (None, None),
    ],
)
def test_Q182_빈_칸이_낀_비교는_건너뛰고_바른_순서는_통과한다(measured, collected):
    fill = None if measured is None else "55.17"
    over = None if measured is None else "0"
    line = latest_line("B002", fill=fill, over=over, measured_at=measured, last_collected_at=collected)
    sheet = check(xlsx([latest_line(), line]))
    assert len(sheet.rows) == 2


def test_Q182_시각_칸이_이미_틀렸으면_순서는_보지_않는다():
    line = latest_line("B002", measured_at="2026/11/28 13:00:00", last_collected_at="2026-11-28 12:00:00")
    error = rejected(xlsx([latest_line(), line]))
    assert problems(error) == [
        ("ROW_INVALID", 3, "measured_at", "YYYY-MM-DD HH:mm:ss 형식이 아닙니다"),
        ("ROW_INVALID", 3, "last_collected_at", ORDER),
    ]


REAL_DIRS = ("2026-11-28", "2026-11-29", "2026-11-30", "2026-11-30갱신")


@pytest.mark.skipif(not (SAMPLE_DIR / "master.csv").is_file(), reason="원본 폴더가 없음")
@pytest.mark.parametrize("folder", REAL_DIRS)
def test_Q182_실제_제출_파일_4묶음이_검사를_통과한다(folder):
    bins = master_bin_ids()
    sheets = {}
    for kind in rx.KINDS:
        path = SYNCBOX_DIR.parent / folder / f"{kind}.xlsx"
        content = path.read_bytes()
        sheets[kind] = check(content, kind=kind, name=path.name, bins=bins)  # 오류가 하나라도 있으면 FileRejected
    rx.check_pair(sheets["bin_latest"], sheets["bin_hourly"], "bin_hourly", "bin_hourly.xlsx")
    assert sheets["bin_latest"].period_start == sheets["bin_hourly"].period_start


def test_최신_상태의_바른_값():
    lines = [
        latest_line(fill="80.00000001", over=1.0),  # 기준보다 조금 크면 초과
        latest_line("B002", fill=None, over=None),  # 잰 값이 없으면 셋 다 빔
    ]
    sheet = check(xlsx(lines))
    assert sheet.rows[0]["is_over_threshold"] is True
    assert sheet.rows[1]["fill_pct"] is None and sheet.rows[1]["is_over_threshold"] is None


@pytest.mark.parametrize(
    ("values", "code", "column", "reason"),
    [
        # 시간대 오류는 이유로 나눈다. 기간 밖이면서 정시도 아니면 기간 밖 하나(Q-229)
        ({"hour": 0, "hour_start": "2026-11-28 00:30:00"}, "HOUR_INVALID", "hour_start", NOT_ON_HOUR),
        ({"hour": 0, "hour_start": "2026-11-28 11:59:59"}, "HOUR_INVALID", "hour_start", NOT_ON_HOUR),
        ({"hour": 0, "hour_start": "2026-11-28 04:00:01"}, "HOUR_INVALID", "hour_start", NOT_ON_HOUR),
        ({"hour": 0, "hour_start": "2026-11-28 12:00:00"}, "HOUR_INVALID", "hour_start", OUTSIDE),
        ({"hour": 0, "hour_start": "2026-11-27 23:00:00"}, "HOUR_INVALID", "hour_start", OUTSIDE),
        ({"hour": 0, "hour_start": "2026-11-28 13:30:00"}, "HOUR_INVALID", "hour_start", OUTSIDE),
        ({"hour": 0, "hour_start": "2026-11-27 23:59:59"}, "HOUR_INVALID", "hour_start", OUTSIDE),
        ({"count": "1,000"}, "ROW_INVALID", "measurement_count", "0 이상의 정수가 아닙니다"),
        ({"count": "-1"}, "ROW_INVALID", "measurement_count", "0 이상의 정수가 아닙니다"),
        ({"count": 1.5}, "ROW_INVALID", "measurement_count", "0 이상의 정수가 아닙니다"),
        ({"count": "1", "over": "2", "avg": "90"}, "ROW_INVALID", "over_count", "값이 서로 맞지 않습니다"),
        ({"count": "0", "avg": "50"}, "ROW_INVALID", "avg_fill_pct", "측정 건수와 맞지 않습니다"),
        ({"count": "2", "over": "0", "avg": None}, "ROW_INVALID", "avg_fill_pct", "측정 건수와 맞지 않습니다"),
        ({"bin_id": "B999"}, "UNKNOWN_BIN", "bin_id", "등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요"),
    ],
)
def test_시간대의_잘못된_칸(values, code, column, reason):
    hour = values.pop("hour", 5)
    error = rejected(xlsx([hourly_line(), hourly_line(**{"bin_id": "B002", "hour": hour, **values})], kind="bin_hourly"), kind="bin_hourly")
    assert problems(error) == [(code, 3, column, reason)]
    # HOUR_INVALID는 열 없이 “(행): 이유”(요구사항 6절)
    expected = f"3행: {reason}" if code == "HOUR_INVALID" else f"3행 {column}: {reason}"
    assert error.message == expected


def test_키가_겹치면_처음_나온_줄을_말한다():
    error = rejected(xlsx([latest_line(), latest_line()]))
    assert problems(error) == [("ROW_INVALID", 3, "bin_id", "결과 키가 겹칩니다(2행과 같음)")]
    assert error.message == "3행 bin_id: 결과 키가 겹칩니다(2행과 같음)"
    error = rejected(xlsx([hourly_line(), hourly_line(count=1.0, over=0, avg=50)], kind="bin_hourly"), kind="bin_hourly")
    assert problems(error) == [("ROW_INVALID", 3, "hour_start", "결과 키가 겹칩니다(2행과 같음)")]


def test_Q229_키가_세_줄_이상_겹쳐도_모두_처음_줄을_가리킨다():
    lines = [latest_line(), latest_line("B002"), latest_line(), latest_line("B002"), latest_line()]
    error = rejected(xlsx(lines))
    assert problems(error) == [
        ("ROW_INVALID", 4, "bin_id", "결과 키가 겹칩니다(2행과 같음)"),
        ("ROW_INVALID", 5, "bin_id", "결과 키가 겹칩니다(3행과 같음)"),
        ("ROW_INVALID", 6, "bin_id", "결과 키가 겹칩니다(2행과 같음)"),
    ]


def test_S07_모든_줄의_오류를_모은다():
    lines = [latest_line(bin_id=1), latest_line("B002", fill="55%", zone_id=2), latest_line("B999")]
    error = rejected(xlsx(lines))
    assert problems(error) == [
        ("ROW_INVALID", 2, "bin_id", "ID는 텍스트로 다시 가져오세요"),
        ("ROW_INVALID", 3, "zone_id", "ID는 텍스트로 다시 가져오세요"),
        ("ROW_INVALID", 3, "fill_pct", "숫자가 아닙니다"),
        ("UNKNOWN_BIN", 4, "bin_id", "등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요"),
    ]


# ---------- 7. 알림, 8. 두 파일 ----------


def test_빠진_수거함과_빠진_시간대_줄은_알리기만_한다():
    bins = {"B001", "B002", "B003"}
    latest = check(xlsx([latest_line()]), bins=bins)
    assert rx.warnings(latest, bins) == {"missing_bins": ["B002", "B003"], "missing_hour_rows": None}
    hourly = check(xlsx(hourly_rows(("B001",))[:5], kind="bin_hourly"), kind="bin_hourly", bins=bins)
    assert rx.warnings(hourly, bins) == {"missing_bins": [], "missing_hour_rows": 3 * 12 - 5}


def test_두_파일의_기간이_다르면():
    latest = check(xlsx([latest_line()]))
    hourly = rx.ResultSheet("bin_hourly", datetime(2026, 11, 28, 12), datetime(2026, 11, 29), [], [2])
    with pytest.raises(FileRejected) as caught:
        rx.check_pair(latest, hourly, "bin_hourly", "h.xlsx")
    error = caught.value
    assert (error.code, error.problems[0].row, error.problems[0].column) == ("PERIOD_MISMATCH", 2, "period_start")
    assert error.message == "두 파일의 기간이 다릅니다 (h.xlsx 2행 period_start)"


def test_두_파일의_이름이나_구역이_다르면():
    latest = check(xlsx([latest_line(), latest_line("B002")]))
    lines = hourly_rows()
    for line in lines:
        if line[4] == "B002":
            line[5] = "다른 이름"
    hourly = check(xlsx(lines, kind="bin_hourly"), kind="bin_hourly")
    with pytest.raises(FileRejected) as caught:
        rx.check_pair(latest, hourly, "bin_hourly", "h.xlsx")
    assert problems(caught.value) == [
        ("FILE_CONFLICT", None, "bin_name", "두 파일의 내용이 다릅니다: B002, bin_name (최신 상태 B002 이름 / 시간대 다른 이름)")
    ]
    first = caught.value.problems[0]
    assert (first.bin_id, first.latest_value, first.hourly_value) == ("B002", "B002 이름", "다른 이름")
    # 한쪽에만 있는 수거함은 보지 않는다
    rx.check_pair(check(xlsx([latest_line()])), hourly, "bin_latest", "l.xlsx")


def _conflict(bin_id: str, column: str, latest: str, hourly: str) -> tuple:
    detail = f"{bin_id}, {column} (최신 상태 {latest} / 시간대 {hourly})"
    return ("FILE_CONFLICT", None, column, f"두 파일의 내용이 다릅니다: {detail}")


def test_재점검_E5_17_한_수거함에서_다른_열이_여럿이면_열마다_한_줄이다():
    latest = check(xlsx([latest_line(), latest_line("B002")]))
    lines = hourly_rows()
    for line in lines:
        if line[4] == "B002":  # 이름·구역 이름·구역 ID가 모두 다름. 시간대 파일의 12줄에서 되풀이된다
            line[2], line[3], line[5] = "PZ009", "다른 구역", "다른 이름"
    hourly = check(xlsx(lines, kind="bin_hourly"), kind="bin_hourly")
    with pytest.raises(FileRejected) as caught:
        rx.check_pair(latest, hourly, "bin_hourly", "h.xlsx")
    # 열 차례는 zone_id, zone_name, bin_name. 되풀이는 한 줄
    assert problems(caught.value) == [
        _conflict("B002", "zone_id", "PZ001", "PZ009"),
        _conflict("B002", "zone_name", "새봄", "다른 구역"),
        _conflict("B002", "bin_name", "B002 이름", "다른 이름"),
    ]
    assert caught.value.message == _conflict("B002", "zone_id", "PZ001", "PZ009")[3]
    assert [(p.bin_id, p.latest_value, p.hourly_value) for p in caught.value.problems] == [
        ("B002", "PZ001", "PZ009"), ("B002", "새봄", "다른 구역"), ("B002", "B002 이름", "다른 이름"),
    ]  # fmt: skip


def test_재점검_E5_17_수거함은_처음_나온_차례이고_그_안은_열_차례다():
    latest = check(xlsx([latest_line(), latest_line("B002")]))
    lines = hourly_rows()
    for line in lines:
        if line[4] == "B001" and line[6].endswith("00:00:00"):  # B001의 첫 줄은 이름만 다름
            line[5] = "다른 이름"
        if line[4] == "B001" and line[6].endswith("05:00:00"):  # B001의 뒤 줄은 구역 ID도 다름
            line[2], line[5] = "PZ009", "다른 이름"
        if line[4] == "B002":
            line[3] = "다른 구역"
    hourly = check(xlsx(lines, kind="bin_hourly"), kind="bin_hourly")
    with pytest.raises(FileRejected) as caught:
        rx.check_pair(latest, hourly, "bin_hourly", "h.xlsx")
    assert problems(caught.value) == [
        _conflict("B001", "zone_id", "PZ001", "PZ009"),
        _conflict("B001", "bin_name", "B001 이름", "다른 이름"),
        _conflict("B002", "zone_name", "새봄", "다른 구역"),
    ]


def test_같은_내용인지는_값으로_보고_순서는_보지_않는다():
    first = check(xlsx([latest_line(fill="55.1"), latest_line("B002", fill="60")])).rows
    again = check(xlsx([latest_line("B002", fill=60.0), latest_line(fill="55.10")])).rows

    class Saved:
        def __init__(self, row):
            self.__dict__.update(row)

    assert rx.same_rows("bin_latest", again, [Saved(row) for row in first])
    changed = check(xlsx([latest_line(fill="55.2"), latest_line("B002", fill="60")])).rows
    assert not rx.same_rows("bin_latest", changed, [Saved(row) for row in first])
    assert not rx.same_rows("bin_latest", first[:1], [Saved(row) for row in first])


# ---------- 크기와 줄 수(관문 ② 지적 1, Q-177) ----------


def test_Q177_데이터_줄이_10000줄까지는_읽는다():
    content = many_rows(rx.MAX_ROWS, blank_every=1000)  # 빈 줄 10개는 세지 않는다
    sheet = check(content, bins=None)
    assert len(sheet.rows) == rx.MAX_ROWS


def test_Q177_데이터_줄이_10000줄을_넘으면_ROW_LIMIT():
    content = many_rows(rx.MAX_ROWS + 1)
    error = rejected(content, bins=None)
    assert problems(error) == [("ROW_LIMIT", None, None, "데이터 행은 10,000줄까지입니다")]
    assert error.message == "데이터 행은 10,000줄까지입니다"
    # 읽는 중에 멈추므로 크기 검사 뒤, Pin 검사 앞이다.
    assert rejected(content, pin="bin_hourly").code == "ROW_LIMIT"
    with pytest.raises(FileRejected) as caught:
        rx.check_file("a.xlsx", rx.MAX_BYTES + 1, content, "bin_latest", "bin_latest", None)
    assert caught.value.code == "FILE_TOO_LARGE"


def with_dimension(content: bytes, ref: str) -> bytes:
    """시트가 적어 둔 범위(dimension)만 바꾼 파일"""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(content)) as source, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        for item in source.infolist():
            data = source.read(item.filename)
            if item.filename.startswith("xl/worksheets/sheet"):
                data, count = re.subn(rb'<dimension ref="[^"]*" ?/>', f'<dimension ref="{ref}"/>'.encode(), data)
                assert count == 1
            target.writestr(item, data)
    return out.getvalue()


def test_시트가_적어_둔_범위로_칸을_채우지_않는다(monkeypatch):
    content = with_dimension(xlsx([latest_line(), latest_line("B002", fill="90", over="1")]), "A1:XFD1048576")
    widths: list[int] = []
    original = ReadOnlyWorksheet._cells_by_row

    def counted(self, *args, **kwargs):
        for row in original(self, *args, **kwargs):
            widths.append(len(row))
            if len(widths) > 100 or len(row) > 100:  # 범위를 믿으면 여기서 끝낸다(멈추지 않게)
                raise AssertionError("선언 범위로 채움")
            yield row

    monkeypatch.setattr(ReadOnlyWorksheet, "_cells_by_row", counted)
    started = time.perf_counter()
    sheet = check(content)
    assert time.perf_counter() - started < 5
    assert [row["bin_id"] for row in sheet.rows] == ["B001", "B002"]
    assert widths == [12, 12, 12]  # 줄마다 헤더의 칸 수


def test_시트_범위가_맞는_파일도_결과는_같다():
    lines = [latest_line(), [None] * 12, latest_line("B002", fill="90", over="1")]
    plain = check(xlsx(lines))
    for ref in ("A1:L4", "A1:XFD1048576", "A1:B2"):
        other = check(with_dimension(xlsx(lines), ref))
        assert (other.rows, other.row_nos) == (plain.rows, plain.row_nos)
    assert plain.row_nos == [2, 4]
