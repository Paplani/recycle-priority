"""6단계 챗봇(FR-26, 더-08): 질문 11개, 숫자는 대시보드와 같은 값, 모르는 질문은 질문 목록, 대시보드 권한이 없으면 403"""

import pytest
from sqlalchemy import event, inspect
from sqlalchemy.exc import OperationalError

from app.services import chatbot
from tests.test_dashboard import (  # noqa: F401  (me, day28은 시험 준비)
    DAY28, FORBIDDEN, START, bin_row, dashboard, day28, hour_row, me, round2,
)  # fmt: skip

ASK = "/api/chatbot/ask"
QUESTIONS = "/api/chatbot/questions"
END = "2026-11-28 12:00:00"
ANSWER_KEYS = {"type", "question_id", "text", "value", "unit", "period", "questions"}
NUMBER_IDS = ("NUMBER_OVER_BINS", "NUMBER_OVER_COUNT", "NUMBER_OVER_RATE")


def ask(who, status: int = 200, **body) -> dict:
    body.setdefault("period_start", START)
    answer = who.send("POST", ASK, body)
    assert answer.status_code == status, answer.text
    return answer.json()


def test_질문은_11개(me):
    body = me.get(QUESTIONS).json()
    kinds = [q["kind"] for q in body["questions"]]
    assert (kinds.count("MEANING"), kinds.count("FILTER"), kinds.count("NUMBER")) == (5, 3, 3)
    assert [q["id"] for q in body["questions"]] == list(chatbot.QUESTION_IDS)
    assert all(set(q) == {"id", "kind", "text"} for q in body["questions"])


def test_질문_글은_모두_그_질문으로_고른다():
    for question in chatbot.QUESTIONS:
        assert chatbot.match(question.text) == [question.id]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("초과가 뭐야?", "MEANING_OVER"),
        ("수거함이 초과라는 건 무슨 뜻", "MEANING_OVER"),
        ("초과 관측 건수의 의미", "MEANING_OVER_COUNT"),
        ("초과율이란", "MEANING_OVER_RATE"),
        ("미확인이 뭔가요", "MEANING_UNKNOWN"),
        ("기간 선택은 어떻게 해?", "FILTER_PERIOD"),
        ("상태로 거르려면?", "FILTER_CONDITIONS"),
        ("지난주와 비교하고 싶어", "FILTER_COMPARE"),
        ("지금 몇 개가 초과야?", "NUMBER_OVER_BINS"),
        ("초과 관측 건수는 얼마", "NUMBER_OVER_COUNT"),
        ("초과 비율 얼마야", "NUMBER_OVER_RATE"),
    ],
)
def test_글로_물으면_정한_낱말로_고른다(text, expected):
    assert chatbot.match(text) == [expected]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("초과 비율 알려줘", "NUMBER_OVER_RATE"),  # 실제 앱 점검 c3
        ("초과 비율 알려 줘", "NUMBER_OVER_RATE"),
        ("초과 건수 보여 줘", "NUMBER_OVER_COUNT"),
        ("초과 건수 보여줘", "NUMBER_OVER_COUNT"),
        ("현재 초과 수거함 알려 주세요", "NUMBER_OVER_BINS"),
        ("현재 초과 수거함 보여 주세요", "NUMBER_OVER_BINS"),
        ("초과 비율이 뭔지 알려줘", "MEANING_OVER_RATE"),  # 뜻을 묻는 낱말이 함께 있으면 뜻
        ("초과 건수의 뜻을 보여 줘", "MEANING_OVER_COUNT"),
        ("현재 초과 수거함이 무엇인지 알려 주세요", "MEANING_OVER_BINS"),
        ("초과 비율이 무슨 말인지 알려줘", "MEANING_OVER_RATE"),  # “무슨 말”은 뜻 낱말(2026-12-08 사용자 결정)
        ("무슨 수거함이 초과인지 몇 개인지 알려줘", "NUMBER_OVER_BINS"),  # “무슨”만으로는 뜻이 아님
    ],
)
def test_알려_보여도_숫자로_보되_뜻을_물으면_뜻(text, expected):
    """2026-12-08 사용자 결정(설계.md 4.7절): “알려·보여”도 숫자 질문의 낱말. “뜻·뭐·무슨 말” 등이 함께 있으면 뜻 질문"""
    assert chatbot.match(text) == [expected]


