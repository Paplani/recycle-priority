"""원본 (설계.md 3.4절)"""

from sqlalchemy import ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import At, Base, BigInt, BinId, CreatedAt, Name, Percent, Pk, table_args


class RawFile(Base):
    __tablename__ = "raw_files"
    __table_args__ = table_args()

    id: Mapped[Pk]
    file_name: Mapped[str] = mapped_column(String(255), unique=True)
    sha256: Mapped[str] = mapped_column(String(64))
    row_count: Mapped[int]
    first_loaded_at: Mapped[At]  # 바뀌지 않음
    loaded_at: Mapped[At]


class RawLoadError(Base):
    __tablename__ = "raw_load_errors"
    __table_args__ = table_args()

    id: Mapped[Pk]
    file_id: Mapped[BigInt] = mapped_column(ForeignKey("raw_files.id"), index=True)
    row_no: Mapped[int]
    raw_text: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[CreatedAt]


class RawBin(Base):
    __tablename__ = "raw_bins"
    __table_args__ = table_args()

    id: Mapped[Pk]
    file_id: Mapped[BigInt] = mapped_column(ForeignKey("raw_files.id"), index=True)
    row_no: Mapped[int]
    bin_id: Mapped[BinId] = mapped_column(unique=True)
    bin_name: Mapped[Name]
    zone_id: Mapped[BinId]
    zone_name: Mapped[Name]
    bin_type: Mapped[BinId]
    threshold_pct: Mapped[Percent]
    loaded_at: Mapped[At]


class RawBinMeasurement(Base):
    __tablename__ = "raw_bin_measurements"
    __table_args__ = table_args(Index(None, "bin_id", "measured_at"))

    id: Mapped[Pk]
    file_id: Mapped[BigInt] = mapped_column(ForeignKey("raw_files.id"), index=True)
    row_no: Mapped[int]
    measurement_id: Mapped[BinId] = mapped_column(index=True)  # 겹칠 수 있음
    bin_id: Mapped[BinId] = mapped_column(ForeignKey("raw_bins.bin_id"))
    measured_at: Mapped[At] = mapped_column(index=True)
    fill_pct: Mapped[Percent] = mapped_column(index=True)
    loaded_at: Mapped[At]


class RawBinCollection(Base):
    __tablename__ = "raw_bin_collections"
    __table_args__ = table_args(Index(None, "bin_id", "collected_at"))

    id: Mapped[Pk]
    file_id: Mapped[BigInt] = mapped_column(ForeignKey("raw_files.id"), index=True)
    row_no: Mapped[int]
    collection_id: Mapped[BinId] = mapped_column(index=True)
    bin_id: Mapped[BinId] = mapped_column(ForeignKey("raw_bins.bin_id"))
    collected_at: Mapped[At] = mapped_column(index=True)
    loaded_at: Mapped[At]
