"""전처리 결과 올리기·반영 (설계.md 3.3·4.6절, S-04, S-06, S-07, 더-05, 더-12, Q-137, Q-138)"""

import csv as csv_module
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from decimal import Decimal
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select, text, update

from app import cli
from app.core import clock
from app.core.config import get_settings
from app.core.db import transaction
from app.models import (
    ActivePeriod, BinHourlyRow, BinLatestRow, RawBin, RawBinCollection, RawBinMeasurement, RawFile,
    RawLoadError, ResultBundle, ResultFile, ResultFileError,
)  # fmt: skip
from app.services import periods, results
from app.services.result_excel import COLUMNS, MAX_BYTES
from tests.conftest import RESULT_MODELS, lock_wait_session
from tests.xlsx_tools import (
    DAY28, END, SAMPLE_DIR, START, SYNCBOX_DIR, hourly_line, hourly_rows, latest_line, many_rows, xlsx,
)  # fmt: skip

BASE = "/api/admin/results"
RAW_MODELS = (RawBinMeasurement, RawBinCollection, RawBin, RawLoadError, RawFile)
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
FORBIDDEN = {"code": "FORBIDDEN", "message": "권한이 없습니다"}
EXPIRED = {"code": "BUNDLE_EXPIRED", "message": "올리던 파일이 없어졌습니다. 다시 올려 주세요"}
REPLACED = {"code": "BUNDLE_REPLACED", "message": "다른 창에서 결과 화면을 열어 이 창의 파일이 버려졌습니다. 다시 올려 주세요"}  # Q-207
INCOMPLETE = {"code": "BUNDLE_INCOMPLETE", "message": "두 파일이 모두 필요합니다"}
STALE = {"code": "STALE_UPLOAD", "message": "다른 관리자가 이 기간을 먼저 반영해, 올린 파일은 버렸습니다."}  # Q-207

LATEST = xlsx([latest_line(), latest_line("B002", fill="90", over="1")])
HOURLY = xlsx(hourly_rows(), kind="bin_hourly")
LATEST_CHANGED = xlsx([latest_line(fill="60.5"), latest_line("B002", fill="90", over="1")])


# ---------- 준비 ----------


@pytest.fixture
def storage(tmp_path, monkeypatch):
    folder = tmp_path / "results"
    monkeypatch.setattr(get_settings(), "result_storage_dir", folder)
    return folder


@pytest.fixture
def result_db(make_user, storage):
    """끝나면 결과와 원본을 지운다(회원보다 먼저)."""
    yield
    with transaction() as db:
        for model in (*RESULT_MODELS, *RAW_MODELS):
            db.execute(delete(model))


@pytest.fixture
def raw_bins(result_db):
    """원본 수거함 B001, B002"""
    now = datetime(2026, 12, 1)
    with transaction() as db:
        file = RawFile(file_name="master.csv", sha256="0" * 64, row_count=2, first_loaded_at=now, loaded_at=now)
        db.add(file)
        db.flush()
        for number, bin_id in enumerate(("B001", "B002"), 2):
            db.add(
                RawBin(
                    file_id=file.id, row_no=number, bin_id=bin_id, bin_name=f"{bin_id} 이름", zone_id="PZ001",
                    zone_name="새봄", bin_type="종이팩", threshold_pct=Decimal(80), loaded_at=now,
                )  # fmt: skip
            )


@pytest.fixture
def admin(make_user, browser, raw_bins):
    make_user("admin1", role="SUPER")
    return browser("admin1")


def new_bundle(who) -> int:
    answer = who.send("POST", f"{BASE}/bundles")
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def put_file(who, bundle_id: int, kind: str, content: bytes, name: str | None = None, pin: str | None = None, csrf=None):
    files = {"file": (name or f"{kind}.xlsx", content, XLSX_TYPE)}
    headers = {"X-CSRF-Token": who.csrf if csrf is None else csrf}
    form = {"kind": kind, "pin": pin or kind}
    return who.client.post(f"{BASE}/bundles/{bundle_id}/files", data=form, files=files, headers=headers)


def get_bundle(who, bundle_id: int):
    return who.get(f"{BASE}/bundles/{bundle_id}")


def apply(who, bundle_id: int):
    return who.send("POST", f"{BASE}/bundles/{bundle_id}/apply")


def cancel(who, bundle_id: int):
    return who.send("DELETE", f"{BASE}/bundles/{bundle_id}")


def ready_bundle(who, latest: bytes = LATEST, hourly: bytes = HOURLY, names=("bin_latest.xlsx", "bin_hourly.xlsx")) -> int:
    bundle_id = new_bundle(who)
    for kind, content, name in zip(("bin_latest", "bin_hourly"), (latest, hourly), names, strict=True):
        answer = put_file(who, bundle_id, kind, content, name)
        assert answer.status_code == 200, answer.text
    return bundle_id


def all_rows(model) -> list:
    with transaction() as db:
        return list(db.scalars(select(model).order_by(*model.__table__.primary_key.columns)))


def bundle_status(bundle_id: int) -> str:
    with transaction() as db:
        return db.get(ResultBundle, bundle_id).status


def stored(storage) -> list[str]:
    return sorted(path.name for path in storage.glob("*.xlsx")) if storage.exists() else []


# ---------- 기본 흐름 ----------


def test_묶음을_만들고_올리고_반영한다(admin, storage):
    bundle_id = new_bundle(admin)
    assert get_bundle(admin, bundle_id).json() == {
        "id": bundle_id, "status": "WAITING", "period": None, "period_applied": False, "files": [],
        "missing_kinds": ["bin_latest", "bin_hourly"],
    }  # fmt: skip

    answer = put_file(admin, bundle_id, "bin_latest", LATEST)
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert isinstance(body["file_id"], int)
    assert {key: body[key] for key in ("kind", "period", "row_count", "bundle_status", "missing_kinds")} == {
        "kind": "bin_latest", "period": {"start": START, "end": END}, "row_count": 2,
        "bundle_status": "WAITING", "missing_kinds": ["bin_hourly"],
    }  # fmt: skip
    assert body["warnings"] == {"missing_bins": [], "missing_hour_rows": None}
    assert body["preview"][1] == {
        "period_start": START, "period_end": END, "zone_id": "PZ001", "zone_name": "새봄", "bin_id": "B002",
        "bin_name": "B002 이름", "bin_type": "종이팩", "measured_at": "2026-11-28 01:00:00",
        "last_collected_at": None, "fill_pct": "90", "threshold_pct": "80", "is_over_threshold": 1,
    }  # fmt: skip
    assert len(stored(storage)) == 1

    answer = put_file(admin, bundle_id, "bin_hourly", HOURLY)
    assert answer.json()["bundle_status"] == "READY" and answer.json()["missing_kinds"] == []
    assert answer.json()["warnings"] == {"missing_bins": [], "missing_hour_rows": 0}
    shown = get_bundle(admin, bundle_id).json()
    assert shown["status"] == "READY" and shown["period"] == {"start": START, "end": END}
    assert [(f["kind"], f["status"], f["row_count"], f["error_count"]) for f in shown["files"]] == [
        ("bin_latest", "CHECKED", 2, 0), ("bin_hourly", "CHECKED", 24, 0),
    ]  # fmt: skip
    assert shown["files"][1]["preview"][0]["avg_fill_pct"] == "70.5"
    assert shown["files"][0]["original_name"] == "bin_latest.xlsx" and shown["files"][0]["pin"] == "bin_latest"

    answer = apply(admin, bundle_id)
    assert (answer.status_code, answer.json()) == (
        200, {"already_applied": False, "period": {"start": START, "end": END}}
    )
    assert len(all_rows(BinLatestRow)) == 2 and len(all_rows(BinHourlyRow)) == 24
    assert get_bundle(admin, bundle_id).json()["status"] == "APPLIED"
    current = admin.get(f"{BASE}/current").json()["items"]
    assert [(item["period"], item["latest"]["original_name"], item["hourly"]["original_name"]) for item in current] == [
        ({"start": START, "end": END}, "bin_latest.xlsx", "bin_hourly.xlsx")
    ]
    dashboard = admin.get(f"/api/dashboard?period_start={START}").json()
    assert dashboard["kpi"] == {"over_bins": 1, "over_count": 2}
    # 지금 반영된 Excel은 남긴다.
    assert len(stored(storage)) == 2