@pytest.mark.parametrize("text", ["오늘 날씨 알려 줘", "초과 알려줘"])
def test_알려_보여만으로는_숫자를_짐작하지_않는다(text):
    """정한 낱말이 모자라면(날씨, 무엇의 숫자인지 없음) 숫자 질문이 아니다. 하나로 정해지지 않아 목록"""
    assert chatbot.match(text) == []


@pytest.mark.parametrize(
    "text",
    [
        "안녕하세요", "내일 날씨는?", "미확인 수거함은 몇 개", "초과 건수는 무슨 뜻이고 몇 건인가요", "기간과 구역 고르는 방법",
        "오늘 날씨 알려 줘",
        "무슨 수거함이 초과야", "초과 비율 무슨 %인가요",  # “무슨”만으로는 뜻이 아니고 숫자 낱말도 없음(2026-12-08 사용자 결정)
    ],
)
def test_하나로_정해지지_않으면_질문_목록(me, text):
    body = ask(me, text=text)
    assert body == {
        "type": "UNKNOWN", "question_id": None, "text": "이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:", "value": None, "unit": None,
        "period": None, "questions": me.get(QUESTIONS).json()["questions"],
    }  # fmt: skip


@pytest.mark.parametrize(
    "text",
    [
        "B008 적재율 몇 %야?", "PZ001 초과 건수 몇 건?",  # 더-13
        "b008 초과 비율 얼마야", "pz12 초과 수거함 몇 개", "B111은 초과 건수 몇 건이야", "B008 초과 건수 알려줘",
        "적재율 몇 %야?", "평균 적재율은 몇 %", "적재 초과 건수 몇 건",
    ],
)
def test_Q189_수거함_구역_ID나_적재가_든_숫자_질문은_목록(day28, text):
    """사용자 입장 QA P-1: 숫자로 잡혀도 수거함·구역 하나의 값이나 적재율을 짐작해 답하지 않는다(원문 456행)"""
    assert len(chatbot.match(text)) == 1 and chatbot.match(text)[0].startswith("NUMBER_")  # 낱말 규칙으로는 숫자 질문
    body = ask(day28, text=text)
    assert body == {
        "type": "UNKNOWN", "question_id": None, "text": "이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:", "value": None, "unit": None,
        "period": None, "questions": day28.get(QUESTIONS).json()["questions"],
    }  # fmt: skip


def test_Q189_ID나_적재가_없으면_지금처럼_숫자_뜻_질문은_그대로(day28):
    count = ask(day28, text="초과 건수 몇 건?")  # 더-13 셋째
    assert (count["type"], count["question_id"], count["value"]) == ("ANSWER", "NUMBER_OVER_COUNT", "21")
    assert "초과 건수는 21건입니다" in count["text"]
    # 앞에 영문자가 붙은 낱말은 ID로 보지 않는다
    assert ask(day28, text="AB12 초과 건수 몇 건?")["question_id"] == "NUMBER_OVER_COUNT"
    # 뜻 질문은 ID가 있어도 그대로 답한다
    meaning = ask(day28, text="B008의 초과 비율이 뭐야")
    assert (meaning["type"], meaning["question_id"]) == ("ANSWER", "MEANING_OVER_RATE")
    # 질문 단추(question_id)로 물은 숫자는 그대로
    assert ask(day28, question_id="NUMBER_OVER_RATE")["type"] == "ANSWER"


