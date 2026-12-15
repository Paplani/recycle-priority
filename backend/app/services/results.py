"""전처리 결과 묶음: 만들기, 올리기, 보기, 취소, 반영, 쓰지 않는 Excel 지우기 (설계.md 3.3절, 4.6절)

묶음 줄을 FOR UPDATE로 잠가 같은 묶음의 올리기·반영·취소를 하나씩 한다(Chrome이 같은 요청을 다시 보내도 결과는 한 번).
오류로 끝나도 바뀐 상태(오류 파일, STALE, 버린 묶음)는 저장해야 하므로, 오류를 돌려받아 저장한 뒤에 던진다.
Excel 파일은 저장이 끝난 뒤에 지운다. 못 지우면 기록만 남기고 다음에 다시 지운다.
"""

import csv
import io
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.mysql import insert
from sqlalchemy.orm import Session

from app.core import clock
from app.core.config import get_settings
from app.core.db import transaction
from app.core.errors import AppError
from app.core.middleware import describe_error
from app.models import (
    ActivePeriod, BinHourlyRow, BinLatestRow, RawBin, ResultBundle, ResultFile, ResultFileError, User,
)  # fmt: skip
from app.services import result_excel as rx
from app.services.result_excel import KINDS, FileRejected, ResultSheet

logger = logging.getLogger("app")

OPEN = ("WAITING", "READY", "ERROR")  # 열린 묶음
LIVE = ("CHECKED", "ERROR")  # 묶음에서 그 종류의 지금 파일
KEEP = timedelta(hours=24)
ROW_MODELS = {"bin_latest": BinLatestRow, "bin_hourly": BinHourlyRow}
_REASON_LENGTH = 500
_NAME_LENGTH = 255


def storage_dir() -> Path:
    return get_settings().result_storage_dir


def _path(file: ResultFile) -> Path:
    assert file.temp_path is not None
    return storage_dir() / file.temp_path


# ---------- 묶음 찾기와 닫기 ----------


def _find_bundle(db: Session, bundle_id: int, user_id: int, lock: bool) -> ResultBundle:
    query = select(ResultBundle).where(ResultBundle.id == bundle_id)
    bundle = db.scalar(query.with_for_update() if lock else query)
    if bundle is None:
        raise AppError("NOT_FOUND")
    if bundle.owner_id != user_id:
        raise AppError("FORBIDDEN")
    return bundle


def _too_old(bundle: ResultBundle) -> bool:
    return bundle.status in OPEN and bundle.created_at <= clock.now_kst() - KEEP


def _files(db: Session, bundle_id: int, *statuses: str) -> list[ResultFile]:
    db.flush()  # autoflush를 껐으므로 바꾼 상태를 먼저 보낸다
    query = select(ResultFile).where(ResultFile.bundle_id == bundle_id)
    if statuses:
        query = query.where(ResultFile.status.in_(statuses))
    return list(db.scalars(query.order_by(ResultFile.id)))


def _drop_errors(db: Session, file_ids: list[int]) -> None:
    """파일이 버려지면 오류 줄도 지운다(설계.md 3.3절)."""
    if file_ids:
        db.execute(delete(ResultFileError).where(ResultFileError.file_id.in_(file_ids)))


def _close(db: Session, bundle: ResultBundle, status: str) -> None:
    """묶음을 닫는다(CANCELLED·STALE·REPLACED). 지금 파일은 버리고, Excel은 저장한 뒤에 지운다."""
    files = _files(db, bundle.id, *LIVE)
    for file in files:
        file.status = "DISCARDED"
    _drop_errors(db, [file.id for file in files])
    bundle.status = status