def test_한_사람에_열린_묶음은_하나다(admin, storage):
    first = new_bundle(admin)
    put_file(admin, first, "bin_latest", LATEST)
    second = new_bundle(admin)
    # 다른 창에서 결과 화면을 열어 버린 앞 묶음은 REPLACED이고 올리기·반영은 BUNDLE_REPLACED(Q-207)
    assert get_bundle(admin, first).json()["status"] == "REPLACED"
    assert get_bundle(admin, first).json()["files"] == []
    assert get_bundle(admin, second).json()["status"] == "WAITING"
    assert bundle_status(first) == "REPLACED"
    assert stored(storage) == []
    assert (put_file(admin, first, "bin_latest", LATEST).status_code, put_file(admin, first, "bin_latest", LATEST).json()) == (404, REPLACED)
    assert (apply(admin, first).status_code, apply(admin, first).json()) == (404, REPLACED)
    # DELETE는 닫힌 묶음을 바꾸지 않는다
    assert cancel(admin, first).status_code == 204 and bundle_status(first) == "REPLACED"
    # 반영 준비가 된 묶음(READY)도 새 묶음을 만들면 REPLACED다
    ready = ready_bundle(admin)
    third = new_bundle(admin)
    assert bundle_status(ready) == "REPLACED" and bundle_status(third) == "WAITING"
    assert (apply(admin, ready).status_code, apply(admin, ready).json()) == (404, REPLACED)
    assert (put_file(admin, ready, "bin_hourly", HOURLY).status_code, put_file(admin, ready, "bin_hourly", HOURLY).json()) == (404, REPLACED)


def test_로그아웃이나_취소로_닫은_묶음은_그대로_BUNDLE_EXPIRED(admin, storage):
    """REPLACED는 새 묶음을 만들 때 닫는 열린 묶음에만 쓴다(설계.md 4.6절)."""
    cancelled = new_bundle(admin)
    put_file(admin, cancelled, "bin_latest", LATEST)
    assert cancel(admin, cancelled).status_code == 204
    assert bundle_status(cancelled) == "CANCELLED"
    assert get_bundle(admin, cancelled).json()["status"] == "CANCELLED"
    assert (put_file(admin, cancelled, "bin_latest", LATEST).status_code, put_file(admin, cancelled, "bin_latest", LATEST).json()) == (404, EXPIRED)
    # 닫힌 묶음은 새 묶음을 만들어도 REPLACED로 바뀌지 않는다
    new_bundle(admin)
    assert bundle_status(cancelled) == "CANCELLED"
    assert (apply(admin, cancelled).status_code, apply(admin, cancelled).json()) == (404, EXPIRED)


def test_없는_묶음(admin):
    for answer in (get_bundle(admin, 999999), cancel(admin, 999999), apply(admin, 999999), put_file(admin, 999999, "bin_latest", LATEST)):
        assert (answer.status_code, answer.json()["code"]) == (404, "NOT_FOUND")
    assert admin.get(f"{BASE}/bundles/abc").json()["code"] == "VALIDATION_ERROR"


# ---------- S-04, 다시 반영 ----------


def test_S04_같은_Excel을_다시_올리면_이미_반영됨(admin, storage):
    first = ready_bundle(admin)
    assert apply(admin, first).json()["already_applied"] is False
    before = [(row.bin_id, row.saved_file_id) for row in all_rows(BinLatestRow)]
    old_files = stored(storage)

    second = ready_bundle(admin, names=("새 이름 latest.xlsx", "새 이름 hourly.xlsx"))
    answer = apply(admin, second)
    assert (answer.status_code, answer.json()["already_applied"]) == (200, True)
    # 줄은 그대로, 파일 이름과 시각만 바뀐다.
    assert [(row.bin_id, row.saved_file_id) for row in all_rows(BinLatestRow)] == before
    assert len(all_rows(BinHourlyRow)) == 24
    item = admin.get(f"{BASE}/current").json()["items"][0]
    assert (item["latest"]["original_name"], item["hourly"]["original_name"]) == ("새 이름 latest.xlsx", "새 이름 hourly.xlsx")
    with transaction() as db:
        period = db.get(ActivePeriod, DAY28)
        assert period.bundle_id == second
        old = db.scalars(select(ResultFile).where(ResultFile.bundle_id == first)).all()
        assert all(file.file_deleted_at is not None for file in old)
    # 앞 Excel은 지우고 새 것만 남는다.
    assert len(stored(storage)) == 2 and not set(stored(storage)) & set(old_files)


def test_Q192_이미_반영된_기간이면_period_applied(admin):
    """설계.md 4.6절(사용자 입장 QA P-19): 묶음의 기간이 active_periods에 있으면 true. 반영 API는 그대로"""
    first = new_bundle(admin)
    assert get_bundle(admin, first).json()["period_applied"] is False  # 기간이 아직 없음
    assert put_file(admin, first, "bin_latest", LATEST).json()["period_applied"] is False  # 새 기간
    assert put_file(admin, first, "bin_hourly", HOURLY).json()["period_applied"] is False
    assert get_bundle(admin, first).json()["period_applied"] is False
    assert apply(admin, first).json()["already_applied"] is False

    second = new_bundle(admin)
    answer = put_file(admin, second, "bin_latest", LATEST_CHANGED)
    assert (answer.status_code, answer.json()["period_applied"]) == (200, True)
    assert get_bundle(admin, second).json()["period_applied"] is True
    assert put_file(admin, second, "bin_hourly", HOURLY).json()["period_applied"] is True
    assert apply(admin, second).json() == {"already_applied": False, "period": {"start": START, "end": END}}

    # 다른 기간(11/27 12:00~11/28 00:00)은 반영된 적이 없다
    third = new_bundle(admin)
    other = {"period_start": "2026-11-27 12:00:00", "period_end": START}
    content = xlsx([latest_line(**other, measured_at="2026-11-27 13:00:00")])
    answer = put_file(admin, third, "bin_latest", content)
    assert answer.status_code == 200, answer.text
    assert (answer.json()["period"]["start"], answer.json()["period_applied"]) == ("2026-11-27 12:00:00", False)
    assert get_bundle(admin, third).json()["period_applied"] is False