DATED = [
    # 숫자 날짜
    "2026-11-27 초과 건수는 몇 건인가요?", "11/27 초과 건수 몇 건", "11월 27일 초과 비율 얼마야", "27일 초과 건수 몇 건",
    "2026.11.27 초과 건수 몇 건", "2026/11/27 초과 비율 알려줘",
    # 날 말(띄어쓰기는 가리지 않음)
    "오늘 초과 건수는 몇 건?", "어제 초과 비율 알려줘", "그제 초과 건수 몇 건", "그저께 초과 건수 몇 건",
    "내일 초과 수거함 몇 개", "지난주 초과 건수 몇 건", "지난 주 초과 건수 몇 건", "이번 주 초과 비율 얼마",
    "이번주 초과 비율 얼마", "지난달 초과 건수 몇 건", "지난 달 초과 건수 보여 줘", "이번 달 초과 건수 몇 건",
    "이번달 초과 수거함 몇 개", "월요일 초과 건수 몇 건", "일요일엔 초과 비율 얼마야",
    # 달만·연도만·시각
    "11월 초과 건수 몇 건", "2026년 초과 비율 얼마야", "14시 초과 건수 몇 건", "오후 2시 초과 건수 몇 건",
    "오전 초과 수거함 몇 개", "14 시 초과 비율 얼마", "14:30 초과 건수 몇 건",
]  # fmt: skip


@pytest.mark.parametrize("text", DATED)
def test_Q223_날짜가_든_숫자_질문은_목록(day28, text):
    """날짜를 버리고 화면 기간의 숫자로 답하지 않는다(재점검 E3-3, 설계.md 4.7절)"""
    assert len(chatbot.match(text)) == 1 and chatbot.match(text)[0].startswith("NUMBER_")  # 낱말 규칙으로는 숫자 질문
    assert chatbot.names_date(text)
    body = ask(day28, text=text)
    assert body == {
        "type": "UNKNOWN", "question_id": None, "text": "이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:", "value": None, "unit": None,
        "period": None, "questions": day28.get(QUESTIONS).json()["questions"],
    }  # fmt: skip


def test_Q223_날짜가_없으면_숫자로_답하고_뜻_질문은_날짜가_있어도_답한다(day28):
    for text in ("초과 건수 몇 건?", "12시간 동안 초과 건수 몇 건?", "현재 초과 수거함 몇 개", "초과 비율 알려줘"):
        assert not chatbot.names_date(text), text
        assert ask(day28, text=text)["type"] == "ANSWER", text
    meaning = ask(day28, text="어제 초과 비율이 뭐야")
    assert (meaning["type"], meaning["question_id"]) == ("ANSWER", "MEANING_OVER_RATE")
    compare = ask(day28, text="지난주와 비교하고 싶어")
    assert (compare["type"], compare["question_id"]) == ("ANSWER", "FILTER_COMPARE")


OTHER_LENGTHS = [
    "24시간 동안 초과 건수 몇 건?", "3시간 동안 초과 비율 얼마야", "1시간 초과 수거함 몇 개", "24 시간 초과 건수 몇 건",
    "6시간 동안 초과 비율 알려줘", "12시간 말고 24시간 초과 건수 몇 건", "0.5시간 초과 건수 몇 건", "120시간 초과 건수 몇 건",
]  # fmt: skip


@pytest.mark.parametrize("text", OTHER_LENGTHS)
def test_Q223_기간_길이가_아닌_시간_길이가_든_숫자_질문은_목록(day28, text):
    """기간은 12시간 묶음이다. 다른 길이를 물으면 지금 기간의 숫자로 답하지 않는다(더-33, 설계.md 4.7절)"""
    assert len(chatbot.match(text)) == 1 and chatbot.match(text)[0].startswith("NUMBER_")
    assert not chatbot.names_date(text)  # 시각이 아니라 길이
    assert chatbot.names_other_length(text)
    body = ask(day28, text=text)
    assert body == {
        "type": "UNKNOWN", "question_id": None, "text": "이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:", "value": None, "unit": None,
        "period": None, "questions": day28.get(QUESTIONS).json()["questions"],
    }  # fmt: skip


MINUTE_LENGTHS = [
    "12시간 30분 동안 초과 건수 몇 건?", "30분 동안 초과 건수 몇 건?", "30 분 동안 초과 건수 몇 건?",
    "12 시간 30 분 초과 비율 얼마야", "90분 초과 수거함 몇 개", "12시간30분 초과 비율 알려줘",
]  # fmt: skip


