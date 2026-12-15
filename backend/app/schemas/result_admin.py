"""전처리 결과 관리의 출력(설계.md 4.6절)"""

from typing import Literal

from pydantic import BaseModel

from app.schemas.common import KstDateTime, Page

Kind = Literal["bin_latest", "bin_hourly"]
BundleStatus = Literal["WAITING", "READY", "ERROR", "CANCELLED", "APPLIED", "STALE", "REPLACED"]  # REPLACED: Q-207
FileStatus = Literal["CHECKED", "ERROR", "APPLIED", "REPLACED", "DISCARDED"]
# 결과 한 줄. 원문의 칸 이름 그대로. 시각과 소수는 글자, 초과 여부는 0·1, 건수는 숫자
ResultRow = dict[str, str | int | None]


class PeriodOut(BaseModel):
    start: KstDateTime
    end: KstDateTime


class Warnings(BaseModel):
    """알리기만 한다(Q-35). 최신 상태 파일은 missing_bins, 시간대 파일은 missing_hour_rows"""

    missing_bins: list[str]
    missing_hour_rows: int | None


class BundleCreated(BaseModel):
    id: int
    status: BundleStatus


class UploadOut(BaseModel):
    file_id: int
    kind: Kind
    period: PeriodOut
    row_count: int
    preview: list[ResultRow]
    warnings: Warnings
    bundle_status: BundleStatus
    missing_kinds: list[Kind]
    period_applied: bool  # 묶음의 기간이 이미 반영된 기간인지(Q-192). 아니거나 기간이 없으면 false


class BundleFileOut(BaseModel):
    file_id: int
    kind: Kind
    pin: Kind
    original_name: str
    uploaded_at: KstDateTime
    status: FileStatus
    row_count: int | None
    preview: list[ResultRow] | None
    warnings: Warnings | None
    error_count: int
    error_codes: list[str]  # 그 파일 오류(result_file_errors)의 코드. 겹치지 않게 정렬, 없으면 [] (Q-149)


class BundleOut(BaseModel):
    id: int
    status: BundleStatus
    period: PeriodOut | None
    period_applied: bool  # 묶음의 기간이 이미 반영된 기간인지(Q-192). 아니거나 기간이 없으면 false
    files: list[BundleFileOut]
    missing_kinds: list[Kind]


class ApplyOut(BaseModel):
    already_applied: bool
    period: PeriodOut


class FileRef(BaseModel):
    original_name: str
    uploaded_at: KstDateTime


class CurrentItem(BaseModel):
    period: PeriodOut
    applied_at: KstDateTime
    latest: FileRef
    hourly: FileRef


class CurrentOut(BaseModel):
    items: list[CurrentItem]


RowPage = Page[ResultRow]
