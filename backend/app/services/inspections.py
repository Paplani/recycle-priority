"""점검 요청과 조치 요청(설계.md 3.5·4.4절, 요구사항 FR-13·14).

상태: 접수 → 검토 중(관리자) → 완료·보류(관리자, 이유와 결과). 접수일 때만 요청한 사람이 취소.
그 밖의 바꾸기는 409 STATUS_NOT_ALLOWED, version이 다르면 409 VERSION_CONFLICT. 둘 다 지금 상태(`current`)를 준다.
취소는 상태를 먼저, 관리자의 처리는 version을 먼저 본다.

겹치는 요청은 DB가 막는다.
- 같은 회원·수거함의 접수·검토 중 요청은 `open_key`(고유)로 하나만 들어간다(Q-28).
- 상태를 바꿀 때는 그 줄을 FOR UPDATE로 잠그고 다시 읽어 견준 뒤, version이 같을 때만 고치고 1 올린다.
"""

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import clock
from app.core.error_codes import MSG_CANCEL_NOT_ALLOWED, MSG_NOT_FOUND_RELOAD
from app.core.errors import AppError
from app.models import ActivePeriod, BinLatestRow, InspectionLog, InspectionRequest, User
from app.schemas.common import PAGE_SIZE
from app.services import metrics, periods
from app.services.sessions import CurrentLogin

RECEIVED, REVIEWING, DONE, HELD, CANCELLED = "RECEIVED", "REVIEWING", "DONE", "HELD", "CANCELLED"
OPEN_STATUSES = (RECEIVED, REVIEWING)

# 관리자가 바꿀 수 있는 것(설계.md 3.5절 상태 표). 취소는 요청한 사람만 한다.
ADMIN_MOVES = {(RECEIVED, REVIEWING), (REVIEWING, DONE), (REVIEWING, HELD)}


def open_key(user_id: int, bin_id: str) -> str:
    """접수·검토 중일 때만 채운다. 같은 회원이 같은 수거함에 두 번 요청하지 못하게 한다."""
    return f"{user_id}:{bin_id}"


def latest_period_start(db: Session) -> datetime | None:
    return db.scalar(select(func.max(ActivePeriod.period_start)))


# ---------- 응답 모양 ----------


def _snapshot(
    period_start: datetime,
    state: str,
    measured_at: datetime | None,
    fill_pct: Any,
    threshold_pct: Any,
) -> dict[str, Any]:
    return {
        "period": {"start": period_start, "end": period_start + timedelta(hours=periods.PERIOD_HOURS)},
        "state": state,
        "measured_at": measured_at,
        "fill_pct": fill_pct,
        "threshold_pct": threshold_pct,
    }


def _person(user: User | None) -> dict[str, Any] | None:
    if user is None:
        return None
    return {"id": user.id, "login_id": user.login_id, "display_name": user.display_name}


def _item(request: InspectionRequest) -> dict[str, Any]:
    """사용자에게 보이는 칸. 처리한 관리자는 보이지 않는다."""
    return {
        "id": request.id,
        "bin_id": request.bin_id,
        "bin_name": request.bin_name,
        "zone_id": request.zone_id,
        "zone_name": request.zone_name,
        "period_start": request.period_start,
        "reason": request.reason,
        "status": request.status,
        "result": request.result,
        "handle_reason": request.handle_reason,
        "created_at": request.created_at,
        "handled_at": request.handled_at,
        "version": request.version,
        "requested": _snapshot(
            request.period_start,
            request.req_state,
            request.req_measured_at,
            request.req_fill_pct,
            request.req_threshold_pct,
        ),
    }


def _people(db: Session, ids: set[int | None]) -> dict[int, User]:
    wanted = {i for i in ids if i is not None}
    if not wanted:
        return {}
    return {user.id: user for user in db.scalars(select(User).where(User.id.in_(wanted)))}


def _admin_item(request: InspectionRequest, people: dict[int, User]) -> dict[str, Any]:
    handler = people.get(request.handler_id) if request.handler_id is not None else None
    return {**_item(request), "requester": _person(people[request.user_id]), "handler": _person(handler)}


def current_state(request: InspectionRequest) -> dict[str, Any]:
    """409와 함께 주는 지금 상태"""
    return {
        "id": request.id,
        "status": request.status,
        "result": request.result,
        "handle_reason": request.handle_reason,
        "handled_at": request.handled_at.strftime("%Y-%m-%d %H:%M:%S") if request.handled_at else None,
        "version": request.version,
    }


def _conflict(code: str, request: InspectionRequest, message: str | None = None) -> AppError:
    return AppError(code, message=message, current=current_state(request))


# ---------- 사용자: 요청, 내 요청, 취소 ----------