def discard_open(db: Session, user_id: int, status: str = "CANCELLED") -> int:
    """그 사람의 열린 묶음을 모두 버린다. 버린 수

    로그아웃은 CANCELLED, 새 묶음을 만들 때는 REPLACED(다른 창에서 결과 화면을 엶. 설계.md 4.6절, Q-207).
    """
    bundles = list(
        db.scalars(
            select(ResultBundle)
            .where(ResultBundle.owner_id == user_id, ResultBundle.status.in_(OPEN))
            .order_by(ResultBundle.id)
            .with_for_update()
        )
    )
    for bundle in bundles:
        _close(db, bundle, status)
    return len(bundles)


def closed_error(bundle: ResultBundle) -> AppError:
    """닫힌 묶음으로 온 올리기·반영. 다른 창에서 버린 묶음은 BUNDLE_REPLACED, 그 밖은 BUNDLE_EXPIRED"""
    return AppError("BUNDLE_REPLACED" if bundle.status == "REPLACED" else "BUNDLE_EXPIRED")


def expire_old() -> int:
    """24시간 지난 열린 묶음을 버린다(서버를 켤 때, 묶음을 만들 때, cleanup 명령). 버린 수"""
    with transaction() as db:
        bundles = list(
            db.scalars(
                select(ResultBundle)
                .where(ResultBundle.status.in_(OPEN), ResultBundle.created_at <= clock.now_kst() - KEEP)
                .order_by(ResultBundle.id)
                .with_for_update()
            )
        )
        for bundle in bundles:
            _close(db, bundle, "CANCELLED")
    return len(bundles)


def delete_unused_files() -> int:
    """쓰지 않는 Excel을 지운다. 열린 묶음의 통과한 파일과 지금 반영된 파일만 남긴다. 지운 수"""
    with transaction() as db:
        in_open = (
            select(ResultFile.id)
            .join(ResultBundle, ResultBundle.id == ResultFile.bundle_id)
            .where(ResultBundle.status.in_(OPEN), ResultFile.status == "CHECKED")
        )
        active = select(ActivePeriod.latest_file_id).union(select(ActivePeriod.hourly_file_id))
        files = list(
            db.scalars(
                select(ResultFile).where(
                    ResultFile.temp_path.is_not(None),
                    ResultFile.file_deleted_at.is_(None),
                    ResultFile.id.not_in(in_open),
                    ResultFile.id.not_in(active),
                )
            )
        )
        targets = [(file.id, _path(file)) for file in files]
    deleted = []
    for file_id, path in targets:
        try:
            path.unlink(missing_ok=True)
            deleted.append(file_id)
        except OSError as error:
            logger.warning("result file not deleted id=%s %s", file_id, type(error).__name__)
    if deleted:
        with transaction() as db:
            db.execute(
                update(ResultFile).where(ResultFile.id.in_(deleted)).values(file_deleted_at=clock.now_kst())
            )
    return len(deleted)


def tidy_after(action: str) -> None:
    """저장이 끝난 뒤 쓰지 않는 Excel을 지운다. 실패해도 응답은 바꾸지 않는다(요구사항 6절)."""
    try:
        delete_unused_files()
    except Exception as error:
        # 오류 글에는 SQL이 들어 있을 수 있어 종류와 난 곳만 남긴다(NFR-04).
        logger.error("result file cleanup failed after=%s %s", action, describe_error(error))


def startup_cleanup() -> None:
    """서버를 켤 때. 실패해도 서버는 켠다."""
    try:
        expire_old()
        delete_unused_files()
    except Exception as error:
        logger.error("result cleanup failed at startup %s", describe_error(error))


# ---------- 묶음 만들기 ----------


def create_bundle(user_id: int) -> dict[str, Any]:
    """앞의 열린 묶음은 REPLACED로 버린다. 한 사람에 열린 묶음은 하나다.

    24시간 지난 묶음은 그 전에 expire_old가 CANCELLED로 닫는다(BUNDLE_EXPIRED 그대로).
    """
    expire_old()
    with transaction() as db:
        # 같은 사람의 만들기를 하나씩 한다.
        db.scalar(select(User.id).where(User.id == user_id).with_for_update())
        discard_open(db, user_id, "REPLACED")
        bundle = ResultBundle(owner_id=user_id, status="WAITING")
        db.add(bundle)
        db.flush()
        result = {"id": bundle.id, "status": bundle.status}
    tidy_after("create")
    return result