def test_한_종류만_다르면_그_종류만_바꾼다(admin):
    apply(admin, ready_bundle(admin))
    hourly_before = [(row.bin_id, row.hour_start, row.saved_file_id) for row in all_rows(BinHourlyRow)]
    second = ready_bundle(admin, latest=LATEST_CHANGED)
    assert apply(admin, second).json()["already_applied"] is False
    assert [(row.bin_id, row.hour_start, row.saved_file_id) for row in all_rows(BinHourlyRow)] == hourly_before
    latest = all_rows(BinLatestRow)
    assert latest[0].fill_pct == Decimal("60.5")
    with transaction() as db:
        assert {row.saved_file_id for row in latest} == {db.get(ActivePeriod, DAY28).latest_file_id}


def test_반영이_두_번_와도_결과는_한_번(admin):
    bundle_id = ready_bundle(admin)
    assert apply(admin, bundle_id).json()["already_applied"] is False
    again = apply(admin, bundle_id)
    assert (again.status_code, again.json()) == (200, {"already_applied": True, "period": {"start": START, "end": END}})
    assert len(all_rows(BinLatestRow)) == 2


# ---------- S-06, S-07, Q-137 ----------


def test_S06_파일_하나만으로는_반영하지_않는다(admin):
    bundle_id = new_bundle(admin)
    assert (apply(admin, bundle_id).status_code, apply(admin, bundle_id).json()) == (409, INCOMPLETE)
    put_file(admin, bundle_id, "bin_hourly", HOURLY)
    shown = get_bundle(admin, bundle_id).json()
    assert (shown["status"], shown["missing_kinds"]) == ("WAITING", ["bin_latest"])
    assert (apply(admin, bundle_id).status_code, apply(admin, bundle_id).json()) == (409, INCOMPLETE)
    assert all_rows(BinLatestRow) == []


def test_S06_기간이_다른_두_파일이면_400이고_이전_결과를_둔다(admin):
    apply(admin, ready_bundle(admin))
    before = admin.get(f"{BASE}/current").json()
    bundle_id = new_bundle(admin)
    put_file(admin, bundle_id, "bin_latest", LATEST)
    later = [
        hourly_line(bin_id, hour, period_start="2026-11-28 12:00:00", period_end="2026-11-29 00:00:00",
                    hour_start=(DAY28 + timedelta(hours=12 + hour)).strftime("%Y-%m-%d %H:%M:%S"))
        for bin_id in ("B001", "B002") for hour in range(12)
    ]  # fmt: skip
    answer = put_file(admin, bundle_id, "bin_hourly", xlsx(later, kind="bin_hourly"), name="h.xlsx")
    body = answer.json()
    assert (answer.status_code, body["code"], body["field"], body["row"]) == (400, "PERIOD_MISMATCH", "period_start", 2)
    assert body["message"] == "두 파일의 기간이 다릅니다 (h.xlsx 2행 period_start)"
    assert get_bundle(admin, bundle_id).json()["status"] == "ERROR"
    assert (apply(admin, bundle_id).status_code, apply(admin, bundle_id).json()) == (409, INCOMPLETE)
    assert admin.get(f"{BASE}/current").json() == before


def test_S07_숫자로_바뀐_ID와_섞인_기간(admin):
    bundle_id = new_bundle(admin)
    lines = [latest_line(bin_id=1001), latest_line("B002", zone_id=7, fill="55%")]
    answer = put_file(admin, bundle_id, "bin_latest", xlsx(lines))
    body = answer.json()
    assert answer.status_code == 400
    assert isinstance(body["file_id"], int)
    assert body == {
        "code": "ROW_INVALID", "message": "2행 bin_id: ID는 텍스트로 다시 가져오세요", "field": "bin_id", "row": 2,
        "errors": [
            {"row": 2, "field": "bin_id", "message": "ID는 텍스트로 다시 가져오세요"},
            {"row": 3, "field": "zone_id", "message": "ID는 텍스트로 다시 가져오세요"},
            {"row": 3, "field": "fill_pct", "message": "숫자가 아닙니다"},
        ],
        "error_count": 3, "file_id": body["file_id"],
    }  # fmt: skip
    shown = get_bundle(admin, bundle_id).json()
    assert shown["status"] == "ERROR"
    assert [(f["file_id"], f["status"], f["error_count"], f["preview"]) for f in shown["files"]] == [
        (body["file_id"], "ERROR", 3, None)
    ]
    csv = admin.get(f"{BASE}/files/{body['file_id']}/errors.csv")
    assert csv.status_code == 200 and csv.headers["content-type"].startswith("text/csv")
    assert csv.content.decode("utf-8") == (
        "﻿error_no,row,column,reason\r\n1,2,bin_id,ID는 텍스트로 다시 가져오세요\r\n"
        "2,3,zone_id,ID는 텍스트로 다시 가져오세요\r\n3,3,fill_pct,숫자가 아닙니다\r\n"
    )

    mixed = [latest_line(), latest_line("B002", period_start="2026-11-28 12:00:00")]
    answer = put_file(admin, bundle_id, "bin_latest", xlsx(mixed))
    body = answer.json()
    assert (answer.status_code, body["code"], body["field"], body["row"], body["message"]) == (
        400, "PERIOD_INVALID", "period_start", 3, "3행: 다른 줄과 기간이 다릅니다"
    )
    assert body["errors"] == [{"row": 3, "field": "period_start", "message": "다른 줄과 기간이 다릅니다"}]
    # 기간 칸이 비면(Q-208)
    answer = put_file(admin, bundle_id, "bin_latest", xlsx([latest_line(), latest_line("B002", period_end=None)]))
    body = answer.json()
    assert (answer.status_code, body["code"], body["field"], body["row"], body["message"]) == (
        400, "PERIOD_INVALID", "period_end", 3, "3행: 기간이 비었습니다"
    )
    assert body["errors"] == [{"row": 3, "field": "period_end", "message": "기간이 비었습니다"}]


def test_파일_전체의_오류는_줄_목록이_없다(admin):
    bundle_id = new_bundle(admin)
    answer = put_file(admin, bundle_id, "bin_latest", LATEST, name="a.csv")
    assert (answer.status_code, answer.json()) == (400, {"code": "FILE_TYPE", "message": "xlsx 파일만 올릴 수 있습니다"})
    answer = put_file(admin, bundle_id, "bin_latest", LATEST, pin="bin_hourly")
    assert (answer.status_code, answer.json()["code"]) == (400, "PIN_MISMATCH")
    answer = put_file(admin, bundle_id, "bin_latest", xlsx([]))
    assert (answer.status_code, answer.json()) == (400, {"code": "EMPTY_FILE", "message": "데이터 행이 없습니다", "field": "file"})


def test_10MB가_넘는_파일도_끝까지_받고_400(admin):
    bundle_id = new_bundle(admin)
    answer = put_file(admin, bundle_id, "bin_latest", b"0" * (10 * 1024 * 1024 + 1))
    assert (answer.status_code, answer.json()["code"]) == (400, "FILE_TOO_LARGE")


