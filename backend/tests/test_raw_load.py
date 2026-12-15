"""서버 명령: 원본 넣기, 지우고 다시 넣기 (더-12, FR-21)"""

import csv
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from decimal import Decimal
from threading import Barrier

import pytest
from sqlalchemy import delete, func, select

from app import cli
from app.core.config import ROOT_DIR
from app.core.db import transaction
from app.models import RawBin, RawBinCollection, RawBinMeasurement, RawFile, RawLoadError
from app.services import raw_csv, raw_files

SAMPLE = ROOT_DIR / "data" / "재활용_수거_우선순위" / "샘플 CSV"
MODELS = (RawBinMeasurement, RawBinCollection, RawBin, RawLoadError, RawFile)

MASTER_HEAD = "bin_id,bin_name,zone_id,zone_name,bin_type,threshold_pct"
MEASURE_HEAD = "measurement_id,bin_id,measured_at,fill_pct"
COLLECT_HEAD = "collection_id,bin_id,collected_at"
BIN_1 = "001,새봄 1번,PZ001,새봄,종이팩,80"
BIN_2 = "B002,새봄 2번,PZ001,새봄,투명페트병,75.5"
M_1 = "ME1,001,2026-11-28 00:00:00,80.12"
M_2 = "ME2,B002,2026-11-28 01:02:03,0"
C_1 = "CO1,001,2026-11-27 23:59:59"


@pytest.fixture(autouse=True)
def raw_db(engine):
    yield
    with transaction() as db:
        for model in MODELS:
            db.execute(delete(model))


@pytest.fixture
def folder(tmp_path):
    put(tmp_path)
    return tmp_path


def put(path, master=(BIN_1, BIN_2), measurements=(M_1, M_2), collections=(C_1,)):
    for name, head, lines in (
        ("master", MASTER_HEAD, master),
        ("measurements", MEASURE_HEAD, measurements),
        ("collections", COLLECT_HEAD, collections),
    ):
        (path / f"{name}.csv").write_bytes("".join(line + "\r\n" for line in (head, *lines)).encode())


def counts() -> tuple[int, ...]:
    """측정, 수거, 수거함, 오류 줄, 파일"""
    with transaction() as db:
        return tuple(db.scalar(select(func.count()).select_from(model)) for model in MODELS)


def all_rows(model) -> list:
    with transaction() as db:
        return list(db.scalars(select(model).order_by(model.id)))


def load(path) -> int:
    return cli.main(["load-raw", str(path)])


def reload(path) -> int:
    return cli.main(["reload-raw", str(path)])


def test_원본을_넣는다(folder, fake_clock, capsys):
    assert load(folder) == 0
    assert counts() == (2, 1, 2, 0, 3)
    assert "넣음: measurements.csv 2줄 (따로 남긴 줄 0)" in capsys.readouterr().out
    files = {file.file_name: file for file in all_rows(RawFile)}
    assert [files[name].row_count for name in ("master.csv", "measurements.csv", "collections.csv")] == [2, 2, 1]
    for name, file in files.items():
        assert file.sha256 == raw_csv.sha256_of((folder / name).read_bytes())
        assert file.first_loaded_at == file.loaded_at == fake_clock.now
    bins = all_rows(RawBin)
    # 앞의 0과 행 번호(헤더가 1행)를 그대로 남긴다.
    assert [(b.row_no, b.bin_id, b.bin_name, b.threshold_pct) for b in bins] == [
        (2, "001", "새봄 1번", Decimal("80")),
        (3, "B002", "새봄 2번", Decimal("75.5")),
    ]
    first = all_rows(RawBinMeasurement)[0]
    assert (first.file_id, first.row_no, first.loaded_at) == (files["measurements.csv"].id, 2, fake_clock.now)
    assert (first.measured_at, first.fill_pct) == (datetime(2026, 11, 28), Decimal("80.12"))
    assert all_rows(RawBinCollection)[0].collected_at == datetime(2026, 11, 27, 23, 59, 59)


def test_두_번째는_알리고_아무것도_바꾸지_않는다(folder, fake_clock, capsys):
    load(folder)
    capsys.readouterr()
    fake_clock.forward(days=3)
    # 처음과 같은 내용일 때만 ALREADY_IMPORTED다(Q-209).
    assert load(folder) == 1
    out = capsys.readouterr()
    assert out.out == ""
    assert out.err.splitlines() == [
        "ALREADY_IMPORTED: 이미 넣었습니다: master.csv 2026-12-03",
        "이미 넣었습니다: measurements.csv 2026-12-03",
        "이미 넣었습니다: collections.csv 2026-12-03",
    ]
    assert counts() == (2, 1, 2, 0, 3)
    assert {file.loaded_at for file in all_rows(RawFile)} == {datetime(2026, 12, 3, 9)}


