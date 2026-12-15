"""시험에서 결과 Excel을 만드는 도구"""

import csv
import io
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from openpyxl import Workbook

from app.core.config import ROOT_DIR
from app.services.result_excel import COLUMNS

SYNCBOX_DIR = ROOT_DIR / "docs" / "syncbox" / "2026-11-28"
SAMPLE_DIR = ROOT_DIR / "data" / "재활용_수거_우선순위" / "샘플 CSV"
DAY28 = datetime(2026, 11, 28)
START = "2026-11-28 00:00:00"
END = "2026-11-28 12:00:00"


def xlsx(rows: list[list[Any]], head: list[str] | None = None, sheet: str = "result", kind: str = "bin_latest") -> bytes:
    """rows를 담은 Excel. head를 주지 않으면 원문의 칸 이름을 1행에 쓴다."""
    book = Workbook()
    page = book.active
    page.title = sheet
    page.append(list(COLUMNS[kind]) if head is None else head)
    for row in rows:
        page.append(row)
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def latest_line(bin_id: str = "B001", fill: Any = "55.17", limit: Any = "80", over: Any = "0", **values) -> list[Any]:
    """최신 상태 한 줄. 값은 칸 이름으로 바꿀 수 있다."""
    row = {
        "period_start": START, "period_end": END, "zone_id": "PZ001", "zone_name": "새봄",
        "bin_id": bin_id, "bin_name": f"{bin_id} 이름", "bin_type": "종이팩",
        "measured_at": None if fill is None else "2026-11-28 01:00:00", "last_collected_at": None,
        "fill_pct": fill, "threshold_pct": limit, "is_over_threshold": over,
    }  # fmt: skip
    row.update(values)
    return [row[name] for name in COLUMNS["bin_latest"]]


def many_rows(count: int, blank_every: int = 0) -> bytes:
    """수거함이 모두 다른 최신 상태 count줄. blank_every마다 빈 줄을 끼운다."""
    book = Workbook(write_only=True)
    page = book.create_sheet("result")
    page.append(list(COLUMNS["bin_latest"]))
    for number in range(count):
        if blank_every and number % blank_every == 0:
            page.append([None] * 12)
        page.append(latest_line(f"B{number:05d}"))
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def hourly_line(bin_id: str = "B001", hour: int = 0, count: Any = "0", over: Any = "0", avg: Any = None, **values) -> list[Any]:
    row = {
        "period_start": START, "period_end": END, "zone_id": "PZ001", "zone_name": "새봄",
        "bin_id": bin_id, "bin_name": f"{bin_id} 이름",
        "hour_start": (DAY28 + timedelta(hours=hour)).strftime("%Y-%m-%d %H:%M:%S"),
        "measurement_count": count, "over_count": over, "avg_fill_pct": avg,
    }  # fmt: skip
    row.update(values)
    return [row[name] for name in COLUMNS["bin_hourly"]]


def hourly_rows(bins: tuple[str, ...] = ("B001", "B002")) -> list[list[Any]]:
    """수거함마다 12줄. 0시에만 측정 2건"""
    return [
        hourly_line(bin_id, hour, *(("2", "1", "70.5") if hour == 0 else ("0", "0", None)))
        for bin_id in bins
        for hour in range(12)
    ]


def read_csv(path: Path) -> list[dict[str, str]]:
    with open(path, encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


def csv_to_xlsx(kind: str, numbers_as_text: bool = True) -> bytes:
    """SYNCBOX가 준 CSV를 Excel로. 글자 그대로 두면 숫자 칸도 글자다(Q-129)."""
    lines = read_csv(SYNCBOX_DIR / f"{kind}.csv")
    rows = []
    for line in lines:
        row = []
        for name in COLUMNS[kind]:
            value = line[name] or None
            if value is not None and not numbers_as_text and name in (
                "fill_pct", "threshold_pct", "avg_fill_pct", "measurement_count", "over_count", "is_over_threshold"
            ):  # fmt: skip
                value = float(value) if "." in value else int(value)
            row.append(value)
        rows.append(row)
    return xlsx(rows, kind=kind)


def master_bin_ids() -> set[str]:
    return {line["bin_id"] for line in read_csv(SAMPLE_DIR / "master.csv")}