# ---------- 올리기 ----------


def rejection(error: FileRejected, file_id: int | None) -> AppError:
    """검사에 걸린 응답. 줄 오류(행이 있거나 여럿)는 errors(앞 200개), error_count, file_id를 더한다.

    FILE_CONFLICT는 한 건이어도 줄 오류로 준다. 두 파일의 값을 errors[]에 담기 때문이다(설계.md 3.3절 검사 8).
    """
    first = error.problems[0]
    extra: dict[str, Any] = {}
    if len(error.problems) > 1 or first.row is not None or first.bin_id is not None:
        lines = []
        for problem in error.problems[: rx.SHOWN_ERRORS]:
            line = {
                "row": problem.row, "field": problem.column, "message": problem.reason,
                # FILE_CONFLICT만: 수거함과 두 파일의 값(설계.md 3.3절 검사 8)
                "bin_id": problem.bin_id, "latest_value": problem.latest_value, "hourly_value": problem.hourly_value,
            }  # fmt: skip
            lines.append({key: value for key, value in line.items() if value is not None})
        extra = {"errors": lines, "error_count": len(error.problems)}
        if file_id is not None:
            extra["file_id"] = file_id
    return AppError(error.code, message=error.message, field=first.column, row=first.row, **extra)


def _save_errors(db: Session, file: ResultFile, error: FileRejected) -> None:
    db.execute(
        insert(ResultFileError),
        [
            {
                "file_id": file.id, "error_no": number, "row_no": problem.row,
                "column_name": problem.column, "code": problem.code,
                "reason": problem.reason[:_REASON_LENGTH],
            }  # fmt: skip
            for number, problem in enumerate(error.problems, 1)
        ],
    )


def _read_saved(file: ResultFile, bin_ids: set[str] | None) -> ResultSheet:
    """저장한 Excel을 다시 읽는다. 없으면 OSError. bin_ids가 None이면 원본은 보지 않는다."""
    content = _path(file).read_bytes()
    return rx.check_file("saved.xlsx", len(content), content, file.kind, file.pin, bin_ids)


def _bundle_state(db: Session, bundle: ResultBundle) -> tuple[str, list[str]]:
    """(상태, 통과한 파일이 없는 종류)"""
    live = {file.kind: file for file in _files(db, bundle.id, *LIVE)}
    missing = [kind for kind in KINDS if kind not in live or live[kind].status != "CHECKED"]
    if any(file.status == "ERROR" for file in live.values()):
        return "ERROR", missing
    return ("WAITING" if missing else "READY"), missing


def _refresh(db: Session, bundle: ResultBundle, new_file: ResultFile, sheet: ResultSheet | None) -> list[str]:
    """올린 뒤 묶음의 상태, 기간, 순서를 다시 정한다. 통과한 파일이 없는 종류를 준다."""
    db.flush()
    status, missing = _bundle_state(db, bundle)
    bundle.status = status
    if sheet is not None:
        bundle.period_start, bundle.period_end = sheet.period_start, sheet.period_end
    elif len(missing) == len(KINDS):
        bundle.period_start = bundle.period_end = None
    if status == "READY":
        # 두 번째 파일이 검사를 통과해 들어온 시각과 그 파일의 번호(설계.md 3.3절)
        bundle.ordered_at, bundle.order_file_id = new_file.uploaded_at, new_file.id
    else:
        bundle.ordered_at = bundle.order_file_id = None
    return missing


