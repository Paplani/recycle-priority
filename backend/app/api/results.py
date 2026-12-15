"""전처리 결과 관리(설계.md 4.6절). 업무 규칙은 services/results.py에 있다."""

import re
from typing import Annotated, Any

from fastapi import Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from starlette.datastructures import FormData, UploadFile

from app.core.auth import require_permission
from app.core.error_codes import ERRORS, MSG_MISSING, MSG_NOT_ALLOWED_FIELD
from app.core.errors import AppError
from app.core.openapi import error_responses
from app.core.route import new_router
from app.schemas.common import KstDateTime, NoFields, PageNumber
from app.schemas.result_admin import ApplyOut, BundleCreated, BundleOut, CurrentOut, RowPage, UploadOut
from app.services import results
from app.services.result_excel import KINDS, MAX_BYTES
from app.services.sessions import CurrentLogin

router = new_router("/api/admin/results", "전처리 결과")

CanCreate = Annotated[CurrentLogin, Depends(require_permission("RESULTS", "CREATE"))]
CanRead = Annotated[CurrentLogin, Depends(require_permission("RESULTS", "READ"))]
CanApply = Annotated[CurrentLogin, Depends(require_permission("RESULTS", "APPLY"))]
CanDownload = Annotated[CurrentLogin, Depends(require_permission("RESULTS", "DOWNLOAD"))]

_READ = ("UNAUTHENTICATED", "FORBIDDEN", "INTERNAL_ERROR")
_SAVE = ("VALIDATION_ERROR", "UNAUTHENTICATED", "CSRF_INVALID", "FORBIDDEN", "INTERNAL_ERROR")
_FILE_CHECKS = (
    "FILE_TYPE", "FILE_TOO_LARGE", "ROW_LIMIT", "FILE_READ", "PIN_MISMATCH", "SHEET_MISSING", "KIND_MISMATCH",
    "HEADER_MISSING",
    "EMPTY_FILE", "PERIOD_INVALID", "PERIOD_LENGTH", "MASTER_EMPTY", "ROW_INVALID", "UNKNOWN_BIN",
    "HOUR_INVALID", "PERIOD_MISMATCH", "FILE_CONFLICT",
)  # fmt: skip
_CHUNK = 1024 * 1024  # 올린 파일을 이만큼씩 읽는다
_FIELD_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,49}")
_FORM_FIELDS = ("kind", "pin", "file")
_MULTIPART = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": list(_FORM_FIELDS),
                    "properties": {
                        "kind": {"type": "string", "enum": list(KINDS), "description": "결과 종류"},
                        "pin": {"type": "string", "enum": list(KINDS), "description": "고른 Pin"},
                        "file": {"type": "string", "format": "binary", "description": "결과 Excel(.xlsx, 10MB 이하)"},
                    },
                }
            }
        },
    }
}


@router.post(
    "/bundles", status_code=201, response_model=BundleCreated, responses=error_responses(*_SAVE)
)
def create_bundle(login: CanCreate, body: NoFields = None) -> Any:
    return results.create_bundle(login.user_id)


def _file_name(upload: UploadFile) -> str:
    """브라우저가 경로를 붙여 보내도 이름만 쓴다."""
    return (upload.filename or "").replace("\\", "/").rsplit("/", 1)[-1]


async def _read_form(form: FormData) -> results.Upload:
    """kind, pin, file만 받는다. 틀린 칸은 모두 알린다(Q-112, Q-114)."""
    problems: list[tuple[str | None, str]] = []
    invalid = ERRORS["VALIDATION_ERROR"].message

    def one(name: str) -> Any:
        values = form.getlist(name)
        if not values or values == [""]:
            problems.append((name, MSG_MISSING))
            return None
        if len(values) > 1:
            problems.append((name, invalid))
            return None
        return values[0]

    kind, pin, upload = one("kind"), one("pin"), one("file")
    for name, value in (("kind", kind), ("pin", pin)):
        if value is not None and value not in KINDS:
            problems.append((name, invalid))
    if upload is not None and not isinstance(upload, UploadFile):
        problems.append(("file", invalid))
    elif upload is not None and not _file_name(upload):
        problems.append(("file", MSG_MISSING))
    for name in dict.fromkeys(form.keys()):
        if name not in _FORM_FIELDS:
            problems.append((name if _FIELD_NAME.fullmatch(name) else None, MSG_NOT_ALLOWED_FIELD))
    if problems:
        field, message = problems[0]
        extra: dict[str, Any] = {}
        if len(problems) > 1:
            extra["errors"] = [
                {**({"field": name} if name else {}), "message": text} for name, text in problems
            ]
        raise AppError("VALIDATION_ERROR", message=message, field=field, **extra)
    size, content = await _read_upload(upload)
    return results.Upload(kind, pin, _file_name(upload), size, content)