@pytest.mark.parametrize("text", MINUTE_LENGTHS)
def test_Q223_숫자와_분이_든_길이가_있는_숫자_질문은_목록(day28, text):
    """분이 든 길이는 12시간이 아니므로 지금 기간의 숫자로 답하지 않는다(더-33, 설계.md 4.7절)"""
    assert len(chatbot.match(text)) == 1 and chatbot.match(text)[0].startswith("NUMBER_")
    assert not chatbot.names_date(text)  # 시각이 아니라 길이
    assert chatbot.names_other_length(text)
    body = ask(day28, text=text)
    assert body == {
        "type": "UNKNOWN", "question_id": None, "text": "이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:", "value": None, "unit": None,
        "period": None, "questions": day28.get(QUESTIONS).json()["questions"],
    }  # fmt: skip


def test_Q223_분이_든_길이가_있어도_뜻_질문은_그대로(day28):
    meaning = ask(day28, text="30분 초과 비율이 뭐야")
    assert (meaning["type"], meaning["question_id"]) == ("ANSWER", "MEANING_OVER_RATE")
    # 숫자 없이 “분”만 있는 글(“부분”, “몇 분”)은 길이로 보지 않는다
    assert not chatbot.names_other_length("일부분 초과 건수 몇 건")
    assert not chatbot.names_other_length("몇 분 동안 초과 건수 몇 건")


@pytest.mark.parametrize("text", ["12시간 동안 초과 건수 몇 건?", "12 시간 동안 초과 건수 몇 건?", "최근12시간 초과 건수 몇 건"])
def test_Q223_기간_길이와_같은_12시간은_지금_기간의_숫자(day28, text):
    assert not chatbot.names_date(text) and not chatbot.names_other_length(text)
    body = ask(day28, text=text)
    assert (body["type"], body["question_id"], body["value"]) == ("ANSWER", "NUMBER_OVER_COUNT", "21")
    assert body["text"] == f"{START} ~ {END} 기간, 전체 구역의 초과 건수는 21건입니다."
    assert body["period"] == {"start": START, "end": END}


def test_Q223_시간_길이가_있어도_뜻_질문과_시각은_그대로(day28):
    meaning = ask(day28, text="24시간 초과 비율이 뭐야")
    assert (meaning["type"], meaning["question_id"]) == ("ANSWER", "MEANING_OVER_RATE")
    # 시각(14시)이 함께 있으면 12시간이어도 날짜로 본다
    assert ask(day28, text="14시부터 12시간 초과 건수 몇 건")["type"] == "UNKNOWN"


def test_Q193_답_글의_지표_이름은_화면과_같다(day28, me):
    texts = [ask(day28, question_id=q)["text"] for q in chatbot.QUESTION_IDS]
    assert not any("초과 관측률" in text or "초과 관측 건수" in text for text in texts), texts
    assert ask(day28, question_id="NUMBER_OVER_RATE")["text"].startswith(f"{START} ~ {END} 기간, 전체 구역의 초과 비율은 5.36%")
    assert ask(day28, question_id="NUMBER_OVER_COUNT")["text"] == f"{START} ~ {END} 기간, 전체 구역의 초과 건수는 21건입니다."
    assert ask(day28, question_id="MEANING_OVER_COUNT")["text"].startswith("초과 건수는 ")
    assert ask(day28, question_id="MEANING_OVER_RATE")["text"].startswith("초과 비율은 ")


def test_뜻은_지표_정의의_낱말로_답한다(me):
    expected = {
        "MEANING_OVER": ("적재율 > 경보 기준", "같으면 초과가 아닙니다", "75·80·85·90"),
        "MEANING_OVER_COUNT": ("over_count의 합",),
        "MEANING_OVER_RATE": ("초과 건수 합 ÷ 유효 관측 건수 합 × 100", "계산 불가", "소수 둘째 자리"),
        "MEANING_OVER_BINS": ("is_over_threshold = 1인 수거함만", "기간이 끝나기 전 마지막 수거를 찾고"),
        "MEANING_UNKNOWN": ("마지막 수거 뒤 새 측정이 없는 상태", "0%나 정상으로 치지 않"),
    }
    for question_id, words in expected.items():
        body = ask(me, question_id=question_id)
        assert set(body) == ANSWER_KEYS
        assert (body["type"], body["question_id"], body["value"], body["period"]) == ("ANSWER", question_id, None, None)
        assert all(word in body["text"] for word in words), body["text"]
    for question_id in ("FILTER_PERIOD", "FILTER_CONDITIONS", "FILTER_COMPARE"):
        body = ask(me, question_id=question_id)
        assert body["type"] == "ANSWER" and body["text"]


