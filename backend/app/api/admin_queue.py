"""수거 작업 대기 목록(설계.md 4.7절, FR-27). 처음에는 최고관리자만 켜져 있다(NFR-13, Q-20)."""

from typing import Annotated, Any

from fastapi import Depends, Path, Response

from app.api.csv_response import CSV_OR_NO_ROWS, csv_response
from app.core.auth import require_permission
from app.core.db import DbSession, transaction
from app.core.openapi import error_responses
from app.core.route import more_input_errors, new_router
from app.schemas.common import NoFields, PageNumber
from app.schemas.queue import (
    OverdueCountOut,
    QueueEditIn,
    QueueIn,
    QueueItemOut,
    QueuePage,
    QueueStatusFilter,
    due_date_error,
    read_edit_due_date,
)
from app.services import queue
from app.services.sessions import CurrentLogin

router = new_router("/api/admin/queue", "수거 작업 대기 목록")

CanRead = Annotated[CurrentLogin, Depends(require_permission("QUEUE", "READ"))]
CanCreate = Annotated[CurrentLogin, Depends(require_permission("QUEUE", "CREATE"))]
CanUpdate = Annotated[CurrentLogin, Depends(require_permission("QUEUE", "UPDATE"))]
ItemId = Annotated[int, Path(ge=1, le=2**63 - 1)]

_SAVE = ("VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "FORBIDDEN", "INTERNAL_ERROR")


@router.get(
    "",
    response_model=QueuePage,
    responses=error_responses("VALIDATION_ERROR", "INVALID_FILTER", "UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR"),
)
def list_queue(login: CanRead, db: DbSession, status: QueueStatusFilter = None, page: PageNumber = 1) -> Any:
    """지운 것은 빼고, 예정일이 이른 것부터 20줄. 예정일이 지난 대기는 `overdue: true`."""
    return queue.list_items(db, status, page)


@router.get(
    "/count", response_model=OverdueCountOut, responses=error_responses("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
)
def count_overdue(login: CanRead, db: DbSession) -> Any:
    """할 일 수(FR-34): 안 지운 대기 가운데 예정일이 지난 줄 수. 목록의 `overdue: true`와 같은 규칙. 정확한 수를 준다."""
    return {"overdue": queue.count_overdue(db)}


@router.get(
    "/export",
    response_class=Response,
    dependencies=[Depends(require_permission("QUEUE", "READ")), Depends(require_permission("QUEUE", "DOWNLOAD"))],
    responses={
        **CSV_OR_NO_ROWS,
        **error_responses("VALIDATION_ERROR", "INVALID_FILTER", "UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR"),
    },
)
def export_queue(db: DbSession, status: QueueStatusFilter = None) -> Response:
    """대기 목록 CSV(FR-33). 지운 것은 빼고 고른 상태의 줄 전부(쪽은 없음)."""
    return csv_response(queue.export_items(db, status))


@router.post(
    "",
    status_code=201,
    response_model=QueueItemOut,
    responses=error_responses(*_SAVE, "INVALID_DATETIME", "NOT_FOUND", "DUPLICATE_QUEUE", "NEWER_RESULT"),
)
def add_to_queue(body: QueueIn, login: CanCreate, db: DbSession) -> Any:
    """가장 최근 기간의 초과 수거함만. 지난 기간이면 409 NEWER_RESULT, 초과가 아니면 400 VALIDATION_ERROR(`field: bin_id`),
    이미 대기 중이면 409 DUPLICATE_QUEUE(`current`). 예정일은 오늘부터."""
    return queue.create(db, login, body.bin_id, body.period_start, body.assignee, body.due_date)


def _edit_due_date_too(path: dict[str, Any], errors: list[dict[str, Any]], body: Any) -> list[dict[str, Any]]:
    """고치기의 다른 칸이 틀렸을 때 예정일 “오늘부터”도 함께 본다(재E4-2, Q-112·171. 담기와 같게 칸마다).
    더하는 것은 대상이 있고 대기이며, 예정일이 날짜로 읽히고 저장된 값과 다른 지난 날짜일 때뿐이다.
    주소가 틀렸거나, 예정일 칸이 이미 틀렸거나(빈칸·모양, Q-209), 대상이 없거나 대기가 아니면 받은 오류 그대로다."""
    if not isinstance(body, dict) or "due_date" not in body:
        return errors
    for error in errors:  # 글 전체·주소가 틀렸거나 예정일 칸이 이미 틀렸으면 더하지 않는다
        loc = tuple(error["loc"])
        if len(loc) < 2 or loc[0] != "body" or loc[1] == "due_date":
            return errors
    due_date = read_edit_due_date(body["due_date"])
    if due_date is None:
        return errors
    with transaction() as db:
        if not queue.edit_moves_to_past(db, int(path["item_id"]), due_date):
            return errors
    # 담기처럼 칸 차례(assignee, due_date, 그 밖의 칸)로 둔다.
    at = sum(1 for error in errors if tuple(error["loc"][:2]) == ("body", "assignee"))
    return [*errors[:at], due_date_error(body["due_date"]), *errors[at:]]


@router.patch(
    "/{item_id}",
    response_model=QueueItemOut,
    responses=error_responses(*_SAVE, "INVALID_DATETIME", "NOT_FOUND", "STATUS_NOT_ALLOWED"),
)
@more_input_errors(_edit_due_date_too)
def edit_queue_item(item_id: ItemId, body: QueueEditIn, login: CanUpdate, db: DbSession) -> Any:
    """담당자와 예정일. 대기일 때만(완료면 409 STATUS_NOT_ALLOWED와 `current`). 지운 것은 404."""
    return queue.update(db, login, item_id, body.assignee, body.due_date)


@router.post(
    "/{item_id}/done",
    response_model=QueueItemOut,
    responses=error_responses(*_SAVE, "NOT_FOUND", "STATUS_NOT_ALLOWED"),
)
def finish_queue_item(item_id: ItemId, login: CanUpdate, db: DbSession, body: NoFields = None) -> Any:
    """완료. 되돌릴 수 없다."""
    return queue.finish(db, login, item_id)


@router.delete(
    "/{item_id}", status_code=204, responses=error_responses(*_SAVE, "NOT_FOUND", "STATUS_NOT_ALLOWED")
)
def delete_queue_item(item_id: ItemId, login: CanUpdate, db: DbSession, body: NoFields = None) -> None:
    """대기일 때만. 기록은 남기고 목록에서 뺀다."""
    queue.remove(db, login, item_id)
