"""지난 자료 재생의 자료(설계.md 3.6·4.9절, FR-32, 더-37·38·39·41·42의 서버 쪽)"""

import csv
import gzip
import json
import time
from bisect import bisect_left
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from decimal import Decimal
from threading import Barrier, Lock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, insert, text, update
from sqlalchemy.exc import OperationalError

from app import cli
from app.core.config import ROOT_DIR
from app.core.db import transaction
from app.models import Menu, RawBin, RawBinCollection, RawBinMeasurement, RawFile, RawLoadError
from app.schemas.replay import ReplayOut
from app.services import replay, replay_cache
from tests.test_raw_load import put as put_files

SAMPLE = ROOT_DIR / "data" / "재활용_수거_우선순위" / "샘플 CSV"
needs_sample = pytest.mark.skipif(not SAMPLE.is_dir(), reason="원본 폴더가 없음")
RAW_MODELS = (RawBinMeasurement, RawBinCollection, RawBin, RawLoadError, RawFile)
PATH = "/api/replay"
START, END = datetime(2026, 9, 1), datetime(2026, 11, 30, 12)
LOADED = datetime(2026, 12, 3, 9, 0, 0)
HOUR, MINUTE, SECOND = timedelta(hours=1), timedelta(minutes=1), timedelta(seconds=1)


def at(value: str) -> datetime:
    return datetime.strptime(value, "%Y-%m-%d %H:%M:%S")


def seconds(value: datetime | str) -> int:
    return int(((at(value) if isinstance(value, str) else value) - START).total_seconds())


def clear() -> None:
    with transaction() as db:
        for model in RAW_MODELS:
            db.execute(delete(model))


@pytest.fixture
def raw_clean(engine):
    yield
    clear()


@pytest.fixture
def put(raw_clean):
    """원본을 DB에 바로 넣는다. 수거함은 (ID, 구역 ID, 기준), 측정은 (수거함, 시각, 값), 수거는 (수거함, 시각)"""

    def save(measurements=(), collections=(), bins=(("B001", "PZ001", "80"),)) -> None:
        with transaction() as db:
            file = RawFile(file_name="x.csv", sha256="0" * 64, row_count=0, first_loaded_at=LOADED, loaded_at=LOADED)
            db.add(file)
            db.flush()
            for model, rows in (
                (RawBin, [
                    {"bin_id": b, "bin_name": f"{b} 이름", "zone_id": z, "zone_name": f"{z} 구역", "bin_type": "종이팩",
                     "threshold_pct": Decimal(limit)}
                    for b, z, limit in bins
                ]),
                (RawBinMeasurement, [
                    {"measurement_id": f"ME{n}", "bin_id": b, "measured_at": t, "fill_pct": Decimal(fill)}
                    for n, (b, t, fill) in enumerate(measurements)
                ]),
                (RawBinCollection, [
                    {"collection_id": f"CO{n}", "bin_id": b, "collected_at": t}
                    for n, (b, t) in enumerate(collections)
                ]),
            ):  # fmt: skip
                common = {"file_id": file.id, "loaded_at": LOADED}
                if rows:
                    db.execute(insert(model), [{**common, "row_no": n, **row} for n, row in enumerate(rows, 2)])

    return save


@pytest.fixture
def user(make_user, browser):
    make_user("user1")
    return browser("user1")


def body(who) -> dict:
    answer = who.get(PATH)
    assert answer.status_code == 200, answer.text
    return answer.json()


def gaps(who) -> list[tuple[str, str]]:
    return [(gap["start"], gap["end"]) for gap in body(who)["gaps"]]


# ---------- 원본 없음, 권한 ----------


def test_더41_원본이_없으면_has_raw만_준다(user, put):
    assert body(user) == {"has_raw": False}
    put()  # 수거함 목록만 있고 측정·수거가 0줄
    assert body(user) == {"has_raw": False}


def test_더41_원본을_지우고_다시_넣으면_다음_부를_때부터_새_원본(user, put):
    put([("B001", START + HOUR, "50")])
    assert body(user)["measurements"] == {"B001": [[3600, "50", 0]]}
    clear()
    assert body(user) == {"has_raw": False}
    put([("B001", START + HOUR, "60")])
    assert body(user)["measurements"] == {"B001": [[3600, "60", 0]]}