def test_더08_숫자는_대시보드와_같은_값(day28):
    board = dashboard(day28)
    period = {"start": START, "end": END}
    bins = ask(day28, question_id="NUMBER_OVER_BINS")
    assert (bins["type"], bins["value"], bins["unit"], bins["period"]) == ("ANSWER", "10", "개", period)
    assert bins["value"] == str(board["kpi"]["over_bins"])
    assert bins["text"] == f"{START} ~ {END} 기간, 전체 구역의 현재 초과 수거함 수는 10개입니다."
    count = ask(day28, question_id="NUMBER_OVER_COUNT")
    assert (count["value"], count["unit"]) == (str(board["kpi"]["over_count"]), "건") == ("21", "건")
    assert "21건" in count["text"]
    rate = ask(day28, question_id="NUMBER_OVER_RATE")
    assert (rate["value"], rate["unit"]) == (board["over_rate"], "%")
    assert round2(rate["value"]) == "5.36"
    assert "5.36%" in rate["text"] and "초과 21건 ÷ 유효 관측 392건" in rate["text"]


def test_더08_구역을_고르면_그_구역의_값(day28):
    for zone in dashboard(day28)["zones"][:3]:
        part = dashboard(day28, zone_id=zone["zone_id"])
        values = [ask(day28, question_id=q, zone_id=zone["zone_id"])["value"] for q in NUMBER_IDS]
        assert values == [str(part["kpi"]["over_bins"]), str(part["kpi"]["over_count"]), part["over_rate"]]
        text = ask(day28, question_id="NUMBER_OVER_COUNT", zone_id=zone["zone_id"])["text"]
        assert f"{zone['zone_name']}({zone['zone_id']})의" in text


def test_더08_글로_물은_숫자도_같은_값(day28):
    assert ask(day28, text="지금 초과한 수거함은 몇 개야?")["value"] == "10"


def test_알려_보여로_물은_숫자도_대시보드와_같은_값(day28):
    board = dashboard(day28)
    rate = ask(day28, text="초과 비율 알려줘")
    assert (rate["type"], rate["question_id"], rate["value"]) == ("ANSWER", "NUMBER_OVER_RATE", board["over_rate"])
    count = ask(day28, text="초과 건수 보여 줘")
    assert (count["question_id"], count["value"]) == ("NUMBER_OVER_COUNT", "21")
    bins = ask(day28, text="현재 초과 수거함 알려 주세요")
    assert (bins["question_id"], bins["value"]) == ("NUMBER_OVER_BINS", "10")


def test_더08_대시보드_권한을_거두면_숫자는_403(day28, set_permission, browser):
    set_permission("USER", "DASHBOARD", "READ", False)
    for question_id in NUMBER_IDS:
        assert ask(day28, 403, question_id=question_id) == FORBIDDEN
    assert ask(day28, 403, text="초과 건수는 몇 건?") == FORBIDDEN
    assert ask(day28, 403, text="초과 비율 알려줘") == FORBIDDEN  # “알려·보여”로 숫자가 된 질문도 같음
    assert ask(day28, text="초과 비율이 뭔지 알려줘")["question_id"] == "MEANING_OVER_RATE"  # 뜻은 그대로
    assert ask(day28, question_id="MEANING_OVER")["type"] == "ANSWER"  # 뜻은 그대로
    assert ask(day28, text="안녕")["type"] == "UNKNOWN"


def test_챗봇_권한이_없으면_403(me, set_permission):
    set_permission("USER", "CHATBOT", "READ", False)
    assert (me.get(QUESTIONS).status_code, me.get(QUESTIONS).json()) == (403, FORBIDDEN)
    assert ask(me, 403, question_id="MEANING_OVER") == FORBIDDEN