@pytest.mark.parametrize(
    ("changes", "names"),
    [
        ({"measurements": [M_1]}, "measurements.csv"),
        ({"master": [BIN_1, BIN_2, "B003,새봄 3번,PZ001,새봄,종이팩,80"], "collections": []}, "master.csv, collections.csv"),
    ],
)
def test_load_raw에_처음과_내용이_다른_원본이면_멈추고_아무것도_바꾸지_않는다(folder, fake_clock, capsys, changes, names):
    load(folder)
    before = [(file.file_name, file.sha256, file.loaded_at) for file in all_rows(RawFile)]
    old_ids = {row.id for row in all_rows(RawBinMeasurement)}
    capsys.readouterr()
    fake_clock.forward(days=3)
    put(folder, **changes)
    assert load(folder) == 1
    out = capsys.readouterr()
    assert out.out == ""
    assert out.err.strip() == f"IMPORT_CHANGED: 처음 넣은 것과 내용이 다릅니다: {names}. 아무것도 바꾸지 않았습니다."
    assert counts() == (2, 1, 2, 0, 3)
    assert [(file.file_name, file.sha256, file.loaded_at) for file in all_rows(RawFile)] == before
    assert {row.id for row in all_rows(RawBinMeasurement)} == old_ids


def test_지우고_다시_넣어도_처음_넣은_날은_그대로다(folder, fake_clock, capsys):
    put(folder, measurements=[M_1, M_2, "ME3,001,2026-11-28 99:00:00,10"])
    load(folder)
    before = {file.file_name: (file.id, file.sha256, file.first_loaded_at) for file in all_rows(RawFile)}
    old_ids = {row.id for row in all_rows(RawBinMeasurement)}
    with transaction() as db:  # 누가 한 줄을 지운 상황
        db.execute(delete(RawBinMeasurement).where(RawBinMeasurement.measurement_id == "ME2"))
    fake_clock.forward(days=3)
    assert reload(folder) == 0
    assert "다시 넣음: measurements.csv 2줄 (따로 남긴 줄 1)" in capsys.readouterr().out
    assert counts() == (2, 1, 2, 1, 3)
    files = all_rows(RawFile)
    assert {file.file_name: (file.id, file.sha256, file.first_loaded_at) for file in files} == before
    assert {file.loaded_at for file in files} == {fake_clock.now}
    rows = all_rows(RawBinMeasurement)
    assert old_ids.isdisjoint({row.id for row in rows})
    assert {row.loaded_at for row in rows} == {fake_clock.now}


@pytest.mark.parametrize("changed", ["master.csv", "measurements.csv", "collections.csv"])
def test_내용이_다르면_다시_넣지_않는다(folder, capsys, changed):
    load(folder)
    old_ids = {row.id for row in all_rows(RawBinMeasurement)}
    path = folder / changed
    path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))  # 줄바꿈 글자 하나도 다른 내용이다.
    capsys.readouterr()
    assert reload(folder) == 1
    err = capsys.readouterr().err
    assert err.strip() == f"IMPORT_CHANGED: 처음 넣은 것과 내용이 다릅니다: {changed}. 아무것도 바꾸지 않았습니다."
    assert {row.id for row in all_rows(RawBinMeasurement)} == old_ids
    assert counts() == (2, 1, 2, 0, 3)


def test_넣은_것이_없으면_다시_넣지_않는다(folder, capsys):
    assert reload(folder) == 1
    assert "load-raw" in capsys.readouterr().err
    assert counts() == (0, 0, 0, 0, 0)


def test_똑같은_줄이_겹치면_그대로_넣는다(folder):
    same_value = M_2 + ".00"  # 적재율 0과 0.00은 같은 값이다.
    put(folder, measurements=[M_1, M_2, M_1, same_value], collections=[C_1, C_1])
    assert load(folder) == 0
    assert counts() == (4, 2, 2, 0, 3)