def test_더42_권한(make_user, browser, set_permission, put):
    put([("B001", START, "50")])
    answer = browser().get(PATH)
    assert (answer.status_code, answer.json()) == (
        401, {"code": "UNAUTHENTICATED", "message": "다시 로그인해 주세요"},
    )  # fmt: skip
    assert "Content-Encoding" not in answer.headers
    for role in ("SUPER", "MIDDLE", "GENERAL", "USER"):
        make_user(f"u_{role.lower()}", role)
        who = browser(f"u_{role.lower()}")
        assert who.get(PATH).status_code == 200, role
        if role == "SUPER":
            continue
        for action in ("READ", "ACCESS"):
            set_permission(role, "REPLAY", action, False)
            answer = who.get(PATH)
            assert answer.request.headers["Accept-Encoding"].startswith("gzip")
            assert (answer.status_code, answer.json()) == (403, {"code": "FORBIDDEN", "message": "권한이 없습니다"})
            assert "Content-Encoding" not in answer.headers  # 오류는 압축하지 않는다
            assert who.get("/api/auth/me").status_code == 200  # 로그인은 그대로
            set_permission(role, "REPLAY", action, True)


def test_더41_서버_오류는_500이고_압축하지_않는다(user, put, monkeypatch):
    put([("B001", START, "50")])

    def broken(db):
        raise RuntimeError("망가짐")

    monkeypatch.setattr(replay, "read", broken)
    answer = user.get(PATH)
    assert (answer.status_code, answer.json()["code"]) == (500, "INTERNAL_ERROR")
    assert answer.json()["trace_id"]
    assert "Content-Encoding" not in answer.headers


# ---------- 응답 모양 ----------


def test_응답_모양과_구역_수거함_순서(user, put):
    put(
        [("B010", START + 90 * SECOND, "87.80")],
        [("B002", START + HOUR)],
        bins=[("B010", "PZ002", "75.50"), ("B003", "PZ002", "100"), ("B002", "PZ001", "80")],
    )
    assert body(user) == {
        "has_raw": True,
        "range": {"start": "2026-09-01 00:00:00", "end": "2026-11-30 12:00:00"},
        "step_minutes": 5,
        "base": "2026-09-01 00:00:00",
        "zones": [
            {
                "zone_id": "PZ001", "zone_name": "PZ001 구역",
                "bins": [{"bin_id": "B002", "bin_name": "B002 이름", "threshold_pct": "80"}],
            },
            {
                "zone_id": "PZ002", "zone_name": "PZ002 구역",
                "bins": [
                    {"bin_id": "B003", "bin_name": "B003 이름", "threshold_pct": "100"},
                    {"bin_id": "B010", "bin_name": "B010 이름", "threshold_pct": "75.5"},
                ],
            },
        ],
        "measurements": {"B002": [], "B003": [], "B010": [[90, "87.8", 1]]},
        "collections": {"B002": [3600], "B003": [], "B010": []},
        "gaps": [{"start": "2026-09-01 01:00:00", "end": "2026-11-30 12:00:00"}],
    }  # fmt: skip


def test_모르는_값은_무시한다(user, put):
    put([("B001", START, "50")])
    assert user.get(PATH + "?period_start=abc&auto=1&x=1").json() == body(user)


def test_설명서에_적힌_상태(app):
    operation = app.openapi()["paths"][PATH]["get"]
    assert set(operation["responses"]) == {"200", "401", "403", "500"}


# ---------- 거르기와 초과 ----------


def test_Q76_같은_수거함_같은_시각은_큰_값_하나이고_같은_줄은_한_번(user, put):
    later = START + HOUR
    put(
        [
            ("B001", later, "66.45"), ("B001", later, "87.80"), ("B001", later, "9.5"),  # 글자로 견주면 9.5가 가장 큼
            ("B001", START, "50"), ("B001", START, "50"),
            ("B002", later, "40"),
        ],
        [("B001", later), ("B001", later), ("B002", START), ("B002", later)],
        bins=[("B001", "PZ001", "80"), ("B002", "PZ001", "80")],
    )  # fmt: skip
    found = body(user)
    assert found["measurements"] == {"B001": [[0, "50", 0], [3600, "87.8", 1]], "B002": [[3600, "40", 0]]}
    assert found["collections"] == {"B001": [3600], "B002": [0, 3600]}