def test_결과가_없는_기간은_조건에_맞는_데이터가_없다(day28):
    body = ask(day28, question_id="NUMBER_OVER_COUNT", period_start="2026-11-29 00:00:00")
    assert body == {
        "type": "NO_DATA", "question_id": "NUMBER_OVER_COUNT", "text": "조건에 맞는 데이터가 없습니다",
        "value": None, "unit": None, "period": {"start": "2026-11-29 00:00:00", "end": "2026-11-29 12:00:00"},
        "questions": None,
    }  # fmt: skip


def test_Q172_기간이_없으면_뜻과_필터는_답하고_숫자는_결과_없음(day28):
    for question in chatbot.QUESTIONS:
        for body in ({}, {"period_start": None}, {"zone_id": "Z1"}):
            answer = day28.send("POST", ASK, {"question_id": question.id, **body})
            assert answer.status_code == 200, answer.text
            if question.kind == "NUMBER":
                assert answer.json() == {
                    "type": "NO_DATA", "question_id": question.id, "text": "조건에 맞는 데이터가 없습니다",
                    "value": None, "unit": None, "period": None, "questions": None,
                }  # fmt: skip
            else:
                assert (answer.json()["type"], answer.json()["text"]) == ("ANSWER", question.answer)
                assert answer.json()["period"] is None


def test_Q172_글로_물어도_기간이_없으면_같다(day28):
    number = day28.send("POST", ASK, {"text": "지금 초과한 수거함은 몇 개야?"})
    assert (number.status_code, number.json()["type"], number.json()["question_id"]) == (
        200, "NO_DATA", "NUMBER_OVER_BINS",
    )  # fmt: skip
    assert number.json()["text"] == "조건에 맞는 데이터가 없습니다"
    meaning = day28.send("POST", ASK, {"text": "기간 선택은 어떻게 해?"})
    assert (meaning.json()["type"], meaning.json()["question_id"]) == ("ANSWER", "FILTER_PERIOD")
    unknown = day28.send("POST", ASK, {"text": "안녕"})
    assert unknown.json()["type"] == "UNKNOWN"
    tell = day28.send("POST", ASK, {"text": "초과 건수 보여 줘"})
    assert (tell.status_code, tell.json()["type"], tell.json()["question_id"], tell.json()["period"]) == (
        200, "NO_DATA", "NUMBER_OVER_COUNT", None,
    )  # fmt: skip


def test_Q172_기간이_없어도_대시보드_권한을_먼저_본다(day28, set_permission):
    set_permission("USER", "DASHBOARD", "READ", False)
    for body in ({"question_id": "NUMBER_OVER_RATE"}, {"text": "초과 건수는 몇 건?"}, {"text": "초과 비율 알려 줘"}):
        answer = day28.send("POST", ASK, body)
        assert (answer.status_code, answer.json()) == (403, FORBIDDEN)
    assert day28.send("POST", ASK, {"question_id": "MEANING_OVER"}).json()["type"] == "ANSWER"


NO_RESULT = "반영된 결과가 없습니다. 관리자가 결과를 반영하면 볼 수 있습니다."


def test_반영된_결과가_하나도_없어도_뜻은_답한다(me):
    assert ask(me, question_id="MEANING_OVER", period_start=None)["type"] == "ANSWER"
    assert ask(me, text="초과가 뭐야?")["type"] == "ANSWER"


def test_Q224_반영된_결과가_하나도_없으면_숫자_질문은_결과를_반영하라는_글(me):
    """대시보드·목록·기간 비교와 같은 글. 기간을 보냈든 안 보냈든, 없는 구역을 보냈든 같다(재점검 E3-4)"""
    for body in (
        {"question_id": "NUMBER_OVER_BINS", "period_start": None},
        {"question_id": "NUMBER_OVER_COUNT"},
        {"question_id": "NUMBER_OVER_RATE", "zone_id": "NOPE"},
    ):
        question_id = body["question_id"]
        assert ask(me, **body) == {
            "type": "NO_DATA", "question_id": question_id, "text": NO_RESULT,
            "value": None, "unit": None, "period": None, "questions": None,
        }  # fmt: skip
    assert ask(me, text="초과 건수 몇 건?")["text"] == NO_RESULT