def test_10MB가_넘는_부분은_담지_않고_세기만_한다(admin, monkeypatch):
    """관문 ② 지적 1. 나눠 읽어 10MB+1바이트까지만 담고, 크기는 받은 전체 바이트다."""
    seen: list[results.Upload] = []
    original = results.upload

    def spy(bundle_id, user_id, data):
        seen.append(data)
        return original(bundle_id, user_id, data)

    monkeypatch.setattr(results, "upload", spy)
    bundle_id = new_bundle(admin)
    body = b"0" * (MAX_BYTES + 3 * 1024 * 1024 + 7)
    answer = put_file(admin, bundle_id, "bin_latest", body)
    assert (answer.status_code, answer.json()) == (
        400, {"code": "FILE_TOO_LARGE", "message": "10MB 이하 파일만 올릴 수 있습니다"}
    )
    assert (seen[0].size, len(seen[0].content)) == (len(body), MAX_BYTES + 1)

    seen.clear()
    assert put_file(admin, bundle_id, "bin_latest", LATEST).status_code == 200
    assert (seen[0].size, seen[0].content) == (len(LATEST), LATEST)  # 작은 파일은 그대로


def test_Q177_데이터_줄이_10000줄을_넘으면_400_ROW_LIMIT이고_줄_목록이_없다(admin):
    bundle_id = new_bundle(admin)
    answer = put_file(admin, bundle_id, "bin_latest", many_rows(10_001))
    assert (answer.status_code, answer.json()) == (400, {"code": "ROW_LIMIT", "message": "데이터 행은 10,000줄까지입니다"})
    shown = get_bundle(admin, bundle_id).json()
    assert [(f["kind"], f["status"], f["error_count"], f["error_codes"]) for f in shown["files"]] == [
        ("bin_latest", "ERROR", 1, ["ROW_LIMIT"])
    ]


def test_아주_큰_숫자는_500이_아니라_값_오류(admin):
    """관문 ② 지적 2. 30자리 숫자 글자는 그 칸의 값 오류다."""
    bundle_id = new_bundle(admin)
    lines = [latest_line(), latest_line("B002", fill="123456789012345678901234567890", over="1")]
    answer = put_file(admin, bundle_id, "bin_latest", xlsx(lines))
    body = answer.json()
    assert (answer.status_code, body["code"], body["row"], body["field"], body["message"]) == (
        400, "ROW_INVALID", 3, "fill_pct", "3행 fill_pct: 0~100이 아닙니다"
    )
    assert body["errors"] == [{"row": 3, "field": "fill_pct", "message": "0~100이 아닙니다"}]


@pytest.mark.parametrize("call", ["tidy_after", "startup_cleanup"])
def test_결과_정리가_DB_오류를_내도_기록에_SQL이_없다(result_db, monkeypatch, caplog, call):
    """관문 ② 지적 3, NFR-04. 요청 밖의 정리 함수도 오류의 종류와 난 곳만 남긴다."""

    def broken() -> int:
        with transaction() as db:
            db.execute(text("SELECT secret_column FROM no_such_table_for_log"))
        return 0

    monkeypatch.setattr(results, "delete_unused_files", broken)
    with caplog.at_level(logging.INFO, logger="app"):
        if call == "tidy_after":
            results.tidy_after("upload")
        else:
            results.startup_cleanup()
    assert "cleanup failed" in caplog.text and "ProgrammingError(1146)" in caplog.text
    for hidden in ("SELECT", "no_such_table_for_log", "secret_column", "Traceback"):
        assert hidden not in caplog.text


def test_Q149_묶음의_파일마다_오류_코드를_겹치지_않게_정렬해_준다(admin):
    bundle_id = new_bundle(admin)
    assert put_file(admin, bundle_id, "bin_hourly", HOURLY).status_code == 200

    def codes() -> dict[str, tuple[str, int, list[str]]]:
        shown = get_bundle(admin, bundle_id).json()
        return {f["kind"]: (f["status"], f["error_count"], f["error_codes"]) for f in shown["files"]}

    # 파일 단위 오류: 코드 하나, 줄 목록은 없다
    put_file(admin, bundle_id, "bin_latest", b"0" * (10 * 1024 * 1024 + 1))
    assert codes() == {"bin_hourly": ("CHECKED", 0, []), "bin_latest": ("ERROR", 1, ["FILE_TOO_LARGE"])}

    # 줄 오류: 같은 코드는 한 번, 사전 순
    lines = [latest_line(bin_id=1001), latest_line("B009"), latest_line("B002", fill="55%")]
    answer = put_file(admin, bundle_id, "bin_latest", xlsx(lines))
    assert (answer.status_code, answer.json()["error_count"]) == (400, 3)
    assert codes() == {
        "bin_hourly": ("CHECKED", 0, []), "bin_latest": ("ERROR", 3, ["ROW_INVALID", "UNKNOWN_BIN"]),
    }  # fmt: skip

    # 바른 파일로 바꾸면 빈 목록
    assert put_file(admin, bundle_id, "bin_latest", LATEST).status_code == 200
    assert codes() == {"bin_hourly": ("CHECKED", 0, []), "bin_latest": ("CHECKED", 0, [])}


def test_Q137_통과한_파일을_오류_파일로_바꾸면_앞_파일도_버린다(admin, storage):
    bundle_id = ready_bundle(admin)
    good_id = get_bundle(admin, bundle_id).json()["files"][0]["file_id"]
    answer = put_file(admin, bundle_id, "bin_latest", xlsx([latest_line(bin_id=1)]))
    assert answer.status_code == 400
    shown = get_bundle(admin, bundle_id).json()
    assert shown["status"] == "ERROR"
    assert good_id not in [f["file_id"] for f in shown["files"]]
    assert [(f["kind"], f["status"]) for f in shown["files"]] == [("bin_hourly", "CHECKED"), ("bin_latest", "ERROR")]
    assert shown["missing_kinds"] == ["bin_latest"]
    assert len(stored(storage)) == 1  # 버린 파일의 Excel은 지운다
    assert apply(admin, bundle_id).status_code == 409
    # 바른 파일을 다시 올리면 반영할 수 있다. 앞 오류 파일의 오류 줄은 지운다.
    assert put_file(admin, bundle_id, "bin_latest", LATEST).json()["bundle_status"] == "READY"
    with transaction() as db:
        assert db.scalar(select(func.count()).select_from(ResultFileError)) == 0
    assert admin.get(f"{BASE}/files/{answer.json()['file_id']}/errors.csv").status_code == 404
    assert apply(admin, bundle_id).status_code == 200


def test_같은_파일이_여러_번_와도_종류마다_하나다(admin):
    bundle_id = new_bundle(admin)
    for _ in range(3):
        assert put_file(admin, bundle_id, "bin_latest", LATEST).status_code == 200
    put_file(admin, bundle_id, "bin_hourly", HOURLY)
    with transaction() as db:
        statuses = [file.status for file in db.scalars(select(ResultFile).order_by(ResultFile.id))]
    assert statuses == ["REPLACED", "REPLACED", "CHECKED", "CHECKED"]
    assert [f["kind"] for f in get_bundle(admin, bundle_id).json()["files"]] == ["bin_latest", "bin_hourly"]