def test_범위_끝_미만만_넣고_범위_앞은_음수_초로_준다(user, put):
    put(
        [("B001", t, "50") for t in (END, END - SECOND, END + HOUR, START, START - SECOND, START - 24 * HOUR)],
        [("B001", t) for t in (END, START - 2 * SECOND, END - 2 * SECOND)],
    )
    found = body(user)
    last = seconds(END)
    assert [row[0] for row in found["measurements"]["B001"]] == [-86400, -1, 0, last - 1]
    assert found["collections"] == {"B001": [-2, last - 2]}


@pytest.mark.parametrize(
    ("fill", "limit", "shown", "over"),
    [
        ("80", "80", "80", 0),
        ("80.00000001", "80", "80.00000001", 1),
        ("79.99999999", "80", "79.99999999", 0),
        ("0", "0", "0", 0),
        ("100", "99.99999999", "100", 1),
        ("87.80", "75", "87.8", 1),
        ("9.78", "85", "9.78", 0),
        ("100", "85", "100", 1),
    ],
)
def test_더38_초과는_기준보다_클_때만이고_적재율은_반올림_전_글자(user, put, fill, limit, shown, over):
    put([("B001", START, fill)], bins=[("B001", "PZ001", limit)])
    assert body(user)["measurements"] == {"B001": [[0, shown, over]]}


# ---------- 빈 구간 ----------


def every(hours: int, start: datetime, end: datetime) -> list[datetime]:
    """start부터 end 전까지 `hours`시간마다"""
    return [start + n * hours * HOUR for n in range(int((end - start) / (hours * HOUR)) + 1) if start + n * hours * HOUR < end]


def test_더39_정확히_6시간은_빈_구간이고_5시간_59분은_아니다(user, put):
    times = every(5, START, at("2026-10-01 00:00:00"))
    first = times[-1]
    second = first + 6 * HOUR
    third = second + 5 * HOUR + 59 * MINUTE
    times += [second, third, *every(5, third + HOUR, END)]
    put([("B001", t, "50") for t in times])
    assert gaps(user) == [(str(first), str(second))]
    assert third - second == timedelta(hours=5, minutes=59)


def test_빈_구간은_모든_수거함의_측정과_수거를_함께_본다(user, put):
    times = every(4, START, END)
    # 측정만, 수거만, 또는 한 수거함만 보면 8시간씩 비지만 합치면 4시간마다 있다
    put(
        [("B001", t, "50") for t in times[::2]],
        [("B002", t) for t in times[1::2]],
        bins=[("B001", "PZ001", "80"), ("B002", "PZ001", "80")],
    )
    assert gaps(user) == []


def test_더55_Q280_범위_처음과_끝도_본다(user, put):
    put([("B001", t, "50") for t in every(5, START + 6 * HOUR, END - 6 * HOUR)] + [("B001", END - 6 * HOUR, "50")])
    assert gaps(user) == [
        ("2026-09-01 00:00:00", "2026-09-01 06:00:00"), ("2026-11-30 06:00:00", "2026-11-30 12:00:00"),
    ]  # fmt: skip


def test_범위_양_끝이_6시간보다_짧으면_빈_구간이_아니다(user, put):
    first, last = START + 5 * HOUR + 59 * MINUTE, END - 5 * HOUR - 59 * MINUTE
    put([("B001", t, "50") for t in every(5, first, last)] + [("B001", last, "50"), ("B001", END, "50")])
    assert gaps(user) == []


def test_범위_앞에_기록이_있으면_그_기록부터_보고_범위_앞에서_끝난_구간은_뺀다(user, put):
    rest = every(5, START + 2 * HOUR, END)
    put([("B001", t, "50") for t in [START - 48 * HOUR, START - 5 * HOUR, *rest]])
    # -48시간 ~ -5시간은 범위 앞에서 끝나 빼고, -5시간 ~ 2시간(7시간)은 두 기록의 시각으로 준다
    assert gaps(user) == [("2026-08-31 19:00:00", "2026-09-01 02:00:00")]


@pytest.mark.parametrize(
    ("end", "expected"),
    [
        (START, [("2026-08-31 12:00:00", "2026-09-01 00:00:00")]),
        (START - SECOND, []),
    ],
)
def test_Q302_범위_처음과_같은_시각에_끝나는_구간은_넣고_그보다_앞이면_뺀다(user, put, end, expected):
    put([("B001", t, "50") for t in [at("2026-08-31 12:00:00"), end, *every(5, START + HOUR, END)]])
    assert gaps(user) == expected