@pytest.mark.parametrize(
    ("line", "reason"),
    [
        ("ME3,001,2026/11/28 00:00:00,10", "measured_at: 시각으로 읽을 수 없습니다"),
        ("ME3,001,2026-02-30 00:00:00,10", "measured_at: 시각으로 읽을 수 없습니다"),
        ("ME3,001,2026-11-28,10", "measured_at: 시각으로 읽을 수 없습니다"),
        ("ME3,001,2026-11-28 00:00:00,ten", "fill_pct: 숫자로 읽을 수 없습니다"),
        ("ME3,001,2026-11-28 00:00:00,10%", "fill_pct: 숫자로 읽을 수 없습니다"),
        ("ME3,001,2026-11-28 00:00:00,nan", "fill_pct: 숫자로 읽을 수 없습니다"),
        ('ME3,"001",2026-11-28 00:00:00,"1,000"', "fill_pct: 숫자로 읽을 수 없습니다"),
        ("ME3,001, 어제 ,?", "measured_at: 시각으로 읽을 수 없습니다, fill_pct: 숫자로 읽을 수 없습니다"),
    ],
)
def test_읽을_수_없는_줄은_글자_그대로_남긴다(folder, line, reason):
    put(folder, measurements=[M_1, line, M_2])
    assert load(folder) == 0
    assert counts() == (2, 1, 2, 1, 3)
    error = all_rows(RawLoadError)[0]
    file = next(file for file in all_rows(RawFile) if file.file_name == "measurements.csv")
    assert (error.file_id, error.row_no, error.raw_text) == (file.id, 3, line)
    assert error.reason == reason
    assert file.row_count == 3
    assert [row.row_no for row in all_rows(RawBinMeasurement)] == [2, 4]


def test_기준값을_읽을_수_없는_수거함은_따로_남긴다(folder):
    put(folder, master=[BIN_1, "B002,새봄 2번,PZ001,새봄,투명페트병,높음"], measurements=[M_1])
    assert load(folder) == 0
    assert counts() == (1, 1, 1, 1, 3)


SET_ASIDE = {
    "100보다 큼": ({"measurements": [M_1, "ME3,001,2026-11-28 00:00:00,100.01", M_2]}, "fill_pct: 0~100이 아닙니다"),
    "0보다 작음": ({"measurements": [M_1, "ME3,001,2026-11-28 00:00:00,-5", M_2]}, "fill_pct: 0~100이 아닙니다"),
    # 반올림할 수 없는 큰 수도 그 줄만 따로 남긴다(관문 ② 지적 2)
    "30자리 수": (
        {"measurements": [M_1, "ME3,001,2026-11-28 00:00:00,123456789012345678901234567890", M_2]},
        "fill_pct: 0~100이 아닙니다",
    ),
    "적재율이 빔": ({"measurements": [M_1, "ME3,B002,2026-11-28 01:02:03,", M_2]}, "fill_pct: 필수값이 비었습니다"),
    "측정 ID가 빔": ({"measurements": [M_1, ",B002,2026-11-28 01:02:03,5", M_2]}, "measurement_id: 필수값이 비었습니다"),
    "기준 목록에 없는 수거함": (
        {"measurements": [M_1, "ME3,B999,2026-11-28 00:00:00,10", M_2]},
        "bin_id: 기준 목록에 없는 수거함입니다(B999)",
    ),
    "ID의 대소문자가 다름": (
        {"measurements": [M_1, "ME3,b002,2026-11-28 00:00:00,10", M_2]},
        "bin_id: 기준 목록에 없는 수거함입니다(b002)",
    ),
    "여러 이유": (
        {"measurements": [M_1, "ME3,B999,어제,101", M_2]},
        "measured_at: 시각으로 읽을 수 없습니다, fill_pct: 0~100이 아닙니다, bin_id: 기준 목록에 없는 수거함입니다(B999)",
    ),
}


@pytest.mark.parametrize("name", SET_ASIDE)
def test_Q130_132_잘못된_줄은_따로_남기고_나머지를_넣는다(folder, capsys, name):
    values, reason = SET_ASIDE[name]
    put(folder, **values)
    assert load(folder) == 0
    assert "넣음: measurements.csv 2줄 (따로 남긴 줄 1)" in capsys.readouterr().out
    assert counts() == (2, 1, 2, 1, 3)
    error = all_rows(RawLoadError)[0]
    assert (error.row_no, error.raw_text, error.reason) == (3, values["measurements"][1], reason)
    assert [row.row_no for row in all_rows(RawBinMeasurement)] == [2, 4]