def test_두_파일의_이름이_다르면(admin):
    bundle_id = new_bundle(admin)
    put_file(admin, bundle_id, "bin_latest", LATEST)
    lines = hourly_rows()
    for line in lines:
        line[5] = "다른 이름"
    answer = put_file(admin, bundle_id, "bin_hourly", xlsx(lines, kind="bin_hourly"))
    body = answer.json()
    # {detail}은 수거함, 열, 최신 상태 파일의 값, 시간대 파일의 값(Q-208, 설계.md 3.3절 검사 8)
    first = "두 파일의 내용이 다릅니다: B001, bin_name (최신 상태 B001 이름 / 시간대 다른 이름)"
    assert (answer.status_code, body["code"], body["message"], body["error_count"]) == (400, "FILE_CONFLICT", first, 2)
    assert body["errors"] == [
        {"field": "bin_name", "message": first, "bin_id": "B001", "latest_value": "B001 이름", "hourly_value": "다른 이름"},
        {
            "field": "bin_name", "message": "두 파일의 내용이 다릅니다: B002, bin_name (최신 상태 B002 이름 / 시간대 다른 이름)",
            "bin_id": "B002", "latest_value": "B002 이름", "hourly_value": "다른 이름",
        },
    ]  # fmt: skip
    # 오류 줄 CSV에도 두 값이 남는다
    csv = admin.get(f"{BASE}/files/{body['file_id']}/errors.csv").content.decode("utf-8")
    assert "최신 상태 B001 이름 / 시간대 다른 이름" in csv


def test_두_파일의_구역이_다르면_두_값을_준다(admin):
    bundle_id = new_bundle(admin)
    put_file(admin, bundle_id, "bin_hourly", HOURLY)
    latest = xlsx([latest_line(zone_id="PZ002"), latest_line("B002")])
    body = put_file(admin, bundle_id, "bin_latest", latest).json()
    assert body["code"] == "FILE_CONFLICT"
    assert body["message"] == "두 파일의 내용이 다릅니다: B001, zone_id (최신 상태 PZ002 / 시간대 PZ001)"
    # 한 건이어도 줄 오류로 준다(두 값을 errors[]에 담음)
    assert (body["error_count"], body["field"]) == (1, "zone_id") and "file_id" in body
    assert body["errors"] == [
        {"field": "zone_id", "message": body["message"], "bin_id": "B001", "latest_value": "PZ002", "hourly_value": "PZ001"}
    ]


def test_재점검_E5_17_한_수거함의_여러_열이_다르면_errors에_열마다_한_항목(admin):
    bundle_id = new_bundle(admin)
    put_file(admin, bundle_id, "bin_hourly", HOURLY)
    latest = xlsx([latest_line(zone_id="PZ002", zone_name="다른 구역", bin_name="다른 이름"), latest_line("B002")])
    answer = put_file(admin, bundle_id, "bin_latest", latest)
    body = answer.json()
    head = "두 파일의 내용이 다릅니다: B001, "
    lines = [
        ("zone_id", "PZ002", "PZ001"),
        ("zone_name", "다른 구역", "새봄"),
        ("bin_name", "다른 이름", "B001 이름"),
    ]
    expected = [
        {
            "field": column, "message": f"{head}{column} (최신 상태 {latest_value} / 시간대 {hourly_value})",
            "bin_id": "B001", "latest_value": latest_value, "hourly_value": hourly_value,
        }
        for column, latest_value, hourly_value in lines
    ]  # fmt: skip
    assert (answer.status_code, body["code"], body["error_count"], body["field"]) == (400, "FILE_CONFLICT", 3, "zone_id")
    assert body["message"] == expected[0]["message"]
    assert body["errors"] == expected
    # 오류 줄 CSV에도 열마다 한 줄
    csv = admin.get(f"{BASE}/files/{body['file_id']}/errors.csv").content.decode("utf-8-sig")
    assert list(csv_module.reader(csv.splitlines()))[1:] == [
        [str(number), "", line["field"], line["message"]] for number, line in enumerate(expected, 1)
    ]


def test_Q227_Q229_줄_오류_문구가_응답과_오류_줄_CSV에_같다(admin):
    bundle_id = new_bundle(admin)
    latest = xlsx([latest_line(), latest_line("B002", measured_at=None), latest_line()])
    body = put_file(admin, bundle_id, "bin_latest", latest).json()
    assert body["message"] == "3행 measured_at: 측정 시각·적재율·초과 여부는 함께 채우거나 함께 비워야 합니다"
    assert body["errors"] == [
        {"row": 3, "field": "measured_at", "message": "측정 시각·적재율·초과 여부는 함께 채우거나 함께 비워야 합니다"},
        {"row": 4, "field": "bin_id", "message": "결과 키가 겹칩니다(2행과 같음)"},
    ]
    csv = admin.get(f"{BASE}/files/{body['file_id']}/errors.csv").content.decode("utf-8")
    assert csv.splitlines()[1:] == [
        "1,3,measured_at,측정 시각·적재율·초과 여부는 함께 채우거나 함께 비워야 합니다",
        "2,4,bin_id,결과 키가 겹칩니다(2행과 같음)",
    ]

    lines = hourly_rows()
    lines[1][6] = "2026-11-28 13:30:00"  # 기간 밖이면서 정시도 아님 → 기간 밖 하나
    lines[2][6] = "2026-11-28 04:30:00"  # 정시 아님
    lines[3][6] = lines[0][6]  # 2행과 키가 겹침
    body = put_file(admin, bundle_id, "bin_hourly", xlsx(lines, kind="bin_hourly")).json()
    assert (body["code"], body["message"]) == ("HOUR_INVALID", "3행: 시간대가 기간 밖입니다")
    assert body["errors"] == [
        {"row": 3, "field": "hour_start", "message": "시간대가 기간 밖입니다"},
        {"row": 4, "field": "hour_start", "message": "시간대는 정시여야 합니다"},
        {"row": 5, "field": "hour_start", "message": "결과 키가 겹칩니다(2행과 같음)"},
    ]
    csv = admin.get(f"{BASE}/files/{body['file_id']}/errors.csv").content.decode("utf-8")
    assert csv.splitlines()[1:] == [
        "1,3,hour_start,시간대가 기간 밖입니다",
        "2,4,hour_start,시간대는 정시여야 합니다",
        "3,5,hour_start,결과 키가 겹칩니다(2행과 같음)",
    ]


def test_Q229_깨진_파일(admin):
    bundle_id = new_bundle(admin)
    answer = put_file(admin, bundle_id, "bin_latest", b"not excel")
    assert (answer.status_code, answer.json()["code"], answer.json()["message"]) == (
        400, "FILE_READ", "파일을 읽을 수 없습니다. Excel이나 Numbers에서 xlsx로 다시 저장해 올려 주세요"
    )


# ---------- 다시 검사, STALE, 24시간 ----------