@pytest.mark.parametrize("first", [END, END + 24 * HOUR])
def test_Q303_원본이_모두_범위_뒤면_범위_전체가_빈_구간_하나다(user, put, first):
    put([("B001", first, "50")], [("B001", first + HOUR)])
    found = body(user)
    assert found["has_raw"] is True
    assert (found["measurements"], found["collections"]) == ({"B001": []}, {"B001": []})
    assert found["gaps"] == [{"start": "2026-09-01 00:00:00", "end": "2026-11-30 12:00:00"}]


def test_범위_앞의_기록과_6시간보다_짧으면_범위_처음부터는_보지_않는다(user, put):
    put([("B001", t, "50") for t in [START - HOUR, *every(5, START + 4 * HOUR, END)]])
    assert gaps(user) == []


# ---------- gzip ----------


def vary(answer) -> set[str]:
    """CORS가 붙이는 Origin도 함께 들어 있다."""
    return {name.strip() for name in answer.headers["Vary"].split(",")}


def test_gzip을_읽을_수_있으면_압축해서_준다(user, put, origin):
    put([("B001", START, "50")])
    plain = user.client.get(PATH, headers={"Accept-Encoding": "identity"})
    assert "Content-Encoding" not in plain.headers
    assert plain.headers["Content-Type"] == "application/json"
    with user.client.stream("GET", PATH, headers={"Accept-Encoding": "gzip", "Origin": origin}) as answer:
        raw = b"".join(answer.iter_raw())
    assert answer.headers["Content-Encoding"] == "gzip"
    assert answer.headers["Content-Type"] == "application/json"
    assert int(answer.headers["Content-Length"]) == len(raw)
    assert gzip.decompress(raw) == plain.content
    # CORS 헤더도 그대로 붙는다
    assert vary(answer) == {"Accept-Encoding", "Origin"}
    assert answer.headers["Access-Control-Allow-Origin"] == origin
    # 다른 주소는 압축하지 않는다
    assert "Content-Encoding" not in user.client.get("/api/auth/me", headers={"Accept-Encoding": "gzip"}).headers


def test_압축하지_않은_200에도_Vary를_붙인다(user, put):
    none = user.client.get(PATH, headers={"Accept-Encoding": "identity"})  # 원본이 없을 때
    put([("B001", START, "50")])
    plain = user.client.get(PATH, headers={"Accept-Encoding": "identity"})
    assert none.json() == {"has_raw": False} and plain.json()["has_raw"] is True
    for answer in (none, plain):
        assert answer.status_code == 200 and "Accept-Encoding" in vary(answer)
        assert "Content-Encoding" not in answer.headers


@pytest.mark.parametrize(
    ("accept", "packed"),
    [
        ("gzip", True), ("GZIP", True), ("deflate, gzip;q=0.5, br", True), ("gzip ; q=1.0", True), ("gzip;q=0.001", True),
        ("gzip;q=0", False), ("gzip; q=0", False), ("gzip;Q=0.000", False), ("deflate, gzip;q=0, br;q=1", False),
        ("br;q=0, gzip", True), ("gzip;q=", False), ("gzip;q=abc", False), ("deflate, br", False), ("", False),
    ],
)  # fmt: skip
def test_gzip의_q가_0이면_압축하지_않는다(user, put, accept, packed):
    put([("B001", START, "50")])
    answer = user.client.get(PATH, headers={"Accept-Encoding": accept})
    assert (answer.status_code, answer.headers.get("Content-Encoding")) == (200, "gzip" if packed else None)
    assert "Accept-Encoding" in vary(answer)
    assert answer.json()["measurements"] == {"B001": [[0, "50", 0]]}


# ---------- 만든 본문 다시 쓰기(NFR-11) ----------


@pytest.fixture
def made(monkeypatch):
    """본문을 만든 횟수. 원본을 읽을 때마다 하나씩 는다."""
    monkeypatch.setattr(replay_cache, "_saved", None)
    calls, original, guard = [], replay.read, Lock()

    def read(db):
        with guard:
            calls.append(1)
        return original(db)

    monkeypatch.setattr(replay, "read", read)
    return calls


def test_원본이_그대로면_한_번만_만들고_같은_바이트를_준다(user, put, made):
    put([("B001", START, "87.80"), ("B001", START + HOUR, "50")], [("B001", START + MINUTE)])
    with transaction() as db:
        expected = ReplayOut.model_validate(replay.read(db)).model_dump_json().encode()
    made.clear()
    for accept in ("gzip", "identity", "gzip", "identity"):
        assert user.client.get(PATH, headers={"Accept-Encoding": accept}).content == expected
    assert len(made) == 1