async def _read_upload(upload: UploadFile) -> tuple[int, bytes]:
    """(받은 전체 바이트 수, 담은 내용). 나눠 읽고 10MB+1바이트까지만 담는다.

    10MB가 넘어도 끝까지 받고(나머지는 세기만 하고 버림) 검사에서 400 FILE_TOO_LARGE를 준다.
    """
    kept = bytearray()
    size = 0
    while chunk := await upload.read(_CHUNK):
        size += len(chunk)
        room = MAX_BYTES + 1 - len(kept)
        if room > 0:
            kept += chunk[:room]
    return size, bytes(kept)


@router.post(
    "/bundles/{bundle_id}/files",
    response_model=UploadOut,
    responses=error_responses(*_SAVE, *_FILE_CHECKS, "NOT_FOUND", "BUNDLE_EXPIRED", "BUNDLE_REPLACED"),
    openapi_extra=_MULTIPART,
)
async def upload_file(bundle_id: int, request: Request, login: CanCreate) -> Any:
    # 로그인·CSRF·권한을 본 뒤에 본문을 읽는다. 깨진 본문도 그 뒤에 400이다.
    form = await request.form()
    try:
        data = await _read_form(form)
    finally:
        await form.close()
    return await run_in_threadpool(results.upload, bundle_id, login.user_id, data)


@router.get(
    "/bundles/{bundle_id}",
    response_model=BundleOut,
    responses=error_responses("VALIDATION_ERROR", "NOT_FOUND", *_READ),
)
def get_bundle(bundle_id: int, login: CanRead) -> Any:
    return results.get_bundle(bundle_id, login.user_id)


@router.delete(
    "/bundles/{bundle_id}", status_code=204, responses=error_responses(*_SAVE, "NOT_FOUND")
)
def cancel_bundle(bundle_id: int, login: CanCreate, body: NoFields = None) -> None:
    results.cancel(bundle_id, login.user_id)


@router.post(
    "/bundles/{bundle_id}/apply",
    response_model=ApplyOut,
    responses=error_responses(
        *_SAVE, *_FILE_CHECKS, "NOT_FOUND", "BUNDLE_EXPIRED", "BUNDLE_REPLACED", "BUNDLE_INCOMPLETE", "STALE_UPLOAD"
    ),
)
def apply_bundle(bundle_id: int, login: CanApply, body: NoFields = None) -> Any:
    return results.apply(bundle_id, login.user_id)


@router.get("/current", response_model=CurrentOut, responses=error_responses(*_READ))
def get_current(login: CanRead) -> Any:
    return results.current()


_ROW_ERRORS = error_responses("VALIDATION_ERROR", "INVALID_DATETIME", "INVALID_FILTER", *_READ)


def _rows(kind: str, period_start, zone_id, bin_id, page) -> dict[str, Any]:
    return results.rows(kind, period_start, zone_id, bin_id, page)


@router.get("/rows/latest", response_model=RowPage, responses=_ROW_ERRORS)
def list_latest_rows(
    login: CanRead,
    period_start: KstDateTime | None = None,
    zone_id: str | None = None,
    bin_id: str | None = None,
    page: PageNumber = 1,
) -> Any:
    return _rows("bin_latest", period_start, zone_id, bin_id, page)


@router.get("/rows/hourly", response_model=RowPage, responses=_ROW_ERRORS)
def list_hourly_rows(
    login: CanRead,
    period_start: KstDateTime | None = None,
    zone_id: str | None = None,
    bin_id: str | None = None,
    page: PageNumber = 1,
) -> Any:
    return _rows("bin_hourly", period_start, zone_id, bin_id, page)


@router.get(
    "/files/{file_id}/errors.csv",
    response_class=Response,
    responses={
        200: {"content": {"text/csv": {}}, "description": "error_no,row,column,reason (UTF-8 BOM)"},
        **error_responses("VALIDATION_ERROR", "NOT_FOUND", *_READ),
    },
)
def download_errors(file_id: int, login: CanDownload) -> Response:
    content = results.errors_csv(file_id, login.user_id)
    return Response(
        content,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="errors_{file_id}.csv"',
            "Cache-Control": "no-store",
        },
    )
