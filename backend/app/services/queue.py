"""수거 작업 대기 목록(설계.md 3.5·4.7절, 요구사항 FR-27, Q-25·103·109).

- 가장 최근 기간의 “수거 권장”(초과) 수거함만 담는다. 지난 기간이면 409 NEWER_RESULT, 초과가 아니면 400 VALIDATION_ERROR.
- 한 수거함에 대기는 하나. `open_key`(대기이고 안 지운 것만 수거함 ID, 고유)를 DB가 막는다. 다시 보낸 담기도 409 DUPLICATE_QUEUE.
- 대기일 때만 고치고 완료하고 지운다. 완료는 되돌릴 수 없다. 그 밖은 409 STATUS_NOT_ALLOWED와 `current`.
- 지우기는 `deleted_at`·`deleted_by`로 남기고 목록에서 뺀다. 지운 것은 없는 것으로 보아 404.
- 수거함의 적재 상태와 대시보드 숫자는 바꾸지 않는다.
"""

from datetime import datetime, time
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import clock
from app.core.error_codes import MSG_DUE_DATE, MSG_NOT_FOUND_RELOAD, MSG_QUEUE_ONLY_OVER
from app.core.errors import AppError
from app.models import QueueItem, User
from app.schemas.common import PAGE_SIZE
from app.schemas.queue import is_past
from app.services import export_csv, metrics, periods
from app.services.inspections import latest_period_start
from app.services.sessions import CurrentLogin

WAITING, DONE = "WAITING", "DONE"


def _at(value: datetime | None) -> str | None:
    return None if value is None else value.strftime("%Y-%m-%d %H:%M:%S")


def overdue_before(today: datetime | None = None) -> datetime:
    """예정일이 이 시각보다 앞이면 지났다. 한국시간 오늘 0시라서 예정일 당일은 지나지 않았다(Q-253).
    목록의 `overdue`(is_overdue)와 할 일 수(count_overdue)가 함께 쓴다."""
    return datetime.combine((today or clock.now_kst()).date(), time())


def is_overdue(item: QueueItem, today: datetime | None = None) -> bool:
    """대기이고 예정일이 오늘(한국시간)보다 앞이면 “예정일 지남”. 예정일 당일은 지나지 않았다."""
    return item.status == WAITING and item.due_date < overdue_before(today)


def _person(user: User | None) -> dict[str, Any] | None:
    if user is None:
        return None
    return {"id": user.id, "login_id": user.login_id, "display_name": user.display_name}


def _people(db: Session, items: list[QueueItem]) -> dict[int, User]:
    ids = {i for item in items for i in (item.created_by, item.updated_by, item.done_by) if i is not None}
    if not ids:
        return {}
    return {user.id: user for user in db.scalars(select(User).where(User.id.in_(ids)))}


def _item(item: QueueItem, people: dict[int, User], today: datetime) -> dict[str, Any]:
    def who(user_id: int | None) -> dict[str, Any] | None:
        return None if user_id is None else _person(people.get(user_id))

    return {
        "id": item.id,
        "bin_id": item.bin_id,
        "bin_name": item.bin_name,
        "zone_id": item.zone_id,
        "zone_name": item.zone_name,
        "period_start": item.period_start,
        "assignee": item.assignee,
        "due_date": item.due_date,
        "status": item.status,
        "overdue": is_overdue(item, today),
        "created_by": who(item.created_by),
        "created_at": item.created_at,
        "updated_by": who(item.updated_by),
        "updated_at": item.updated_at,
        "done_by": who(item.done_by),
        "done_at": item.done_at,
    }


def _one(db: Session, item: QueueItem) -> dict[str, Any]:
    return _item(item, _people(db, [item]), clock.now_kst())


def current_state(item: QueueItem) -> dict[str, Any]:
    """409와 함께 주는 지금 상태"""
    return {
        "id": item.id,
        "bin_id": item.bin_id,
        "status": item.status,
        "assignee": item.assignee,
        "due_date": _at(item.due_date),
        "done_at": _at(item.done_at),
    }


def open_bin_ids(db: Session) -> set[str]:
    """대기 중인(안 지운) 수거함 ID. 목록의 `queued` 칸에 쓴다."""
    return set(db.scalars(select(QueueItem.open_key).where(QueueItem.open_key.is_not(None))))


# ---------- 목록 ----------


def _listed(status: str | None) -> list[Any]:
    """목록과 CSV에 나오는 줄의 조건: 지운 것은 빼고, 고른 상태만."""
    conditions = [QueueItem.deleted_at.is_(None)]
    if status is not None:
        conditions.append(QueueItem.status == status)
    return conditions


_ORDER = (QueueItem.due_date, QueueItem.id)  # 예정일이 이른 것부터, 같으면 담은 순서


def list_items(db: Session, status: str | None, page: int) -> dict[str, Any]:
    """지운 것은 빼고, 예정일이 이른 것부터(같으면 담은 순서)."""
    conditions = _listed(status)
    total = db.scalar(select(func.count()).select_from(QueueItem).where(*conditions)) or 0
    found = list(
        db.scalars(
            select(QueueItem)
            .where(*conditions)
            .order_by(*_ORDER)
            .limit(PAGE_SIZE)
            .offset((page - 1) * PAGE_SIZE)
        )
    )
    people, today = _people(db, found), clock.now_kst()
    return {"items": [_item(item, people, today) for item in found], "total": total, "page": page, "size": PAGE_SIZE}