def test_원본이_없을_때도_한_번만_보고_넣으면_바로_바뀐다(user, put, made):
    assert [body(user), body(user)] == [{"has_raw": False}] * 2
    assert len(made) == 1
    put()  # 수거함 목록만
    assert body(user) == {"has_raw": False}
    clear()
    put([("B001", START, "50")])
    assert body(user)["has_raw"] is True


def test_만든_본문이_있어도_로그인과_권한을_먼저_본다(user, browser, put, made, set_permission):
    put([("B001", START, "50")])
    body(user)
    assert browser().get(PATH).status_code == 401
    set_permission("USER", "REPLAY", "READ", False)
    assert user.get(PATH).status_code == 403
    set_permission("USER", "REPLAY", "READ", True)
    with transaction() as db:
        db.execute(update(Menu).where(Menu.code == "REPLAY").values(is_active=False))
    assert user.get(PATH).status_code == 403
    assert len(made) == 1


def test_명령으로_같은_파일을_다시_넣으면_새로_만든다(user, raw_clean, made, tmp_path, fake_clock):
    put_files(tmp_path)
    assert cli.main(["load-raw", str(tmp_path)]) == 0
    first = body(user)
    assert cli.main(["load-raw", str(tmp_path)]) != 0  # 이미 넣음. 원본은 그대로
    assert body(user) == first and len(made) == 1
    for count in (2, 3):  # 시계가 멈춰 있어 넣은 시각(초)도 같다
        assert cli.main(["reload-raw", str(tmp_path)]) == 0
        assert body(user) == first
        assert len(made) == count


@pytest.mark.parametrize(
    "changed",
    [
        {"master": ("001,새봄 1번,PZ001,새봄,종이팩,80.2", "B002,새봄 2번,PZ001,새봄,투명페트병,75.5")},  # 기준만
        {"measurements": ("ME1,001,2026-11-28 00:00:00,80.13",)},
        {"collections": ("CO1,001,2026-11-27 23:59:58",)},
    ],
)
def test_지우고_명령으로_다른_원본을_넣으면_바로_새_원본(user, raw_clean, made, tmp_path, fake_clock, changed):
    put_files(tmp_path)
    assert cli.main(["load-raw", str(tmp_path)]) == 0
    first = body(user)
    assert first["measurements"]["001"][0][1:] == ["80.12", 1]
    clear()
    put_files(tmp_path, **changed)
    assert cli.main(["load-raw", str(tmp_path)]) == 0  # 넣은 시각(초)은 같다
    second = body(user)
    assert second != first and len(made) == 2
    if "master" in changed:
        assert second["zones"][0]["bins"][0]["threshold_pct"] == "80.2"
        assert second["measurements"]["001"][0][1:] == ["80.12", 0]


def test_측정과_수거만_지워도_바로_원본_없음(user, put, made):
    put([("B001", START, "50")], [("B001", START)])
    assert body(user)["has_raw"] is True
    with transaction() as db:  # 파일의 줄과 수거함은 남는다
        db.execute(delete(RawBinMeasurement))
        db.execute(delete(RawBinCollection))
    assert body(user) == {"has_raw": False}


def test_저장하지_않은_변경은_보이지_않고_저장하면_바로_보인다(user, put, made):
    put([("B001", START, "50")])
    first = body(user)
    with transaction() as db:
        db.execute(delete(RawBinMeasurement))
        db.flush()
        assert body(user) == first and len(made) == 1
    assert body(user) == {"has_raw": False}


def test_읽는_도중_원본이_바뀌면_섞이지_않고_다음부터_새_원본(user, put, engine):
    old_bins, new_bins = [("B001", "PZ001", "80")], [("B001", "PZ001", "40"), ("B002", "PZ001", "80")]
    put([("B001", START, "50")], bins=old_bins)
    changed = []

    def change(_conn, _cursor, statement, *_rest):
        # 수거함을 읽은 뒤, 측정을 읽기 바로 전에 다른 연결이 원본을 바꾼다
        if "max(raw_bin_measurements.fill_pct)" in statement and not changed:
            changed.append(1)
            clear()
            put([("B001", START, "60"), ("B002", START, "70")], bins=new_bins)

    event.listen(engine, "before_cursor_execute", change)
    try:
        first = body(user)
    finally:
        event.remove(engine, "before_cursor_execute", change)
    assert changed
    assert first["measurements"] == {"B001": [[0, "50", 0]]}  # 바뀌기 전 원본 그대로
    assert body(user)["measurements"] == {"B001": [[0, "60", 1]], "B002": [[0, "70", 0]]}


