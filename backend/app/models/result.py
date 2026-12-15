"""전처리 결과 (설계.md 3.3절)"""

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import (
    At, Base, BigInt, BinId, Code, CreatedAt, Name, Percent, Pk, one_of, table_args,
)  # fmt: skip


class ResultBundle(Base):
    __tablename__ = "result_bundles"
    __table_args__ = table_args(
        # REPLACED: 다른 창에서 새 묶음을 열어 버린 앞 묶음(Q-207, 마이그레이션 0003)
        one_of("status", "WAITING", "READY", "ERROR", "CANCELLED", "APPLIED", "STALE", "REPLACED"),
    )

    id: Mapped[Pk]
    owner_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    period_start: Mapped[At | None]  # 파일을 읽기 전에는 모른다
    period_end: Mapped[At | None]
    status: Mapped[Code]
    ordered_at: Mapped[At | None]
    order_file_id: Mapped[BigInt | None]  # result_files와 서로 가리켜서 여기에는 연결을 걸지 않는다
    created_at: Mapped[CreatedAt]
    applied_at: Mapped[At | None]


class ResultFile(Base):
    __tablename__ = "result_files"
    __table_args__ = table_args(
        one_of("kind", "bin_latest", "bin_hourly"),
        one_of("pin", "bin_latest", "bin_hourly"),
        one_of("status", "CHECKED", "ERROR", "APPLIED", "REPLACED", "DISCARDED"),
    )

    id: Mapped[Pk]
    bundle_id: Mapped[BigInt] = mapped_column(ForeignKey("result_bundles.id"), index=True)
    kind: Mapped[Code]
    pin: Mapped[Code]
    original_name: Mapped[str] = mapped_column(String(255))
    uploaded_at: Mapped[At]
    exported_at: Mapped[At | None]
    uploader_id: Mapped[BigInt] = mapped_column(ForeignKey("users.id"), index=True)
    row_count: Mapped[int | None]
    status: Mapped[Code]
    temp_path: Mapped[str | None] = mapped_column(String(255))
    file_deleted_at: Mapped[At | None]


class ResultFileError(Base):
    __tablename__ = "result_file_errors"
    __table_args__ = table_args()

    id: Mapped[Pk]
    file_id: Mapped[BigInt] = mapped_column(ForeignKey("result_files.id"), index=True)
    error_no: Mapped[int]
    row_no: Mapped[int | None]
    column_name: Mapped[str | None] = mapped_column(String(100))
    code: Mapped[str] = mapped_column(String(30))
    reason: Mapped[str] = mapped_column(String(500))


class ActivePeriod(Base):
    __tablename__ = "active_periods"
    __table_args__ = table_args()

    period_start: Mapped[At] = mapped_column(primary_key=True)
    period_end: Mapped[At]
    bundle_id: Mapped[BigInt] = mapped_column(ForeignKey("result_bundles.id"), index=True)
    latest_file_id: Mapped[BigInt] = mapped_column(ForeignKey("result_files.id"), index=True)
    hourly_file_id: Mapped[BigInt] = mapped_column(ForeignKey("result_files.id"), index=True)
    ordered_at: Mapped[At]
    order_file_id: Mapped[BigInt] = mapped_column(ForeignKey("result_files.id"), index=True)
    applied_at: Mapped[At]


class BinLatestRow(Base):
    __tablename__ = "bin_latest_rows"
    __table_args__ = table_args()

    period_start: Mapped[At] = mapped_column(primary_key=True)
    period_end: Mapped[At] = mapped_column(primary_key=True)
    zone_id: Mapped[BinId]
    zone_name: Mapped[Name]
    bin_id: Mapped[BinId] = mapped_column(primary_key=True)
    bin_name: Mapped[Name]
    bin_type: Mapped[BinId]
    measured_at: Mapped[At | None]
    last_collected_at: Mapped[At | None]
    fill_pct: Mapped[Percent | None]
    threshold_pct: Mapped[Percent]
    is_over_threshold: Mapped[bool | None]
    saved_file_id: Mapped[BigInt] = mapped_column(ForeignKey("result_files.id"), index=True)


class BinHourlyRow(Base):
    __tablename__ = "bin_hourly_rows"
    __table_args__ = table_args()

    period_start: Mapped[At] = mapped_column(primary_key=True)
    period_end: Mapped[At] = mapped_column(primary_key=True)
    zone_id: Mapped[BinId]
    zone_name: Mapped[Name]
    bin_id: Mapped[BinId] = mapped_column(primary_key=True)
    bin_name: Mapped[Name]
    hour_start: Mapped[At] = mapped_column(primary_key=True)
    measurement_count: Mapped[int]
    over_count: Mapped[int]
    avg_fill_pct: Mapped[Percent | None]  # 0건이면 빔
    saved_file_id: Mapped[BigInt] = mapped_column(ForeignKey("result_files.id"), index=True)