def test_Q130_131_기준_목록의_잘못된_줄과_그_수거함의_측정_수거(folder, capsys):
    put(
        folder,
        master=[BIN_1, "B002,새봄 2번,PZ001,새봄,투명페트병,120", "B003,,PZ001,새봄,종이팩,80"],
        measurements=[M_1, M_2, "ME3,B003,2026-11-28 00:00:00,10"],
        collections=[C_1, "CO2,B002,2026-11-27 23:59:59"],
    )
    assert load(folder) == 0
    out = capsys.readouterr().out
    assert "넣음: master.csv 1줄 (따로 남긴 줄 2)" in out
    assert counts() == (1, 1, 1, 5, 3)
    reasons = [(e.row_no, e.reason) for e in all_rows(RawLoadError)]
    assert reasons == [
        (3, "threshold_pct: 0~100이 아닙니다"),
        (4, "bin_name: 필수값이 비었습니다"),
        (3, "bin_id: 기준 목록에 없는 수거함입니다(B002)"),
        (4, "bin_id: 기준 목록에 없는 수거함입니다(B003)"),
        (3, "bin_id: 기준 목록에 없는 수거함입니다(B002)"),
    ]


def test_다시_넣기도_잘못된_줄을_따로_남긴다(folder, capsys):
    put(folder, measurements=[M_1, "ME3,B999,2026-11-28 00:00:00,10", M_2])
    assert load(folder) == 0
    assert reload(folder) == 0
    assert "다시 넣음: measurements.csv 2줄 (따로 남긴 줄 1)" in capsys.readouterr().out
    assert counts() == (2, 1, 2, 1, 3)


INVALID = {
    "기준 목록의 키가 겹침": ({"master": [BIN_1, BIN_2, BIN_1]}, "master.csv 4행: bin_id가 겹칩니다(001)"),
    "같은 측정 ID의 값이 다름": (
        {"measurements": [M_1, M_2, "ME1,001,2026-11-28 00:00:00,80.13"]},
        "measurements.csv 4행: 같은 measurement_id의 값이 다릅니다(ME1)",
    ),
    "같은 수거 ID의 값이 다름": (
        {"collections": [C_1, "CO1,B002,2026-11-27 23:59:59"]},
        "collections.csv 3행: 같은 collection_id의 값이 다릅니다(CO1)",
    ),
    "읽을 수 없는 줄과 같은 ID": (
        {"measurements": [M_1, "ME1,001,2026-11-28 00:00:00,ten"]},
        "measurements.csv 3행: 같은 measurement_id의 값이 다릅니다(ME1)",
    ),
    "소수 여덟 자리를 넘음": (
        {"measurements": ["ME1,001,2026-11-28 00:00:00,1.123456789"]},
        "measurements.csv 2행: fill_pct 소수 여덟 자리를 넘습니다",
    ),
    "칸이 많음": ({"measurements": [M_1 + ",1"]}, "measurements.csv 2행: 칸 수가 헤더와 다릅니다"),
    "ID 끝의 빈칸": ({"master": [BIN_1, "001 " + BIN_1[3:]]}, "master.csv 3행: bin_id 앞뒤에 빈칸이 있습니다"),
    "긴 ID": ({"master": ["B" * 51 + BIN_1[3:]]}, "master.csv 2행: bin_id 50자를 넘습니다"),
    "데이터 줄이 없음": ({"collections": []}, "collections.csv: 데이터 줄이 없습니다"),
    "닫지 않은 따옴표": ({"collections": [C_1, '"CO2,001']}, "collections.csv 3행: CSV로 읽을 수 없습니다"),
}


def check_invalid(folder, capsys, message):
    assert load(folder) == 1
    assert capsys.readouterr().err.strip() == f"IMPORT_INVALID: {message}"
    assert counts() == (0, 0, 0, 0, 0)


@pytest.mark.parametrize("name", INVALID)
def test_잘못된_파일이면_아무것도_넣지_않는다(folder, capsys, name):
    values, message = INVALID[name]
    put(folder, **values)
    check_invalid(folder, capsys, message)
    put(folder)  # 고치면 들어간다.
    assert load(folder) == 0


@pytest.mark.parametrize(
    ("head", "reason"),
    [
        ("measurement_id,bin_id,measured_at", "열이 빠졌습니다(fill_pct)"),
        ("a,b,c,d", "열이 빠졌습니다(measurement_id, bin_id, measured_at, fill_pct)"),
        (MEASURE_HEAD + ",memo", "열이 더 있거나 겹칩니다"),
        (MEASURE_HEAD + ",bin_id", "열이 더 있거나 겹칩니다"),
    ],
)
def test_열이_다르면_멈춘다(folder, capsys, head, reason):
    (folder / "measurements.csv").write_text(f"{head}\n{M_1}\n")
    check_invalid(folder, capsys, f"measurements.csv 1행: {reason}")


