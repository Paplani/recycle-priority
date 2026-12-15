"""CSV를 주는 주소가 함께 쓰는 응답(설계.md 4.9절). 주소는 없다."""

from typing import Any
from urllib.parse import quote

from fastapi.responses import JSONResponse, Response

from app.schemas.common import NoRowsOut
from app.services.export_csv import CsvFile

# 설명서의 200: 파일 또는 0줄 JSON
CSV_OR_NO_ROWS: dict[int | str, dict[str, Any]] = {
    200: {
        "model": NoRowsOut,
        "content": {"text/csv": {"schema": {"type": "string"}}},
        "description": 'CSV (UTF-8 BOM). 받을 줄이 없으면 파일 대신 {"row_count": 0}',
    }
}


def csv_response(file: CsvFile | None) -> Response:
    """file이 None이면 받을 줄이 없는 것이다. 머리글만 있는 파일은 주지 않는다."""
    headers = {"Cache-Control": "no-store"}
    if file is None:
        return JSONResponse(NoRowsOut().model_dump(), headers=headers)
    headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(file.name, safe='')}"
    return Response(file.content, media_type="text/csv; charset=utf-8", headers=headers)
