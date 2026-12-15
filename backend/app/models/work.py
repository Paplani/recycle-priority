"""점검, 대기, 조회 조건 (설계.md 3.5절)"""

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import (
    At, Base, BigInt, BinId, Code, CreatedAt, Name, Percent, Pk, UpdatedAt, one_of, table_args,
)  # fmt: skip

REQUEST_STATUSES = ("RECEIVED", "REVIEWING", "DONE", "HELD", "CANCELLED")
REQUEST_RESULTS = ("NEED_COLLECT", "NEED_CHECK", "ON_HOLD")
_REQUEST_STATUS, _REQUEST_RESULT = REQUEST_STATUSES, REQUEST_RESULTS


class InspectionRequest(Base):
    __tablename__ = "inspection_requests"
    __table_args__ = table_args(
        one_of("status", *_REQUEST_STATUS),
        one_of("result", *_REQUEST_RESULT),
    )

    id: Mapped[Pk]
    user_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    bin_id: Mapped[BinId] = mapped_column(index=True)
    bin_name: Mapped[Name]
    zone_id: Mapped[BinId]
    zone_name: Mapped[Name]
    period_start: Mapped[At]
    reason: Mapped[str] = mapped_column(String(500))
    req_state: Mapped[Code]
    req_measured_at: Mapped[At | None]
    req_fill_pct: Mapped[Percent | None]
    req_threshold_pct: Mapped[Percent]
    status: Mapped[Code] = mapped_column(index=True)
    result: Mapped[Code | None]
    handler_id: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)
    handled_at: Mapped[At | None]
    handle_reason: Mapped[str | None] = mapped_column(String(500))
    version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[CreatedAt]
    # 접수·검토 중일 때만 “회원:수거함”. 같은 회원이 같은 수거함을 두 번 요청하지 못하게 한다.
    open_key: Mapped[str | None] = mapped_column(String(80), unique=True)


class InspectionLog(Base):
    __tablename__ = "inspection_logs"
    __table_args__ = table_args(
        one_of("from_status", *_REQUEST_STATUS),
        one_of("to_status", *_REQUEST_STATUS),
        one_of("result", *_REQUEST_RESULT),
    )

    id: Mapped[Pk]
    request_id: Mapped[BigInt] = mapped_column(ForeignKey("inspection_requests.id"), index=True)
    from_status: Mapped[Code | None]
    to_status: Mapped[Code]
    result: Mapped[Code | None]
    reason: Mapped[str | None] = mapped_column(String(500))
    actor_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[CreatedAt]


class QueueItem(Base):
    __tablename__ = "queue_items"
    __table_args__ = table_args(one_of("status", "WAITING", "DONE"))

    id: Mapped[Pk]
    bin_id: Mapped[BinId]
    bin_name: Mapped[Name]
    zone_id: Mapped[BinId]
    zone_name: Mapped[Name]
    period_start: Mapped[At]
    assignee: Mapped[str] = mapped_column(String(50))
    due_date: Mapped[At]
    status: Mapped[Code] = mapped_column(index=True)
    created_by: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[CreatedAt]
    updated_by: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)
    updated_at: Mapped[UpdatedAt]
    done_by: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)
    done_at: Mapped[At | None]
    deleted_by: Mapped[BigInt | None] = mapped_column(ForeignKey("users.id"), index=True)
    deleted_at: Mapped[At | None]
    # 대기이고 안 지운 것만 수거함 ID. 같은 수거함을 두 번 담지 못하게 한다.
    open_key: Mapped[str | None] = mapped_column(String(50), unique=True)


class ListPreset(Base):
    __tablename__ = "list_presets"
    __table_args__ = table_args(UniqueConstraint("user_id", "name"))

    id: Mapped[Pk]
    user_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"))
    name: Mapped[str] = mapped_column(String(30))
    q: Mapped[str | None] = mapped_column(String(200))
    zone_id: Mapped[str | None] = mapped_column(String(50))
    bin_type: Mapped[str | None] = mapped_column(String(50))
    state: Mapped[Code | None]
    sort: Mapped[Code | None]
    order: Mapped[Code | None]
    created_at: Mapped[CreatedAt]