def create(db: Session, login: CurrentLogin, bin_id: str, period_start: datetime, reason: str) -> dict[str, Any]:
    """요청할 때 값은 서버가 그 기간의 최신 상태에서 읽어 저장한다(설계.md 4.4절)."""
    period = periods.find(db, period_start)
    if period is None:
        raise AppError("NOT_FOUND")
    if period.period_start != latest_period_start(db):  # 쓰는 동안 더 새로운 기간이 반영됨(Q-105)
        raise AppError("NEWER_RESULT")
    row: BinLatestRow | None = metrics.find_bin(db, period, bin_id)
    if row is None:
        raise AppError("NOT_FOUND")
    key = open_key(login.user_id, row.bin_id)
    request = InspectionRequest(
        user_id=login.user_id,
        bin_id=row.bin_id,
        bin_name=row.bin_name,
        zone_id=row.zone_id,
        zone_name=row.zone_name,
        period_start=period.period_start,
        reason=reason,
        req_state=metrics.state_of(row),
        req_measured_at=row.measured_at,
        req_fill_pct=row.fill_pct,
        req_threshold_pct=row.threshold_pct,
        status=RECEIVED,
        version=1,
        created_at=clock.now_kst(),
        open_key=key,
    )
    try:
        with db.begin_nested():
            db.add(request)
            db.flush()
    except IntegrityError:
        # 이 저장에서 겹칠 수 있는 것은 open_key뿐이다. 다른 이유면 500으로 둔다.
        existing = db.scalar(select(InspectionRequest).where(InspectionRequest.open_key == key))
        if existing is None:
            raise
        raise _conflict("DUPLICATE_REQUEST", existing) from None
    _log(db, request, None, RECEIVED, None, None, login.user_id)
    db.flush()
    return _item(request)


def list_mine(db: Session, login: CurrentLogin, status: str | None, page: int) -> dict[str, Any]:
    """자기 것만. 최근 것부터."""
    conditions = [InspectionRequest.user_id == login.user_id]
    if status is not None:
        conditions.append(InspectionRequest.status == status)
    total = db.scalar(select(func.count()).select_from(InspectionRequest).where(*conditions)) or 0
    found = db.scalars(
        select(InspectionRequest)
        .where(*conditions)
        .order_by(InspectionRequest.created_at.desc(), InspectionRequest.id.desc())
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE)
    )
    return {"items": [_item(request) for request in found], "total": total, "page": page, "size": PAGE_SIZE}


def _mine(db: Session, login: CurrentLogin, request_id: int, lock: bool = False) -> InspectionRequest:
    query = select(InspectionRequest).where(InspectionRequest.id == request_id)
    request = db.scalar(query.with_for_update() if lock else query)
    if request is None:
        raise AppError("NOT_FOUND")
    if request.user_id != login.user_id:  # 남의 요청(S-12)
        raise AppError("FORBIDDEN")
    return request


def get_mine(db: Session, login: CurrentLogin, request_id: int) -> dict[str, Any]:
    return _item(_mine(db, login, request_id))


def cancel(db: Session, login: CurrentLogin, request_id: int, version: int) -> dict[str, Any]:
    """접수일 때만. 이유는 받지 않는다(Q-83). 상태를 먼저 본다."""
    request = _mine(db, login, request_id, lock=True)
    if request.status != RECEIVED:
        raise _conflict("STATUS_NOT_ALLOWED", request, MSG_CANCEL_NOT_ALLOWED)
    if request.version != version:
        raise _conflict("VERSION_CONFLICT", request)
    _move(db, request, version, CANCELLED, None, None, login.user_id, handled=False)
    return _item(request)


# ---------- 관리자: 조치 요청 관리 ----------


def list_all(db: Session, q: str | None, status: str | None, page: int) -> dict[str, Any]:
    """모든 요청(취소된 것도). 최근 것부터. q는 수거함 ID와 이름의 일부, 대소문자를 구분하지 않는다."""
    conditions = []
    text = (q or "").strip().lower()
    if text:
        conditions.append(
            or_(
                func.lower(InspectionRequest.bin_id).contains(text, autoescape=True),
                func.lower(InspectionRequest.bin_name).contains(text, autoescape=True),
            )
        )
    if status is not None:
        conditions.append(InspectionRequest.status == status)
    total = db.scalar(select(func.count()).select_from(InspectionRequest).where(*conditions)) or 0
    found = list(
        db.scalars(
            select(InspectionRequest)
            .where(*conditions)
            .order_by(InspectionRequest.created_at.desc(), InspectionRequest.id.desc())
            .limit(PAGE_SIZE)
            .offset((page - 1) * PAGE_SIZE)
        )
    )
    people = _people(db, {r.user_id for r in found} | {r.handler_id for r in found})
    return {
        "items": [_admin_item(request, people) for request in found],
        "total": total,
        "page": page,
        "size": PAGE_SIZE,
    }