def test_빈_파일(folder, capsys):
    (folder / "master.csv").write_bytes(b"")
    check_invalid(folder, capsys, f"master.csv 1행: 열이 빠졌습니다({MASTER_HEAD.replace(',', ', ')})")


def test_파일이_없으면_멈춘다(folder, capsys):
    (folder / "collections.csv").unlink()
    check_invalid(folder, capsys, "collections.csv: 파일을 읽을 수 없습니다")


def test_UTF8이_아니면_멈춘다(folder, capsys):
    (folder / "master.csv").write_bytes(f"{MASTER_HEAD}\r\n".encode() + BIN_1.encode("cp949") + b"\r\n")
    check_invalid(folder, capsys, "master.csv 2행: UTF-8 글자가 아닙니다")


def test_BOM과_열_순서와_끝의_빈_줄(folder):
    text = "fill_pct,measured_at,bin_id,measurement_id\n80.12,2026-11-28 00:00:00,001,ME1\n\n"
    (folder / "measurements.csv").write_bytes(b"\xef\xbb\xbf" + text.encode())
    assert load(folder) == 0
    row = all_rows(RawBinMeasurement)[0]
    assert (row.measurement_id, row.bin_id, row.fill_pct) == ("ME1", "001", Decimal("80.12"))


@pytest.mark.parametrize("run", [load, reload])
def test_넣다가_실패하면_모두_되돌린다(folder, monkeypatch, capsys, run):
    if run is reload:
        load(folder)
    before, real = counts(), raw_files._insert

    def broken(db, model, rows, common):
        if model is RawBinCollection:
            raise RuntimeError("비밀 내용")
        real(db, model, rows, common)

    monkeypatch.setattr(raw_files, "_insert", broken)
    capsys.readouterr()
    assert run(folder) == 1
    assert capsys.readouterr().err.strip() == "명령을 끝내지 못했습니다. backend/logs/app.log를 확인하세요."
    assert counts() == before


def test_동시에_두_번_실행해도_한_번만_넣는다(folder, monkeypatch, capsys):
    check, both = raw_files.check_not_loaded, Barrier(2)
    parse_all = raw_csv.parse_all

    def slow_check(db, contents):
        check(db, contents)
        time.sleep(0.3)

    def parse_together(contents):
        both.wait(10)
        return parse_all(contents)

    monkeypatch.setattr(raw_files, "check_not_loaded", slow_check)
    monkeypatch.setattr(raw_csv, "parse_all", parse_together)
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(load, [folder, folder])) == [0, 1]
    assert "ALREADY_IMPORTED" in capsys.readouterr().err
    assert counts() == (2, 1, 2, 0, 3)


def test_폴더를_주지_않으면_멈춘다(capsys):
    with pytest.raises(SystemExit) as stop:
        cli.main(["load-raw"])
    assert stop.value.code == 2


@pytest.mark.skipif(not SAMPLE.is_dir(), reason="원본 폴더가 없음")
def test_진짜_원본():
    assert load(SAMPLE) == 0
    assert counts() == (50_000, 5_000, 120, 0, 3)
    with transaction() as db:
        ids = db.scalar(select(func.count(RawBinMeasurement.measurement_id.distinct())))
        span = db.execute(
            select(func.min(RawBinMeasurement.measured_at), func.max(RawBinMeasurement.measured_at))
        ).one()
    assert ids == 49_999
    assert tuple(span) == (datetime(2026, 9, 1), datetime(2026, 11, 30, 8, 3))
    # 모든 줄과 칸을 원본 파일과 견준다.
    for spec in raw_csv.SPECS:
        with open(SAMPLE / spec.file_name, encoding="utf-8", newline="") as source:
            expected = list(csv.DictReader(source))
        saved = sorted(all_rows(spec.model), key=lambda row: row.row_no)
        assert [row.row_no for row in saved] == list(range(2, len(expected) + 2))
        for row, line in zip(saved, expected, strict=True):
            for name, value in line.items():
                got = getattr(row, name)
                assert (got == Decimal(value)) if isinstance(got, Decimal) else (str(got) == value)
    assert reload(SAMPLE) == 0
    assert counts() == (50_000, 5_000, 120, 0, 3)