def _period_applied(db: Session, bundle: ResultBundle) -> bool:
    """묶음의 기간이 이미 반영된 기간(active_periods)인지(설계.md 4.6절, Q-192). 기간이 아직 없으면 False.
    화면이 “이미 반영된 기간을 바꿉니다”와 반영 전 확인창에 쓴다. 잠그지 않고 읽기만 한다."""
    if bundle.period_start is None or bundle.period_end is None:
        return False
    found = db.scalar(
        select(ActivePeriod.period_start).where(
            ActivePeriod.period_start == bundle.period_start, ActivePeriod.period_end == bundle.period_end
        )
    )
    return found is not None


@dataclass
class Upload:
    kind: str
    pin: str
    name: str
    size: int
    content: bytes = field(repr=False)


def _usable(db: Session, bundle: ResultBundle) -> AppError | None:
    """올리기·반영을 받을 수 있는 묶음인지. 24시간 지난 묶음은 여기서 버린다."""
    if _too_old(bundle):
        _close(db, bundle, "CANCELLED")
        return AppError("BUNDLE_EXPIRED")
    if bundle.status not in OPEN:
        return closed_error(bundle)
    return None


def upload(bundle_id: int, user_id: int, data: Upload) -> dict[str, Any]:
    # 무거운 검사는 잠그기 전에 한다.
    with transaction() as db:
        bundle = _find_bundle(db, bundle_id, user_id, lock=False)
        if bundle.status not in OPEN:
            raise closed_error(bundle)
        bin_ids = set(db.scalars(select(RawBin.bin_id)))
    sheet: ResultSheet | None = None
    failed: FileRejected | None = None
    try:
        sheet = rx.check_file(data.name, data.size, data.content, data.kind, data.pin, bin_ids)
    except FileRejected as error:
        failed = error

    written: Path | None = None
    try:
        with transaction() as db:
            outcome = _upload_locked(db, bundle_id, user_id, data, sheet, failed, bin_ids)
            written = outcome.pop("_written", None)
    except BaseException:
        if written is not None:
            written.unlink(missing_ok=True)
        raise
    tidy_after("upload")
    if isinstance(outcome.get("_error"), AppError):
        raise outcome["_error"]
    return outcome


def _upload_locked(
    db: Session,
    bundle_id: int,
    user_id: int,
    data: Upload,
    sheet: ResultSheet | None,
    failed: FileRejected | None,
    bin_ids: set[str],
) -> dict[str, Any]:
    bundle = _find_bundle(db, bundle_id, user_id, lock=True)
    refused = _usable(db, bundle)
    if refused is not None:
        return {"_error": refused}

    # 같은 종류를 다시 올리면 앞 파일은 바뀐다. 새 파일이 오류여도 앞 파일로 돌아가지 않는다(Q-137).
    before = [file for file in _files(db, bundle.id, *LIVE) if file.kind == data.kind]
    for file in before:
        file.status = "REPLACED"
    _drop_errors(db, [file.id for file in before])

    now = clock.now_kst()
    new_file = ResultFile(
        bundle_id=bundle.id, kind=data.kind, pin=data.pin, original_name=data.name[:_NAME_LENGTH],
        uploaded_at=now, uploader_id=user_id, status="ERROR",
    )  # fmt: skip
    db.add(new_file)
    db.flush()

    # 8. 두 파일이 모이면
    if sheet is not None:
        other_kind = KINDS[1 - KINDS.index(data.kind)]
        others = [file for file in _files(db, bundle.id, "CHECKED") if file.kind == other_kind]
        if others:
            try:
                other = _read_saved(others[0], None)
            except (OSError, FileRejected):
                logger.warning("saved result file unreadable id=%s", others[0].id)
                _close(db, bundle, "CANCELLED")
                return {"_error": AppError("BUNDLE_EXPIRED")}
            pair = (sheet, other) if data.kind == "bin_latest" else (other, sheet)
            try:
                rx.check_pair(*pair, data.kind, data.name)
            except FileRejected as error:
                sheet, failed = None, error

    result: dict[str, Any] = {}
    if sheet is None:
        assert failed is not None
        _save_errors(db, new_file, failed)
        _refresh(db, bundle, new_file, None)
        result["_error"] = rejection(failed, new_file.id)
        return result

    name = f"{uuid.uuid4().hex}.xlsx"
    new_file.status, new_file.temp_path, new_file.row_count = "CHECKED", name, len(sheet.rows)
    missing = _refresh(db, bundle, new_file, sheet)
    db.flush()
    result.update(
        file_id=new_file.id,
        kind=data.kind,
        period={"start": sheet.period_start, "end": sheet.period_end},
        row_count=len(sheet.rows),
        preview=sheet.preview(),
        warnings=rx.warnings(sheet, bin_ids),
        bundle_status=bundle.status,
        missing_kinds=missing,
        period_applied=_period_applied(db, bundle),
    )
    # DB 일을 모두 끝낸 뒤에 쓴다. 저장(commit)에 실패하면 upload()가 지운다.
    directory = storage_dir()
    directory.mkdir(parents=True, exist_ok=True)
    temporary = directory / f".{name}.part"
    temporary.write_bytes(data.content)
    temporary.replace(directory / name)
    result["_written"] = directory / name
    return result