def test_Q224_반영된_결과는_있는데_그_기간이_없으면_지금_글(day28):
    body = ask(day28, question_id="NUMBER_OVER_COUNT", period_start="2026-11-29 00:00:00")
    assert (body["type"], body["text"]) == ("NO_DATA", "조건에 맞는 데이터가 없습니다")
    assert ask(day28, question_id="NUMBER_OVER_COUNT", period_start=None)["text"] == "조건에 맞는 데이터가 없습니다"


def test_Q224_반영된_결과가_없어도_대시보드_권한을_먼저_본다(me, set_permission):
    set_permission("USER", "DASHBOARD", "READ", False)
    assert ask(me, 403, question_id="NUMBER_OVER_COUNT") == FORBIDDEN


def test_없는_구역은_대시보드처럼_400(day28):
    body = ask(day28, 400, question_id="NUMBER_OVER_BINS", zone_id="NOPE")
    assert body == {"code": "INVALID_FILTER", "message": "조회 조건을 확인해 주세요: 구역", "field": "zone_id"}


def test_관측이_0건이면_계산_불가(me, save_result):
    save_result(DAY28, [bin_row("B1")], [hour_row("B1", count=0)])
    body = ask(me, question_id="NUMBER_OVER_RATE")
    assert (body["type"], body["value"], body["unit"]) == ("ANSWER", None, "%")
    assert "계산 불가" in body["text"]
    assert ask(me, question_id="NUMBER_OVER_BINS")["value"] == "0"


@pytest.mark.parametrize(
    ("body", "field", "message"),
    [
        ({}, "question_id", "필수 항목입니다"),
        ({"question_id": "MEANING_OVER", "text": "초과"}, "text", "보낼 수 없는 항목입니다"),
        ({"question_id": "WEATHER"}, "question_id", "입력한 값을 확인해 주세요"),
        ({"text": "   "}, "text", "필수 항목입니다"),
        ({"text": "가" * 201}, "text", "200자까지 쓸 수 있습니다"),
        ({"text": 3}, "text", "입력한 값을 확인해 주세요"),
        ({"text": "초과", "history": []}, "history", "보낼 수 없는 항목입니다"),
    ],
)
def test_틀린_입력은_400(me, body, field, message):
    answer = me.send("POST", ASK, {"period_start": START, **body})
    assert answer.status_code == 400
    assert answer.json() == {"code": "VALIDATION_ERROR", "message": message, "field": field}


def test_기간은_정한_모양(me):
    answer = me.send("POST", ASK, {"question_id": "MEANING_OVER", "period_start": "2026-11-28"})
    assert (answer.status_code, answer.json()["code"]) == (400, "INVALID_DATETIME")


def test_대화는_저장하지_않는다(me, engine):
    assert not any("chat" in name for name in inspect(engine).get_table_names())


def test_R54_묻는_중_서버_오류는_조회_실패_문구(day28, engine):
    """챗봇 묻기는 POST지만 조회라 500 문구가 “데이터를 불러오지 못했습니다”다(요구사항 6절). 저장 POST는 그대로."""

    def fail(_conn, _cursor, statement, *_rest):
        if "active_periods" in statement or "INSERT INTO list_presets" in statement:
            raise OperationalError("비밀 SQL", None, Exception("비밀 까닭"))

    event.listen(engine, "before_cursor_execute", fail)
    try:
        asked = day28.send("POST", ASK, {"question_id": "NUMBER_OVER_COUNT", "period_start": START})
        saved = day28.send("POST", "/api/presets", {"name": "내 조건"})
    finally:
        event.remove(engine, "before_cursor_execute", fail)
    for answer, message in (
        (asked, "데이터를 불러오지 못했습니다"),
        (saved, "저장하지 못했습니다. 잠시 후 다시 시도하세요"),
    ):
        assert answer.status_code == 500, answer.text
        body = answer.json()
        assert body == {"code": "INTERNAL_ERROR", "message": message, "trace_id": body["trace_id"]}
        assert body["trace_id"]
        assert "비밀" not in answer.text
    assert asked.json()["trace_id"] != saved.json()["trace_id"]
    assert ask(day28, question_id="NUMBER_OVER_COUNT")["value"] == "21"  # 다시 물으면 답한다