def test_반영할_때_다시_검사한다(admin):
    bundle_id = ready_bundle(admin)
    with transaction() as db:
        db.execute(delete(RawBin).where(RawBin.bin_id == "B002"))
    answer = apply(admin, bundle_id)
    body = answer.json()
    assert (answer.status_code, body["code"], body["row"], body["field"]) == (400, "UNKNOWN_BIN", 3, "bin_id")
    assert body["message"] == "3행 bin_id: 등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요"
    assert get_bundle(admin, bundle_id).json()["status"] == "ERROR"
    assert all_rows(BinLatestRow) == []
    with transaction() as db:
        db.execute(delete(RawBin))
    second = new_bundle(admin)
    answer = put_file(admin, second, "bin_latest", LATEST)
    assert (answer.status_code, answer.json()) == (409, {"code": "MASTER_EMPTY", "message": "원본을 먼저 넣어 주세요"})


def test_저장한_Excel이_없어지면_다시_올리게_한다(admin, storage):
    bundle_id = ready_bundle(admin)
    for path in storage.glob("*.xlsx"):
        path.unlink()
    assert (apply(admin, bundle_id).status_code, apply(admin, bundle_id).json()) == (404, EXPIRED)
    assert bundle_status(bundle_id) == "CANCELLED"


def test_더_늦게_올린_것이_먼저_반영되면_STALE(admin, make_user, browser, storage):
    make_user("admin2", role="SUPER")
    other = browser("admin2")
    early = ready_bundle(admin)
    late = ready_bundle(other, latest=LATEST_CHANGED)
    assert apply(other, late).status_code == 200
    answer = apply(admin, early)
    assert (answer.status_code, answer.json()) == (409, STALE)
    assert get_bundle(admin, early).json()["status"] == "STALE"
    assert (apply(admin, early).status_code, apply(admin, early).json()) == (409, STALE)
    assert all_rows(BinLatestRow)[0].fill_pct == Decimal("60.5")
    with transaction() as db:
        files = db.scalars(select(ResultFile).where(ResultFile.bundle_id == early)).all()
        assert {file.status for file in files} == {"DISCARDED"}
        assert all(file.file_deleted_at is not None for file in files)
    assert len(stored(storage)) == 2
    # 먼저 올린 것이 먼저 반영되면 뒤의 것도 반영된다.
    first, second = ready_bundle(admin), ready_bundle(other)
    assert apply(admin, first).status_code == 200 and apply(other, second).status_code == 200


def test_24시간_지난_내_묶음은_새_묶음을_만들어도_BUNDLE_EXPIRED(admin, storage):
    """24시간 지난 묶음은 묶음을 만들기 전에 CANCELLED로 닫는다(REPLACED가 아님, 설계.md 4.6절)."""
    bundle_id = ready_bundle(admin)
    with transaction() as db:
        db.execute(
            update(ResultBundle).where(ResultBundle.id == bundle_id).values(created_at=clock.now_kst() - timedelta(hours=24))
        )
    new_bundle(admin)
    assert bundle_status(bundle_id) == "CANCELLED"
    assert get_bundle(admin, bundle_id).json()["status"] == "CANCELLED"
    assert (apply(admin, bundle_id).status_code, apply(admin, bundle_id).json()) == (404, EXPIRED)


def test_24시간_지난_묶음(admin, make_user, browser, storage):
    bundle_id = ready_bundle(admin)
    old = clock.now_kst() - timedelta(hours=24)
    with transaction() as db:
        db.execute(update(ResultBundle).where(ResultBundle.id == bundle_id).values(created_at=old))
    assert (apply(admin, bundle_id).status_code, apply(admin, bundle_id).json()) == (404, EXPIRED)
    assert bundle_status(bundle_id) == "CANCELLED" and stored(storage) == []

    # 묶음을 만들 때 다른 사람의 24시간 지난 묶음도 버린다.
    make_user("admin2", role="SUPER")
    other = browser("admin2")
    left = ready_bundle(other)
    with transaction() as db:
        db.execute(update(ResultBundle).where(ResultBundle.id == left).values(created_at=old))
    new_bundle(admin)
    assert bundle_status(left) == "CANCELLED" and stored(storage) == []


def test_cleanup_명령과_서버를_켤_때(admin, storage, app, capsys):
    bundle_id = ready_bundle(admin)
    with transaction() as db:
        db.execute(update(ResultBundle).values(created_at=clock.now_kst() - timedelta(hours=25)))
    assert cli.main(["cleanup"]) == 0
    assert capsys.readouterr().out.strip() == "버린 묶음: 1개, 지운 Excel: 2개"
    assert bundle_status(bundle_id) == "CANCELLED"

    second = ready_bundle(admin)
    with transaction() as db:
        db.execute(update(ResultBundle).where(ResultBundle.id == second).values(created_at=clock.now_kst() - timedelta(days=2)))
    with TestClient(app):  # 서버를 켬
        pass
    assert bundle_status(second) == "CANCELLED" and stored(storage) == []


def test_못_지운_Excel은_기록하고_다음에_다시_지운다(admin, storage, monkeypatch):
    first = ready_bundle(admin)
    original = type(storage).unlink

    def broken(self, missing_ok=False):
        raise PermissionError("잠김")

    monkeypatch.setattr(type(storage), "unlink", broken)
    assert cancel(admin, first).status_code == 204  # 응답은 성공
    assert len(stored(storage)) == 2
    with transaction() as db:
        assert db.scalar(select(func.count()).select_from(ResultFile).where(ResultFile.file_deleted_at.is_(None))) == 2
    monkeypatch.setattr(type(storage), "unlink", original)
    apply(admin, ready_bundle(admin))  # 다음 반영 때 다시 지운다
    assert len(stored(storage)) == 2
    with transaction() as db:
        files = db.scalars(select(ResultFile).where(ResultFile.bundle_id == first)).all()
        assert all(file.file_deleted_at is not None for file in files)


# ---------- 나가기 (Q-138, 로그아웃) ----------


def test_Q138_반영이_끝난_묶음은_취소해도_그대로(admin):
    bundle_id = ready_bundle(admin)
    apply(admin, bundle_id)
    assert cancel(admin, bundle_id).status_code == 204
    assert get_bundle(admin, bundle_id).json()["status"] == "APPLIED"
    assert len(all_rows(BinLatestRow)) == 2
    assert len(admin.get(f"{BASE}/current").json()["items"]) == 1


def test_취소하면_파일을_지우고_다시_취소해도_204(admin, storage):
    bundle_id = ready_bundle(admin)
    assert cancel(admin, bundle_id).status_code == 204
    assert cancel(admin, bundle_id).status_code == 204
    shown = get_bundle(admin, bundle_id).json()
    assert (shown["status"], shown["files"]) == ("CANCELLED", [])
    assert stored(storage) == []


def test_로그아웃하면_묶음을_버린다(admin, storage):
    bundle_id = ready_bundle(admin)
    assert admin.send("POST", "/api/auth/logout").status_code == 204
    assert bundle_status(bundle_id) == "CANCELLED"
    assert stored(storage) == []


# ---------- 겹쳐 오는 요청 ----------


def run_together(calls):
    barrier = Barrier(len(calls))

    def run(call):
        barrier.wait()
        return call()

    with ThreadPoolExecutor(len(calls)) as pool:
        return list(pool.map(run, calls))


def test_겹쳐_오는_올리기(admin, browser):
    bundle_id = new_bundle(admin)
    windows = [browser("admin1") for _ in range(3)]
    answers = run_together([lambda w=w: put_file(w, bundle_id, "bin_latest", LATEST) for w in windows])
    assert [answer.status_code for answer in answers] == [200, 200, 200]
    with transaction() as db:
        statuses = sorted(file.status for file in db.scalars(select(ResultFile)))
    assert statuses == ["CHECKED", "REPLACED", "REPLACED"]