# ---------- 묶음 보기, 취소 ----------


def get_bundle(bundle_id: int, user_id: int) -> dict[str, Any]:
    with transaction() as db:
        bundle = _find_bundle(db, bundle_id, user_id, lock=False)
        files = [file for file in _files(db, bundle.id) if file.status not in ("REPLACED", "DISCARDED")]
        # 파일·코드별 개수 한 번으로 error_count(합)와 error_codes(겹치지 않게, 정렬)를 함께 만든다.
        counts: dict[int, int] = {}
        codes: dict[int, set[str]] = {}
        for file_id, code, count in db.execute(
            select(ResultFileError.file_id, ResultFileError.code, func.count())
            .where(ResultFileError.file_id.in_([file.id for file in files]))
            .group_by(ResultFileError.file_id, ResultFileError.code)
        ).all():
            counts[file_id] = counts.get(file_id, 0) + count
            codes.setdefault(file_id, set()).add(code)
        bin_ids = set(db.scalars(select(RawBin.bin_id)))
        passed = {file.kind for file in files if file.status in ("CHECKED", "APPLIED")}
        items = []
        for file in files:
            preview = warnings = None
            if file.status in ("CHECKED", "APPLIED") and file.temp_path and file.file_deleted_at is None:
                try:
                    sheet = _read_saved(file, None)
                    preview, warnings = sheet.preview(), rx.warnings(sheet, bin_ids)
                except (OSError, FileRejected):
                    logger.warning("saved result file unreadable id=%s", file.id)
            items.append(
                {
                    "file_id": file.id, "kind": file.kind, "pin": file.pin, "original_name": file.original_name,
                    "uploaded_at": file.uploaded_at, "status": file.status, "row_count": file.row_count,
                    "preview": preview, "warnings": warnings, "error_count": counts.get(file.id, 0),
                    "error_codes": sorted(codes.get(file.id, ())),
                }  # fmt: skip
            )
        period = None
        if bundle.period_start is not None and bundle.period_end is not None:
            period = {"start": bundle.period_start, "end": bundle.period_end}
        return {
            "id": bundle.id,
            "status": bundle.status,
            "period": period,
            "period_applied": _period_applied(db, bundle),
            "files": items,
            "missing_kinds": [kind for kind in KINDS if kind not in passed],
        }


def cancel(bundle_id: int, user_id: int) -> None:
    """취소와 나가기. 이미 닫힌 묶음(반영이 먼저 끝난 것 포함)은 아무것도 바꾸지 않는다(Q-138)."""
    with transaction() as db:
        bundle = _find_bundle(db, bundle_id, user_id, lock=True)
        if bundle.status in OPEN:
            _close(db, bundle, "CANCELLED")
    tidy_after("cancel")