def count_received(db: Session) -> int:
    """할 일 수(FR-34): 접수 상태인 요청 수(검토 중·완료·보류·취소는 세지 않는다)."""
    found = select(func.count()).select_from(InspectionRequest).where(InspectionRequest.status == RECEIVED)
    return db.scalar(found) or 0


def _current_values(db: Session, bin_id: str) -> dict[str, Any] | None:
    """가장 최근 기간의 그 수거함 값. 그 기간에 수거함이 없으면 None."""
    start = latest_period_start(db)
    if start is None:
        return None
    period = periods.find(db, start)
    if period is None:
        return None
    row = metrics.find_bin(db, period, bin_id)
    if row is None:
        return None
    return _snapshot(period.period_start, metrics.state_of(row), row.measured_at, row.fill_pct, row.threshold_pct)


def _detail(db: Session, request: InspectionRequest) -> dict[str, Any]:
    logs = list(
        db.scalars(
            select(InspectionLog)
            .where(InspectionLog.request_id == request.id)
            .order_by(InspectionLog.created_at, InspectionLog.id)
        )
    )
    people = _people(db, {request.user_id, request.handler_id} | {log.actor_id for log in logs})
    return {
        **_admin_item(request, people),
        "current": _current_values(db, request.bin_id),
        "logs": [
            {
                "from_status": log.from_status,
                "to_status": log.to_status,
                "result": log.result,
                "reason": log.reason,
                "actor": _person(people[log.actor_id]),
                "created_at": log.created_at,
            }
            for log in logs
        ],
    }


def _admin_find(db: Session, request_id: int, lock: bool = False) -> InspectionRequest:
    query = select(InspectionRequest).where(InspectionRequest.id == request_id)
    request = db.scalar(query.with_for_update() if lock else query)
    if request is None:
        raise AppError("NOT_FOUND", message=MSG_NOT_FOUND_RELOAD)
    return request


def get_one(db: Session, request_id: int) -> dict[str, Any]:
    return _detail(db, _admin_find(db, request_id))


def handle(
    db: Session,
    login: CurrentLogin,
    request_id: int,
    version: int,
    status: str,
    result: str | None,
    reason: str | None,
) -> dict[str, Any]:
    """검토 시작, 완료, 보류. 짝(이유·결과)은 입력에서 이미 봤다. version을 먼저 본다."""
    request = _admin_find(db, request_id, lock=True)
    if request.version != version:
        raise _conflict("VERSION_CONFLICT", request)
    if (request.status, status) not in ADMIN_MOVES:
        raise _conflict("STATUS_NOT_ALLOWED", request)
    final = status in (DONE, HELD)
    _move(db, request, version, status, result if final else None, reason, login.user_id, handled=final)
    return _detail(db, request)


# ---------- 상태 바꾸기 ----------


def _move(
    db: Session,
    request: InspectionRequest,
    version: int,
    to_status: str,
    result: str | None,
    reason: str | None,
    actor_id: int,
    handled: bool,
) -> None:
    """잠근 줄을 version이 같을 때만 바꾸고 version을 올린다. 끝난 요청은 open_key를 비워 다시 요청할 수 있게 한다.

    처리한 관리자·시각·이유는 완료와 보류에만 남긴다. 검토 시작과 취소는 기록(inspection_logs)에만 남는다.
    """
    now = clock.now_kst()
    values: dict[str, Any] = {"status": to_status, "version": version + 1}
    if to_status not in OPEN_STATUSES:
        values["open_key"] = None
    if handled:
        values.update(result=result, handler_id=actor_id, handled_at=now, handle_reason=reason)
    done = db.execute(
        update(InspectionRequest)
        .where(InspectionRequest.id == request.id, InspectionRequest.version == version)
        .values(**values)
        .execution_options(synchronize_session=False)
    )
    if done.rowcount != 1:  # 잠갔으므로 일어나지 않지만, 겹쳐 바꾸지 않게 한 번 더 막는다
        db.refresh(request)
        raise _conflict("VERSION_CONFLICT", request)
    from_status = request.status
    db.refresh(request)
    _log(db, request, from_status, to_status, result if handled else None, reason, actor_id, now)
    db.flush()


def _log(
    db: Session,
    request: InspectionRequest,
    from_status: str | None,
    to_status: str,
    result: str | None,
    reason: str | None,
    actor_id: int,
    at: datetime | None = None,
) -> None:
    db.add(
        InspectionLog(
            request_id=request.id,
            from_status=from_status,
            to_status=to_status,
            result=result,
            reason=reason,
            actor_id=actor_id,
            created_at=at or request.created_at,
        )
    )