def export_items(db: Session, status: str | None) -> export_csv.CsvFile | None:
    """대기 목록 CSV(FR-33). 쪽과 상관없이 목록의 줄 전부. 0줄이면 None."""
    found = list(db.scalars(select(QueueItem).where(*_listed(status)).order_by(*_ORDER)))
    if not found:
        return None
    now = clock.now_kst()  # 예정일 지남과 파일 이름이 같은 날을 쓴다
    return export_csv.queue_file([(item, is_overdue(item, now)) for item in found], now.date())


def count_overdue(db: Session) -> int:
    """할 일 수(FR-34): 안 지운 대기 가운데 예정일이 지난 줄 수. 목록의 `overdue: true`와 같은 규칙이다."""
    conditions = (
        QueueItem.deleted_at.is_(None),
        QueueItem.status == WAITING,
        QueueItem.due_date < overdue_before(),
    )
    return db.scalar(select(func.count()).select_from(QueueItem).where(*conditions)) or 0


# ---------- 담기 ----------


def create(
    db: Session, login: CurrentLogin, bin_id: str, period_start: datetime, assignee: str, due_date: datetime
) -> dict[str, Any]:
    period = periods.find(db, period_start)
    if period is None:
        raise AppError("NOT_FOUND")
    if period.period_start != latest_period_start(db):  # 지난 기간이거나 쓰는 동안 더 새로운 기간이 반영됨(Q-103)
        raise AppError("NEWER_RESULT")
    row = metrics.find_bin(db, period, bin_id)
    if row is None:
        raise AppError("NOT_FOUND")
    if metrics.state_of(row) != metrics.OVER:  # Q-109
        raise AppError("VALIDATION_ERROR", message=MSG_QUEUE_ONLY_OVER, field="bin_id")
    now = clock.now_kst()
    item = QueueItem(
        bin_id=row.bin_id,
        bin_name=row.bin_name,
        zone_id=row.zone_id,
        zone_name=row.zone_name,
        period_start=period.period_start,
        assignee=assignee,
        due_date=due_date,
        status=WAITING,
        created_by=login.user_id,
        created_at=now,
        updated_at=now,
        open_key=row.bin_id,
    )
    try:
        with db.begin_nested():
            db.add(item)
            db.flush()
    except IntegrityError:
        # 이 저장에서 겹칠 수 있는 것은 open_key뿐이다. 다른 이유면 500으로 둔다.
        existing = db.scalar(select(QueueItem).where(QueueItem.open_key == row.bin_id))
        if existing is None:
            raise
        raise AppError("DUPLICATE_QUEUE", current=current_state(existing)) from None
    return _one(db, item)


# ---------- 고치기, 완료, 지우기 ----------


def _waiting(db: Session, item_id: int) -> QueueItem:
    """잠그고 다시 읽는다. 지운 것은 404, 대기가 아니면 409 STATUS_NOT_ALLOWED."""
    item = db.scalar(select(QueueItem).where(QueueItem.id == item_id).with_for_update())
    if item is None or item.deleted_at is not None:
        raise AppError("NOT_FOUND", message=MSG_NOT_FOUND_RELOAD)
    if item.status != WAITING:
        raise AppError("STATUS_NOT_ALLOWED", current=current_state(item))
    return item


def _moves_to_past(item: QueueItem, due_date: datetime) -> bool:
    """예정일을 지금 값과 다른 지난 날짜로 바꾸는가(Q-171)."""
    return due_date != item.due_date and is_past(due_date)


def edit_moves_to_past(db: Session, item_id: int, due_date: datetime) -> bool:
    """고치기에서 다른 칸이 틀렸을 때 예정일도 틀렸는가(재E4-2, Q-112). 잠그지 않고 읽기만 한다.
    대상이 없거나(지운 것 포함) 대기가 아니면 거짓이다. 그때는 틀린 칸을 고친 뒤 404·409를 지금처럼 준다."""
    item = db.get(QueueItem, item_id)
    if item is None or item.deleted_at is not None or item.status != WAITING:
        return False
    return _moves_to_past(item, due_date)


def update(
    db: Session, login: CurrentLogin, item_id: int, assignee: str, due_date: datetime
) -> dict[str, Any]:
    """담당자와 예정일. 예정일이 지금 값과 같으면 지난 날짜여도 받는다(“예정일 지남”은 남음).
    바꿀 때만 오늘(한국시간)부터(Q-171). 404·409를 먼저 보고 그다음 예정일을 본다."""
    item = _waiting(db, item_id)
    if _moves_to_past(item, due_date):
        raise AppError("VALIDATION_ERROR", message=MSG_DUE_DATE, field="due_date")
    item.assignee, item.due_date = assignee, due_date
    item.updated_by, item.updated_at = login.user_id, clock.now_kst()
    db.flush()
    return _one(db, item)


def finish(db: Session, login: CurrentLogin, item_id: int) -> dict[str, Any]:
    """완료. 되돌릴 수 없다. 같은 수거함을 다시 담을 수 있게 open_key를 비운다."""
    item = _waiting(db, item_id)
    now = clock.now_kst()
    item.status, item.open_key = DONE, None
    item.done_by, item.done_at = login.user_id, now
    item.updated_by, item.updated_at = login.user_id, now
    db.flush()
    return _one(db, item)


def remove(db: Session, login: CurrentLogin, item_id: int) -> None:
    """대기일 때만. 줄은 남기고 지운 사람과 시각을 적는다."""
    item = _waiting(db, item_id)
    item.open_key = None
    item.deleted_by, item.deleted_at = login.user_id, clock.now_kst()
    db.flush()