# ---------- 반영 ----------


def apply(bundle_id: int, user_id: int) -> dict[str, Any]:
    with transaction() as db:
        outcome = _apply_locked(db, bundle_id, user_id)
    tidy_after("apply")
    if isinstance(outcome, AppError):
        raise outcome
    return outcome


def _period_out(bundle: ResultBundle) -> dict[str, datetime | None]:
    return {"start": bundle.period_start, "end": bundle.period_end}


def _apply_locked(db: Session, bundle_id: int, user_id: int) -> dict[str, Any] | AppError:
    bundle = _find_bundle(db, bundle_id, user_id, lock=True)
    if bundle.status == "APPLIED":
        # 같은 반영 요청이 다시 옴(Chrome이 다시 보냄). 결과는 한 번만 바꾼다.
        return {"already_applied": True, "period": _period_out(bundle)}
    if bundle.status == "STALE":
        return AppError("STALE_UPLOAD")
    refused = _usable(db, bundle)
    if refused is not None:
        return refused
    if bundle.status != "READY":
        return AppError("BUNDLE_INCOMPLETE")

    # 1. 두 파일을 다시 검사한다(원본이 바뀌었을 수 있다).
    files = {file.kind: file for file in _files(db, bundle.id, "CHECKED")}
    bin_ids = set(db.scalars(select(RawBin.bin_id)))
    sheets: dict[str, ResultSheet] = {}
    for kind in KINDS:
        file = files[kind]
        try:
            sheets[kind] = _read_saved(file, bin_ids)
        except OSError:
            logger.warning("saved result file unreadable id=%s", file.id)
            _close(db, bundle, "CANCELLED")
            return AppError("BUNDLE_EXPIRED")
        except FileRejected as error:
            return _fail_on_apply(db, bundle, file, error)
    order_file = next(file for file in files.values() if file.id == bundle.order_file_id)
    try:
        rx.check_pair(sheets["bin_latest"], sheets["bin_hourly"], order_file.kind, order_file.original_name)
    except FileRejected as error:
        return _fail_on_apply(db, bundle, order_file, error)

    # 2. 그 기간 줄을 먼저 잠근다. 대시보드는 이 줄을 읽는 잠금으로 잡으므로 옛 숫자와 새 숫자가 섞이지 않는다.
    start, end = bundle.period_start, bundle.period_end
    assert start is not None and end is not None and bundle.ordered_at is not None
    now = clock.now_kst()
    values = {
        "period_end": end, "bundle_id": bundle.id, "latest_file_id": files["bin_latest"].id,
        "hourly_file_id": files["bin_hourly"].id, "ordered_at": bundle.ordered_at,
        "order_file_id": bundle.order_file_id, "applied_at": now,
    }  # fmt: skip
    created = db.execute(insert(ActivePeriod).prefix_with("IGNORE").values(period_start=start, **values)).rowcount == 1
    current = db.scalars(
        select(ActivePeriod).where(ActivePeriod.period_start == start).with_for_update()
    ).one()

    # 3. 더 늦게 올린 것이 먼저 반영됐으면
    if not created and (current.ordered_at, current.order_file_id) > (bundle.ordered_at, bundle.order_file_id):
        _close(db, bundle, "STALE")
        return AppError("STALE_UPLOAD")

    # 4. 종류별로 지금 줄과 비교한다. 모두 같으면 줄을 그대로 둔다.
    changed = []
    for kind in KINDS:
        model = ROW_MODELS[kind]
        old = [] if created else list(db.scalars(select(model).where(model.period_start == start)))
        if created or not rx.same_rows(kind, sheets[kind].rows, old):
            changed.append(kind)
    for kind in changed:
        model = ROW_MODELS[kind]
        db.execute(delete(model).where(model.period_start == start))
        rows = [{**row, "saved_file_id": files[kind].id} for row in sheets[kind].rows]
        db.execute(insert(model), rows)

    # 5. 지금 쓰는 묶음을 바꾼다.
    if not created:
        for name, value in values.items():
            setattr(current, name, value)
    bundle.status, bundle.applied_at = "APPLIED", now
    for file in files.values():
        file.status = "APPLIED"
    return {"already_applied": not changed, "period": _period_out(bundle)}