def test_겹쳐_오는_반영(admin, browser):
    bundle_id = ready_bundle(admin)
    windows = [browser("admin1") for _ in range(3)]
    answers = run_together([lambda w=w: apply(w, bundle_id) for w in windows])
    assert [answer.status_code for answer in answers] == [200, 200, 200]
    assert sorted(answer.json()["already_applied"] for answer in answers) == [False, True, True]
    assert len(all_rows(BinLatestRow)) == 2 and len(all_rows(BinHourlyRow)) == 24


def test_겹쳐_오는_반영과_취소(admin, browser):
    for _ in range(3):
        bundle_id = ready_bundle(admin)
        window = browser("admin1")
        applied, cancelled = run_together([lambda: apply(admin, bundle_id), lambda: cancel(window, bundle_id)])
        assert cancelled.status_code == 204
        if applied.status_code == 200:
            assert bundle_status(bundle_id) == "APPLIED"
        else:
            assert (applied.status_code, applied.json(), bundle_status(bundle_id)) == (404, EXPIRED, "CANCELLED")


def test_겹쳐_오는_묶음_만들기(admin, browser):
    windows = [browser("admin1") for _ in range(3)]
    answers = run_together([lambda w=w: w.send("POST", f"{BASE}/bundles") for w in windows])
    assert [answer.status_code for answer in answers] == [201, 201, 201]
    with transaction() as db:
        assert db.scalar(select(func.count()).select_from(ResultBundle).where(ResultBundle.status == "WAITING")) == 1


def test_L140_반영은_기간_줄을_먼저_잠가_대시보드와_섞이지_않는다(admin, engine):
    apply(admin, ready_bundle(admin))
    second = ready_bundle(admin, latest=LATEST_CHANGED)
    # 2초 설정은 읽는 쪽 연결에만 쓰고 끝나면 되돌린다(conftest.lock_wait_session).
    with lock_wait_session(engine, 2) as reader, ThreadPoolExecutor(1) as pool:
        assert periods.find(reader, DAY28) is not None  # 대시보드가 읽는 동안
        future = pool.submit(apply, admin, second)
        time.sleep(1.5)
        assert not future.done()  # 반영은 기다린다
        # 반영은 아직 결과 줄에 손대지 않았다(잠금 없이 읽힌다).
        rows = reader.scalars(select(BinLatestRow).with_for_update(read=True)).all()
        assert rows[0].fill_pct == Decimal("55.17")
        reader.rollback()
        assert future.result().status_code == 200
    assert all_rows(BinLatestRow)[0].fill_pct == Decimal("60.5")


# ---------- 권한 (더-12) ----------


def test_권한(make_user, browser, raw_bins, set_permission):
    make_user("admin1", role="SUPER")
    make_user("mid1", role="MIDDLE")
    owner, mid = browser("admin1"), browser("mid1")
    bundle_id = new_bundle(owner)
    bad = put_file(owner, bundle_id, "bin_latest", xlsx([latest_line(bin_id=1)])).json()["file_id"]

    # 처음에는 중간관리자에게 전처리 결과 권한이 꺼져 있다.
    assert (mid.send("POST", f"{BASE}/bundles").status_code, mid.send("POST", f"{BASE}/bundles").json()) == (403, FORBIDDEN)
    for menu_action in ("ACCESS", "READ", "CREATE", "APPLY", "DOWNLOAD"):
        set_permission("MIDDLE", "RESULTS", menu_action, True)
    mine = new_bundle(mid)
    # 남의 묶음은 403
    for answer in (
        get_bundle(mid, bundle_id), cancel(mid, bundle_id), apply(mid, bundle_id),
        put_file(mid, bundle_id, "bin_latest", LATEST), mid.get(f"{BASE}/files/{bad}/errors.csv"),
    ):  # fmt: skip
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert bundle_status(bundle_id) == "ERROR"

    # 더-12: 다운로드 권한
    assert owner.get(f"{BASE}/files/{bad}/errors.csv").status_code == 200
    set_permission("SUPER", "RESULTS", "DOWNLOAD", False)
    assert (owner.get(f"{BASE}/files/{bad}/errors.csv").status_code, owner.get(f"{BASE}/files/{bad}/errors.csv").json()) == (403, FORBIDDEN)

    # 권한을 거두면 서버가 403
    assert put_file(mid, mine, "bin_latest", LATEST).status_code == 200
    set_permission("MIDDLE", "RESULTS", "CREATE", False)
    assert put_file(mid, mine, "bin_hourly", HOURLY).status_code == 403
    assert cancel(mid, mine).status_code == 403
    assert get_bundle(mid, mine).status_code == 200
    set_permission("MIDDLE", "RESULTS", "CREATE", True)
    put_file(mid, mine, "bin_hourly", HOURLY)
    set_permission("MIDDLE", "RESULTS", "APPLY", False)
    assert (apply(mid, mine).status_code, apply(mid, mine).json()) == (403, FORBIDDEN)
    set_permission("MIDDLE", "RESULTS", "READ", False)
    for path in (f"/bundles/{mine}", "/current", "/rows/latest", "/rows/hourly"):
        assert mid.get(BASE + path).status_code == 403
    set_permission("MIDDLE", "RESULTS", "READ", True)
    set_permission("MIDDLE", "RESULTS", "ACCESS", False)  # 메뉴 접근권을 거두면 모두 403
    assert mid.get(f"{BASE}/current").status_code == 403
    assert mid.send("POST", f"{BASE}/bundles").status_code == 403
    # 일반 사용자
    make_user("user1", role="USER")
    assert browser("user1").get(f"{BASE}/current").status_code == 403


def test_로그인_CSRF_깨진_본문의_순서(admin, browser):
    """깨진 multipart도 로그인과 CSRF 확인 뒤에 400이다."""
    bundle_id = new_bundle(admin)
    stranger = browser()
    path = f"{BASE}/bundles/{bundle_id}/files"
    broken = {"content": b"--x\r\nbroken", "headers": {"Content-Type": "multipart/form-data; boundary=x"}}
    answer = stranger.client.post(path, **broken)
    assert (answer.status_code, answer.json()["code"]) == (401, "UNAUTHENTICATED")
    answer = admin.client.post(path, **broken)
    assert (answer.status_code, answer.json()["code"]) == (403, "CSRF_INVALID")
    answer = put_file(admin, bundle_id, "bin_latest", LATEST, csrf="wrong")
    assert (answer.status_code, answer.json()["code"]) == (403, "CSRF_INVALID")
    answer = admin.client.post(path, content=broken["content"], headers={**broken["headers"], "X-CSRF-Token": admin.csrf})
    assert (answer.status_code, answer.json()["code"]) == (400, "VALIDATION_ERROR")
    assert get_bundle(admin, bundle_id).json()["files"] == []


