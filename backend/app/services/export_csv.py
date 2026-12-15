"""내려받는 CSV 파일(설계.md 4.9절, FR-33). 글자 모양, 수식 막기, 파일 이름, 칸을 여기서만 정한다.

UTF-8 BOM, 줄 끝 CRLF, 첫 줄은 머리글. 소수의 반올림은 metrics.round2를 쓴다.
"""

import csv
import io
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from app.models import ActivePeriod, QueueItem
from app.services import metrics

Cell = str | int | Decimal | datetime | date | None

STATE_NAMES = {metrics.OVER: "초과", metrics.NORMAL: "정상", metrics.UNKNOWN: "미확인"}
QUEUE_STATUS_NAMES = {"WAITING": "대기", "DONE": "완료"}
OVERDUE_TEXT = "예정일 지남"
_FORMULA_STARTS = ("=", "+", "-", "@")

BINS_HEAD = (
    "기준 기간", "결과를 올린 시각", "순서", "수거함 ID", "수거함 이름", "구역 ID", "구역 이름", "유형",
    "적재율", "기준", "넘은 폭", "측정 시각", "지난 날", "최근 수거 시각", "상태",
)  # fmt: skip
QUEUE_HEAD = (
    "수거함 ID", "수거함 이름", "구역 ID", "구역 이름", "담당자", "예정일", "예정일 지남", "상태",
    "담은 기간", "담은 시각", "완료 시각",
)  # fmt: skip


@dataclass(frozen=True)
class CsvFile:
    name: str
    content: bytes


def _time(value: datetime) -> str:
    return value.strftime("%Y-%m-%d %H:%M:%S")


def _is_formula(text: str) -> bool:
    """수식으로 읽힐 수 있는 글자인지. 앞의 공백(빈칸·줄바꿈·전각 공백 등)은 빼고 본다. 탭과 CR은 그것만으로도 막는다."""
    return text.startswith(("\t", "\r")) or text.lstrip().startswith(_FORMULA_STARTS)


def _cell(value: Cell) -> str:
    """칸 하나의 글자. 글자 칸(str)만 수식을 막고, 숫자 칸(int·Decimal)은 음수라도 그대로 둔다."""
    if value is None:
        return ""
    if isinstance(value, Decimal):
        return metrics.round2(value)
    if isinstance(value, datetime):
        return _time(value)
    if isinstance(value, str):
        return "'" + value if _is_formula(value) else value
    return str(value)  # 정수와 날짜(YYYY-MM-DD)


def to_bytes(head: Sequence[str], rows: Iterable[Sequence[Cell]]) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\r\n")
    writer.writerow(head)
    writer.writerows([_cell(value) for value in row] for row in rows)
    return out.getvalue().encode("utf-8-sig")


def bins_file(period: ActivePeriod, lines: Iterable[metrics.BinLine], state: str | None) -> CsvFile:
    """목록. state는 걸린 상태 조건이고 파일 이름의 앞부분을 정한다(Q-282)."""
    prefix = {metrics.OVER: "수거권장", metrics.UNKNOWN: "미확인"}.get(state, "수거함목록")
    base = f"{_time(period.period_start)} ~ {_time(period.period_end)}"
    rows = [
        (
            base, period.ordered_at, line.rank, line.bin_id, line.bin_name, line.zone_id, line.zone_name,
            line.bin_type, line.fill_pct, line.threshold_pct, line.over_by, line.measured_at,
            line.days_ago if line.days_ago is not None and line.days_ago >= 1 else None,  # 1일 미만은 빈칸(Q-287)
            line.last_collected_at, STATE_NAMES[line.state],
        )
        for line in lines
    ]  # fmt: skip
    return CsvFile(f"{prefix}_{period.period_start:%Y-%m-%d_%H%M}.csv", to_bytes(BINS_HEAD, rows))


def queue_file(items: Iterable[tuple[QueueItem, bool]], today: date) -> CsvFile:
    """대기 목록. items는 (대기 한 줄, 예정일이 지났는지), today는 한국시간 오늘."""
    rows = [
        (
            item.bin_id, item.bin_name, item.zone_id, item.zone_name, item.assignee, item.due_date.date(),
            OVERDUE_TEXT if overdue else None, QUEUE_STATUS_NAMES[item.status],
            item.period_start, item.created_at, item.done_at,
        )
        for item, overdue in items
    ]  # fmt: skip
    return CsvFile(f"수거대기_{today:%Y-%m-%d}.csv", to_bytes(QUEUE_HEAD, rows))