def _fail_on_apply(db: Session, bundle: ResultBundle, file: ResultFile, error: FileRejected) -> AppError:
    """다시 검사에서 걸림. 그 파일을 오류로 바꾸고 묶음은 오류가 된다."""
    file.status = "ERROR"
    _save_errors(db, file, error)
    db.flush()
    bundle.status = "ERROR"
    bundle.ordered_at = bundle.order_file_id = None
    return rejection(error, file.id)


# ---------- 반영된 결과 ----------


def current() -> dict[str, Any]:
    """기간마다 지금 쓰는 결과. 최근 기간부터"""
    with transaction() as db:
        periods = list(db.scalars(select(ActivePeriod).order_by(ActivePeriod.period_start.desc())))
        ids = {period.latest_file_id for period in periods} | {period.hourly_file_id for period in periods}
        files = {file.id: file for file in db.scalars(select(ResultFile).where(ResultFile.id.in_(ids)))}

        def describe(file_id: int) -> dict[str, Any]:
            file = files[file_id]
            return {"original_name": file.original_name, "uploaded_at": file.uploaded_at}

        return {
            "items": [
                {
                    "period": {"start": period.period_start, "end": period.period_end},
                    "applied_at": period.applied_at,
                    "latest": describe(period.latest_file_id),
                    "hourly": describe(period.hourly_file_id),
                }
                for period in periods
            ]
        }


PAGE_SIZE = 20


def rows(
    kind: str, period_start: datetime | None, zone_id: str | None, bin_id: str | None, page: int
) -> dict[str, Any]:
    """반영된 줄. 원문의 칸 이름 그대로. 최근 기간부터, 수거함 ID 순"""
    model = ROW_MODELS[kind]
    conditions = []
    if period_start is not None:
        conditions.append(model.period_start == period_start)
    if zone_id is not None:
        conditions.append(model.zone_id == zone_id)
    if bin_id is not None:
        conditions.append(model.bin_id == bin_id)
    order = [model.period_start.desc(), model.bin_id]
    if kind == "bin_hourly":
        order.append(BinHourlyRow.hour_start)
    with transaction() as db:
        total = db.scalar(select(func.count()).select_from(model).where(*conditions)) or 0
        found = db.scalars(
            select(model).where(*conditions).order_by(*order).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE)
        )
        items = [rx.out_row(kind, row) for row in found]
    return {"items": items, "total": total, "page": page, "size": PAGE_SIZE}


_CSV_HEAD = ("error_no", "row", "column", "reason")


def _cell(value: Any) -> str:
    """Excel이 식으로 읽지 않게 한다."""
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def errors_csv(file_id: int, user_id: int) -> bytes:
    """오류 줄 CSV (UTF-8 BOM). 오류 파일만 있다."""
    with transaction() as db:
        file = db.get(ResultFile, file_id)
        if file is None:
            raise AppError("NOT_FOUND")
        owner = db.scalar(select(ResultBundle.owner_id).where(ResultBundle.id == file.bundle_id))
        if owner != user_id:
            raise AppError("FORBIDDEN")
        if file.status != "ERROR":
            raise AppError("NOT_FOUND")
        lines = list(
            db.scalars(
                select(ResultFileError).where(ResultFileError.file_id == file_id).order_by(ResultFileError.error_no)
            )
        )
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\r\n")
    writer.writerow(_CSV_HEAD)
    for line in lines:
        writer.writerow([line.error_no, line.row_no or "", _cell(line.column_name), _cell(line.reason)])
    return ("﻿" + out.getvalue()).encode("utf-8")