def test_올리기의_입력_칸(admin):
    bundle_id = new_bundle(admin)
    path = f"{BASE}/bundles/{bundle_id}/files"
    headers = {"X-CSRF-Token": admin.csrf}
    answer = admin.client.post(path, headers=headers)
    assert (answer.status_code, answer.json()) == (400, {
        "code": "VALIDATION_ERROR", "message": "필수 항목입니다", "field": "kind",
        "errors": [{"field": "kind", "message": "필수 항목입니다"}, {"field": "pin", "message": "필수 항목입니다"},
                   {"field": "file", "message": "필수 항목입니다"}],
    })  # fmt: skip
    files = {"file": ("a.xlsx", LATEST, XLSX_TYPE)}
    answer = admin.client.post(path, headers=headers, data={"kind": "bin_latest", "pin": "bin_latest", "role": "x"}, files=files)
    assert (answer.status_code, answer.json()) == (400, {"code": "VALIDATION_ERROR", "message": "보낼 수 없는 항목입니다", "field": "role"})
    answer = admin.client.post(path, headers=headers, data={"kind": "other", "pin": "bin_latest"}, files=files)
    assert (answer.status_code, answer.json()["field"]) == (400, "kind")
    answer = admin.client.post(path, headers=headers, data={"kind": "bin_latest", "pin": "아무 Pin"}, files=files)
    assert (answer.status_code, answer.json()["field"]) == (400, "pin")
    answer = admin.client.post(path, headers=headers, data={"kind": "bin_latest", "pin": "bin_latest", "file": "글자"})
    assert (answer.status_code, answer.json()["field"]) == (400, "file")
    assert get_bundle(admin, bundle_id).json()["files"] == []
    assert admin.send("POST", f"{BASE}/bundles", body={"a": 1}).status_code == 400
    assert apply(admin, bundle_id).status_code == 409


# ---------- 반영된 줄, 지금 결과 ----------


def test_반영된_줄_목록(admin):
    apply(admin, ready_bundle(admin))
    answer = admin.get(f"{BASE}/rows/latest")
    body = answer.json()
    assert (body["total"], body["page"], body["size"]) == (2, 1, 20)
    assert body["items"][0]["fill_pct"] == "55.17" and body["items"][0]["is_over_threshold"] == 0
    assert list(body["items"][0]) == list(COLUMNS["bin_latest"])  # 원문의 칸 이름과 순서
    hourly = admin.client.get(f"{BASE}/rows/hourly", params={"bin_id": "B002", "period_start": START}).json()
    assert hourly["total"] == 12 and [row["hour_start"][11:13] for row in hourly["items"]] == [f"{h:02}" for h in range(12)]
    assert admin.client.get(f"{BASE}/rows/hourly", params={"page": 2}).json()["items"][0]["hour_start"] == "2026-11-28 08:00:00"
    assert admin.client.get(f"{BASE}/rows/latest", params={"zone_id": "없음"}).json() == {"items": [], "total": 0, "page": 1, "size": 20}
    assert admin.client.get(f"{BASE}/rows/latest", params={"period_start": "2026-11-29 00:00:00"}).json()["total"] == 0
    assert admin.client.get(f"{BASE}/rows/latest", params={"page": 0}).json()["code"] == "INVALID_FILTER"
    assert admin.client.get(f"{BASE}/rows/latest", params={"period_start": "2026-11-28"}).json()["code"] == "INVALID_DATETIME"


def test_더05_0건인_줄만_있는_기간(admin):
    latest = xlsx([latest_line(fill=None, over=None), latest_line("B002", fill=None, over=None)])
    hourly = xlsx([hourly_line(bin_id, hour) for bin_id in ("B001", "B002") for hour in range(12)], kind="bin_hourly")
    answer = apply(admin, ready_bundle(admin, latest, hourly))
    assert answer.status_code == 200, answer.text
    body = admin.get(f"/api/dashboard?period_start={START}").json()
    assert body["over_rate"] is None and body["kpi"]["over_count"] == 0 and body["measurement_count"] == 0


def test_설명서에_적힌_상태(app):
    paths = app.openapi()["paths"]
    expected = {
        ("/api/admin/results/bundles", "post"): {"201", "400", "401", "403", "500"},
        ("/api/admin/results/bundles/{bundle_id}/files", "post"): {"200", "400", "401", "403", "404", "409", "500"},
        ("/api/admin/results/bundles/{bundle_id}", "get"): {"200", "400", "401", "403", "404", "500"},
        ("/api/admin/results/bundles/{bundle_id}", "delete"): {"204", "400", "401", "403", "404", "500"},
        ("/api/admin/results/bundles/{bundle_id}/apply", "post"): {"200", "400", "401", "403", "404", "409", "500"},
        ("/api/admin/results/current", "get"): {"200", "401", "403", "500"},
        ("/api/admin/results/rows/latest", "get"): {"200", "400", "401", "403", "500"},
        ("/api/admin/results/files/{file_id}/errors.csv", "get"): {"200", "400", "401", "403", "404", "500"},
    }
    for (path, method), statuses in expected.items():
        assert set(paths[path][method]["responses"]) == statuses, path
    upload = paths["/api/admin/results/bundles/{bundle_id}/files"]["post"]
    assert "multipart/form-data" in upload["requestBody"]["content"]
    # 새 칸 period_applied(Q-192)도 설명서에 있다(NFR-15)
    schemas = app.openapi()["components"]["schemas"]
    for name in ("UploadOut", "BundleOut"):
        assert schemas[name]["properties"]["period_applied"]["type"] == "boolean", name
        assert "period_applied" in schemas[name]["required"], name


# ---------- 진짜 11/28 파일 ----------


@pytest.mark.skipif(not SAMPLE_DIR.is_dir(), reason="원본 폴더가 없음")
def test_진짜_11월28일_Excel을_올려_반영하면_대시보드_숫자가_맞다(result_db, make_user, browser):
    assert cli.main(["load-raw", str(SAMPLE_DIR)]) == 0
    make_user("admin1", role="SUPER")
    admin = browser("admin1")
    bundle_id = new_bundle(admin)
    for kind in ("bin_latest", "bin_hourly"):
        content = (SYNCBOX_DIR / f"{kind}.xlsx").read_bytes()
        answer = put_file(admin, bundle_id, kind, content, name=f"{kind}.xlsx")
        assert answer.status_code == 200, answer.text
    body = answer.json()
    assert (body["row_count"], body["bundle_status"], body["warnings"]) == (
        1440, "READY", {"missing_bins": [], "missing_hour_rows": 0}
    )
    answer = apply(admin, bundle_id)
    assert (answer.status_code, answer.json()["already_applied"]) == (200, False)
    dashboard = admin.get(f"/api/dashboard?period_start={START}").json()
    assert dashboard["kpi"] == {"over_bins": 10, "over_count": 21}
    assert dashboard["states"] == {"over": 10, "normal": 98, "unknown": 12, "total": 120}
    assert dashboard["measurement_count"] == 392
    assert Decimal(dashboard["over_rate"]).quantize(Decimal("0.01"), "ROUND_HALF_UP") == Decimal("5.36")
    assert [line["bin_id"] for line in dashboard["recommended"]] == ["B034", "B054", "B080", "B082", "B049"]
    with transaction() as db:
        measured = db.scalar(select(func.count()).select_from(BinHourlyRow).where(BinHourlyRow.measurement_count > 0))
    assert measured == 344