def together(app, who, count: int) -> list:
    """같은 로그인으로 count명이 한꺼번에 부른다."""
    gate = Barrier(count)

    def one(_):
        client = TestClient(app, raise_server_exceptions=False)
        client.cookies.update(who.client.cookies)
        gate.wait()
        return client.get(PATH)

    with ThreadPoolExecutor(count) as pool:
        return list(pool.map(one, range(count)))


def test_처음과_원본이_바뀐_직후에_30명이_함께_불러도_한_번만_만든다(app, user, put, made, monkeypatch):
    counted = replay.read

    def slow(db):
        data = counted(db)
        time.sleep(0.5)  # 나머지가 모두 기다리게 한다
        return data

    monkeypatch.setattr(replay, "read", slow)
    for fill, count in (("50", 1), ("60", 2)):
        clear()
        put([("B001", START, fill)])
        answers = together(app, user, 30)
        assert {answer.status_code for answer in answers} == {200}
        assert len({answer.content for answer in answers}) == 1
        assert answers[0].json()["measurements"] == {"B001": [[0, fill, 0]]}
        assert len(made) == count


def test_DB_오류는_담아_두지_않는다(user, put, engine, made):
    put([("B001", START, "50")])

    def fail(_conn, _cursor, statement, *_rest):
        if "max(raw_bin_measurements.fill_pct)" in statement:
            raise OperationalError("비밀 SQL", None, Exception("비밀 까닭"))

    event.listen(engine, "before_cursor_execute", fail)
    try:
        answers = [user.get(PATH), user.get(PATH)]
    finally:
        event.remove(engine, "before_cursor_execute", fail)
    for answer in answers:
        assert (answer.status_code, answer.json()["code"]) == (500, "INTERNAL_ERROR")
        assert "비밀" not in answer.text
    assert body(user)["measurements"] == {"B001": [[0, "50", 0]]}
    assert len(made) == 3


def test_원본이_바뀐_뒤_만들지_못하면_옛_본문을_주지_않는다(user, put, made, monkeypatch):
    put([("B001", START, "50")])
    body(user)
    clear()
    put([("B001", START, "60")])

    def broken(db):
        raise RuntimeError("망가짐")

    with monkeypatch.context() as patch:
        patch.setattr(replay, "read", broken)
        assert user.get(PATH).status_code == 500
    assert body(user)["measurements"] == {"B001": [[0, "60", 0]]}


def test_만든_뒤_연결의_읽기_규칙이_되돌아온다(user, put, engine, made):
    put([("B001", START, "50")])
    body(user)
    assert len(made) == 1
    connections = [engine.connect() for _ in range(5)]
    try:
        levels = {connection.scalar(text("SELECT @@transaction_isolation")) for connection in connections}
    finally:
        for connection in connections:
            connection.close()
    assert levels == {"READ-COMMITTED"}


# ---------- 진짜 원본 ----------


def read_csv(name: str) -> list[dict[str, str]]:
    with open(SAMPLE / name, encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def state_at(found: dict, bin_id: str, t: int) -> tuple[str, list | None]:
    """응답만으로 정한 시각 t의 상태(설계.md 3.6절). (상태, 판정이나 지난 시간에 쓰는 t 전 마지막 측정)"""
    measured, collected = found["measurements"][bin_id], found["collections"][bin_id]
    m = bisect_left(measured, t, key=lambda row: row[0])
    if m == 0:
        return "측정 전", None
    last = measured[m - 1]
    c = bisect_left(collected, t)
    if c and last[0] <= collected[c - 1]:  # 같은 초에 잰 값은 쓰지 않는다
        return "미확인", last
    return ("초과" if last[2] else "정상"), last


@needs_sample
def test_샘플_원본(user, raw_clean):
    assert cli.main(["load-raw", str(SAMPLE)]) == 0
    found = body(user)

    # 측정과 수거: 파일을 직접 거른 것과 모두 같다
    limits = {line["bin_id"]: Decimal(line["threshold_pct"]) for line in read_csv("master.csv")}
    fills: dict[str, dict[int, Decimal]] = {bin_id: {} for bin_id in limits}
    for line in read_csv("measurements.csv"):
        fill, when = Decimal(line["fill_pct"]), seconds(line["measured_at"])
        fills[line["bin_id"]][when] = max(fill, fills[line["bin_id"]].get(when, fill))
    assert {
        bin_id: [(when, Decimal(fill), over) for when, fill, over in rows]
        for bin_id, rows in found["measurements"].items()
    } == {
        bin_id: [(when, fill, int(fill > limits[bin_id])) for when, fill in sorted(rows.items())]
        for bin_id, rows in fills.items()
    }
    collected: dict[str, set[int]] = {bin_id: set() for bin_id in limits}
    for line in read_csv("collections.csv"):
        collected[line["bin_id"]].add(seconds(line["collected_at"]))
    assert found["collections"] == {bin_id: sorted(rows) for bin_id, rows in collected.items()}
    assert [zone["zone_id"] for zone in found["zones"]] == [f"PZ{n:03}" for n in range(1, 16)]
    assert [b["bin_id"] for zone in found["zones"] for b in zone["bins"]] == [f"B{n:03}" for n in range(1, 121)]

    # 더-38
    when = seconds("2026-11-17 02:11:10")
    assert [row for row in found["measurements"]["B083"] if row[0] == when] == [[when, "87.8", 1]]
    when = seconds("2026-11-30 08:02:00")
    assert [row for row in found["measurements"]["B002"] if row[0] == when] == [[when, "80", 0]]
    assert state_at(found, "B001", 0)[0] == "측정 전" and state_at(found, "B001", 300)[0] != "측정 전"

    # 더-39
    assert [(gap["start"], gap["end"]) for gap in found["gaps"]] == [
        ("2026-09-25 07:13:00", "2026-10-01 00:02:00"), ("2026-11-29 23:59:51", "2026-11-30 07:00:00"),
    ]  # fmt: skip

    # 더-37: 응답만으로 센 (초과, 정상, 미확인, 측정 전)
    def count(value: str, bins=limits) -> tuple[int, ...]:
        states = Counter(state_at(found, bin_id, seconds(value))[0] for bin_id in bins)
        return tuple(states[name] for name in ("초과", "정상", "미확인", "측정 전"))

    assert [count(f"2026-09-01 {hour}:00:00")[3] for hour in ("00", "01", "06", "12", "14")] == [120, 111, 68, 17, 0]
    assert {value: count(value) for value in (
        "2026-10-01 00:00:00", "2026-11-28 12:00:00", "2026-11-29 12:00:00", "2026-11-30 12:00:00",
    )} == {
        "2026-10-01 00:00:00": (20, 100, 0, 0),
        "2026-11-28 12:00:00": (10, 98, 12, 0),
        "2026-11-29 12:00:00": (9, 98, 13, 0),
        "2026-11-30 12:00:00": (21, 88, 11, 0),
    }  # fmt: skip
    # 더-43: 11/28 12:00의 PZ007과 PZ001
    zones = {zone["zone_id"]: [b["bin_id"] for b in zone["bins"]] for zone in found["zones"]}
    assert count("2026-11-28 12:00:00", zones["PZ007"]) == (2, 5, 1, 0)
    assert count("2026-11-28 12:00:00", zones["PZ001"]) == (0, 8, 0, 0)
    # 더-39: 10/01 00:00에는 모두 5일이나 6일 전 측정
    t = seconds("2026-10-01 00:00:00")
    assert Counter((t - state_at(found, b, t)[1][0]) // 86400 for b in limits) == {5: 62, 6: 58}


@needs_sample
def test_NFR11_샘플_원본_전체를_3초_안에_주고_gzip으로_줄어든다(user, raw_clean):
    assert cli.main(["load-raw", str(SAMPLE)]) == 0
    plain = user.client.get(PATH, headers={"Accept-Encoding": "identity"}).content
    started = time.perf_counter()
    with user.client.stream("GET", PATH, headers={"Accept-Encoding": "gzip"}) as answer:
        packed = b"".join(answer.iter_raw())
    took = time.perf_counter() - started
    print(f"재생 응답: 압축 전 {len(plain):,}바이트, 압축 뒤 {len(packed):,}바이트, {took:.2f}초")
    assert took <= 3.0, took
    assert json.loads(gzip.decompress(packed)) == json.loads(plain)
    assert len(packed) < len(plain) / 2
