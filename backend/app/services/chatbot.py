"""챗봇(설계.md 4.7절, 요구사항 FR-26). 외부 AI 없이 정해진 질문 11개에만 답한다. 대화는 저장하지 않는다.

- 뜻 5개: 요구사항 1.2절 지표 정의의 낱말을 그대로 쓴 짧은 답.
- 필터 3개: 화면에서 하는 방법.
- 숫자 3개: 대시보드와 같은 계산(services/dashboard.get_dashboard)을 period_start, zone_id 조건으로 부른다.
  DASHBOARD.READ가 없으면 403(원문 328행). 그 기간의 결과가 없으면 NO_DATA. 없는 구역은 대시보드처럼 400 INVALID_FILTER.
  기간(period_start)은 선택이다. 뜻·필터는 기간 없이 답하고, 숫자는 기간이 없으면 NO_DATA(period 없음, Q-172).
  권한을 먼저 보므로 DASHBOARD.READ가 없으면 기간이 없어도 403이다.
- 글로 물으면 질문마다 정한 낱말(아래 RULES)로 고른다. 맞는 질문이 하나가 아니면(0개 또는 2개 이상) UNKNOWN과 질문 목록.
  숫자를 짐작하지 않는다. 숫자 질문은 “몇·얼마”나 “알려·보여”가 있어야 하고, “알려·보여”로만 숫자를 물은 글에
  뜻을 묻는 낱말(“뜻·뭐·무슨 말” 등)이 함께 있으면 숫자 질문으로 보지 않는다(설계.md 4.7절, 2026-12-08 사용자 결정).
  숫자 질문으로 잡힌 글에 수거함 ID·구역 ID(B·PZ 뒤에 숫자가 붙은 낱말)나 “적재”가 있으면 숫자로 답하지 않고
  UNKNOWN과 질문 목록이다(Q-189, 사용자 입장 QA P-1). 같은 자리에서 날짜가 든 글도 UNKNOWN이다(Q-223).
  시간 길이(숫자와 “시간”)는 날짜가 아니다. 기간 길이와 같은 “12시간”은 숫자로 답하고 다른 길이는 UNKNOWN이다(Q-223).
  숫자와 “분”이 든 길이(30분, 12시간 30분)도 12시간이 아니므로 UNKNOWN이다(Q-223).
  뜻 질문은 그대로.
- 반영된 결과가 하나도 없으면(active_periods가 빔) 숫자 질문은 NO_DATA와 NO_RESULT_TEXT다(Q-224).
  반영된 결과는 있는데 그 기간·구역에 없으면 NO_DATA_TEXT 그대로.
- 답 글의 지표 이름은 화면과 같은 “초과 비율”·“초과 건수”다(Q-193). 값은 요구사항 1.2절의 초과 관측률·초과 관측 건수와 같다.
"""

import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import ActivePeriod
from app.services import dashboard, metrics, periods, permissions
from app.services.sessions import CurrentLogin

MEANING, FILTER, NUMBER = "MEANING", "FILTER", "NUMBER"
NO_DATA_TEXT = "조건에 맞는 데이터가 없습니다"  # 요구사항 6절
# 반영된 결과가 하나도 없을 때(Q-224). 대시보드·목록·기간 비교와 같은 글
NO_RESULT_TEXT = "반영된 결과가 없습니다. 관리자가 결과를 반영하면 볼 수 있습니다."
# 요구사항 6절 “이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다: (목록)”(Q-206). 목록은 questions로 준다
UNKNOWN_TEXT = "이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:"


@dataclass(frozen=True)
class Question:
    id: str
    kind: str
    text: str
    answer: str = ""  # 뜻과 필터의 답. 숫자는 계산해서 만든다


QUESTIONS: tuple[Question, ...] = (
    # ---------- 뜻: 요구사항 1.2절의 지표 정의 ----------
    Question(
        "MEANING_OVER", MEANING, "초과는 무슨 뜻인가요?",
        "초과는 적재율 > 경보 기준인 것입니다. 같으면 초과가 아닙니다. 기준은 수거함마다 다릅니다(75·80·85·90).",
    ),
    Question(
        "MEANING_OVER_COUNT", MEANING, "초과 건수는 무슨 뜻인가요?",
        "초과 건수는 기간 내 over_count의 합입니다(시간대 결과 bin_hourly). 단위는 건입니다.",
    ),
    Question(
        "MEANING_OVER_RATE", MEANING, "초과 비율은 무슨 뜻인가요?",
        "초과 비율은 초과 건수 합 ÷ 유효 관측 건수 합 × 100입니다. 관측이 0건이면 \"계산 불가\"입니다. "
        "소수 둘째 자리까지 보입니다.",
    ),
    Question(
        "MEANING_OVER_BINS", MEANING, "현재 초과 수거함은 무슨 뜻인가요?",
        "현재 초과 수거함 수는 최신 상태에서 is_over_threshold = 1인 수거함만 셉니다. 최신 상태는 기간이 끝나기 전 "
        "마지막 수거를 찾고, 그 뒤의 가장 최근 측정으로 판정합니다. 단위는 개입니다.",
    ),
    Question(
        "MEANING_UNKNOWN", MEANING, "미확인은 무슨 뜻인가요?",
        "미확인은 마지막 수거 뒤 새 측정이 없는 상태입니다. 0%나 정상으로 치지 않습니다.",
    ),
    # ---------- 필터: 화면에서 하는 방법(설계.md 5.3절) ----------
    Question(
        "FILTER_PERIOD", FILTER, "기간은 어떻게 고르나요?",
        "대시보드 위의 기간 칸에서 반영된 기간을 고르고 조회를 누릅니다. 기간은 시작 이상, 끝 미만이고 "
        "끝 = 시작 + 12시간입니다(한국시간).",
    ),
    Question(
        "FILTER_CONDITIONS", FILTER, "구역·유형·상태로 어떻게 거르나요?",
        "목록 화면에서 구역·유형·상태 칸을 고릅니다. ‘수거 권장’ 단추는 초과 수거함만, ‘미확인’ 단추는 미확인 "
        "수거함만 보입니다. 자주 쓰는 조건은 ‘조회 조건 저장’으로 이름을 붙여 10개까지 둘 수 있습니다.",
    ),
    Question(
        "FILTER_COMPARE", FILTER, "두 기간은 어떻게 비교하나요?",
        "기간 비교 화면에서 반영된 기간 목록으로 두 기간의 시작 시각을 고르고, 구역 하나 또는 전체를 고릅니다. "
        "두 기간의 초과 건수와 차이(고른 기간 − 비교 기간)가 보입니다.",
    ),
    # ---------- 숫자: 대시보드와 같은 계산 ----------
    Question("NUMBER_OVER_BINS", NUMBER, "현재 초과 수거함은 몇 개인가요?"),
    Question("NUMBER_OVER_COUNT", NUMBER, "초과 건수는 몇 건인가요?"),
    Question("NUMBER_OVER_RATE", NUMBER, "초과 비율은 몇 %인가요?"),
)  # fmt: skip

BY_ID = {question.id: question for question in QUESTIONS}
QUESTION_IDS = tuple(BY_ID)

# ---------- 글로 물을 때 고르는 낱말 ----------
# 빈칸과 문장 부호를 뺀 소문자 글에서 찾는다. all_of의 묶음마다 낱말 하나가 있어야 하고, none_of의 낱말은 없어야 한다.
# 질문 하나에 Rule이 여럿이면 그중 하나만 맞아도 그 질문에 맞는다.

# 뜻을 묻는 낱말(설계.md 4.7절 “뜻·뭐·무슨”). “무슨”은 ‘어느·어떤’으로도 쓰여 “무슨 말”만 뜻으로 본다
# (2026-12-08 사용자 결정). “무슨 뜻”·“무슨 의미”는 “뜻”·“의미”로 잡힌다.
_MEAN = ("뜻", "무엇", "뭐", "뭔", "무슨말", "의미", "정의", "이란", "설명")
_HOW = ("어떻게", "방법", "하려면", "어디서", "어디에서")
_NUM = ("몇", "얼마")  # 숫자를 묻는 낱말. 뜻을 묻는 낱말과 함께 있으면 뜻 질문에도 맞아 목록이 된다
_TELL = ("알려", "보여")  # 숫자를 보여 달라는 낱말(2026-12-08 사용자 결정, 실제 앱 점검 c3)
_OVER = ("초과",)
_COUNT = ("초과건수", "초과관측건수", "초과관측수", "초과횟수", "초과관측횟수")
_RATE = ("초과비율", "초과율", "초과관측률", "초과관측비율", "관측률")
_RATE_NUM = (*_RATE, "비율", "퍼센트", "%")
_BINS = ("초과수거함", "초과한수거함", "초과된수거함", "넘은수거함", "초과상태인수거함", "초과상태수거함")


@dataclass(frozen=True)
class Rule:
    all_of: tuple[tuple[str, ...], ...]
    none_of: tuple[str, ...] = ()


def _asks_number(all_of: tuple[tuple[str, ...], ...], none_of: tuple[str, ...] = ()) -> tuple[Rule, ...]:
    """숫자 질문: “몇·얼마”가 있거나, “알려·보여”가 있고 뜻을 묻는 낱말이 없다"""
    return Rule((*all_of, _NUM), none_of), Rule((*all_of, _TELL), (*none_of, *_MEAN))


RULES: dict[str, tuple[Rule, ...]] = {
    "MEANING_OVER": (Rule((_OVER, _MEAN), none_of=(*_COUNT, *_RATE, *_BINS)),),
    "MEANING_OVER_COUNT": (Rule((_COUNT, _MEAN)),),
    "MEANING_OVER_RATE": (Rule((_RATE, _MEAN)),),
    "MEANING_OVER_BINS": (Rule((_BINS, _MEAN)),),
    "MEANING_UNKNOWN": (Rule((("미확인",), _MEAN)),),
    "FILTER_PERIOD": (Rule((("기간",), (*_HOW, "고르", "골라", "선택", "바꾸")), none_of=("비교",)),),
    "FILTER_CONDITIONS": (
        Rule((("구역", "유형", "상태"), (*_HOW, "거르", "걸러", "필터", "고르", "골라", "선택")), none_of=("비교",)),
    ),
    "FILTER_COMPARE": (Rule((("비교",),)),),
    "NUMBER_OVER_BINS": _asks_number((_OVER, ("수거함", "개")), none_of=(*_COUNT, *_RATE_NUM)),
    "NUMBER_OVER_COUNT": _asks_number((_OVER, ("건",)), none_of=(*_RATE_NUM, *_BINS)),
    "NUMBER_OVER_RATE": _asks_number((_RATE_NUM,)),
}
assert set(RULES) == set(BY_ID)

_NOT_WORD = re.compile(r"[\s?!.,~·'\"“”‘’()\[\]{}:;/\\-]+")

# 숫자 질문이 대시보드 전체·구역 값이 아닌 것을 묻는 표시(Q-189): 수거함 ID(B+숫자)·구역 ID(PZ+숫자), “적재”.
# 앞에 영문자가 붙은 낱말(예: “AB12”)은 ID로 보지 않는다. 대소문자는 무시한다.
_TARGET_ID = re.compile(r"(?<![a-z])(?:b|pz)\d", re.IGNORECASE)
_FILL = "적재"


# 날짜가 든 글(Q-223). 숫자 질문으로 잡혀도 숫자로 답하지 않는다. 빈칸을 뺀 글에서 찾는다(띄어쓰기는 가리지 않음).
# 숫자 날짜(2026-11-27, 11/27, 2026.11.27), 숫자와 년·월·일(2026년, 11월, 27일), 시각(14시, 14:30).
# “12시간”처럼 “시” 뒤에 “간”이 붙은 것은 시각이 아니라 길이라 보지 않는다.
_DATE_NUMBER = re.compile(
    r"\d{1,4}[-/]\d{1,2}|\d{4}\.\d{1,2}\.\d{1,2}|\d+(?:년|월|일)|\d+시(?!간)|\d{1,2}:\d{2}"
)
# 날 말과 오전·오후. “요일”은 월요일~일요일을 모두 덮는다.
_DATE_WORDS = ("오늘", "어제", "그제", "그저께", "내일", "지난주", "이번주", "지난달", "이번달", "요일", "오전", "오후")


def names_date(text: str) -> bool:
    """날짜가 든 글인지(Q-223)"""
    compact = re.sub(r"\s+", "", text)
    return bool(_DATE_NUMBER.search(compact)) or any(word in compact for word in _DATE_WORDS)


# 시간 길이(숫자와 “시간”, Q-223). 빈칸을 뺀 글에서 찾으므로 “12 시간”도 같다. 앞에 숫자가 붙은 자리에서는 시작하지 않는다.
_LENGTH = re.compile(r"(?<!\d)(\d+)시간")
# 숫자와 “분”이 든 길이(Q-223). “30분”, “12시간 30분”, 띄어 쓴 “30 분” 모두. 분이 있으면 12시간이 아니다.
_MINUTES = re.compile(r"\d분")


def names_other_length(text: str) -> bool:
    """기간 길이(12시간)가 아닌 시간 길이가 든 글인지(Q-223, 설계.md 4.7절).

    “12시간”은 지금 기간을 뜻하므로 숫자로 답하고, “24시간”·“3시간”·“1시간”처럼 다른 길이는 답하지 않는다.
    “012시간”은 12로 읽는다. 길이가 여럿이면 하나라도 다르면 다른 길이다.
    숫자와 “분”이 든 길이(“30분”, “12시간 30분”)는 12시간이 아니므로 다른 길이다.
    """
    compact = re.sub(r"\s+", "", text)
    if _MINUTES.search(compact):
        return True
    return any(int(found) != periods.PERIOD_HOURS for found in _LENGTH.findall(compact))


def normalize(text: str) -> str:
    return _NOT_WORD.sub("", text).lower()


def match(text: str) -> list[str]:
    """글에 맞는 질문 ID들(질문 순서)"""
    words = normalize(text)
    found = []
    for question_id, rules in RULES.items():
        if any(_fits(words, rule) for rule in rules):
            found.append(question_id)
    return found


def names_target(text: str) -> bool:
    """수거함 ID·구역 ID나 “적재”가 든 글인지(Q-189). 숫자 질문으로 잡혀도 숫자로 답하지 않는다"""
    return bool(_TARGET_ID.search(text)) or _FILL in normalize(text)


def _fits(words: str, rule: Rule) -> bool:
    return all(any(word in words for word in group) for group in rule.all_of) and not any(
        word in words for word in rule.none_of
    )


# ---------- 답 ----------


def question_list() -> list[dict[str, str]]:
    return [{"id": q.id, "kind": q.kind, "text": q.text} for q in QUESTIONS]


def _reply(kind: str, text: str, question_id: str | None = None, **values: Any) -> dict[str, Any]:
    return {
        "type": kind,
        "question_id": question_id,
        "text": text,
        "value": values.get("value"),
        "unit": values.get("unit"),
        "period": values.get("period"),
        "questions": values.get("questions"),
    }


def _at(value: datetime) -> str:
    return value.strftime("%Y-%m-%d %H:%M:%S")


def _number(db: Session, question: Question, period_start: datetime, zone_id: str | None) -> dict[str, Any]:
    board = dashboard.get_dashboard(db, period_start, zone_id)
    if board["result_state"] != "OK":
        period = {"start": period_start, "end": period_start + timedelta(hours=periods.PERIOD_HOURS)}
        return _reply("NO_DATA", NO_DATA_TEXT, question.id, period=period)
    period = board["period"]
    if zone_id is None:
        where = "전체 구역"
    else:  # 대시보드가 이미 걸렀다. 두 결과 가운데 하나에는 그 구역이 있다
        names = {line.zone_id: line.zone_name for line in board["bins"]}
        names.update((zone.zone_id, zone.zone_name) for zone in board["zones"])
        where = f"{names.get(zone_id, zone_id)}({zone_id})"
    head = f"{_at(period['start'])} ~ {_at(period['end'])} 기간, {where}의"
    if question.id == "NUMBER_OVER_BINS":
        value = board["kpi"]["over_bins"]
        return _reply(
            "ANSWER", f"{head} 현재 초과 수거함 수는 {value}개입니다.", question.id,
            value=Decimal(value), unit="개", period=period,
        )  # fmt: skip
    if question.id == "NUMBER_OVER_COUNT":
        value = board["kpi"]["over_count"]
        return _reply(
            "ANSWER", f"{head} 초과 건수는 {value}건입니다.", question.id,
            value=Decimal(value), unit="건", period=period,
        )  # fmt: skip
    over, count, rate = board["kpi"]["over_count"], board["measurement_count"], board["over_rate"]
    if rate is None:
        text = f"{head} 초과 비율은 계산 불가입니다(유효 관측 0건)."
    else:
        text = f"{head} 초과 비율은 {metrics.round2(rate)}%입니다(초과 {over}건 ÷ 유효 관측 {count}건 × 100)."
    return _reply("ANSWER", text, question.id, value=rate, unit="%", period=period)


def ask(
    db: Session,
    login: CurrentLogin,
    question_id: str | None,
    text: str | None,
    period_start: datetime | None,
    zone_id: str | None,
) -> dict[str, Any]:
    if question_id is None:
        found = match(text or "")
        if len(found) != 1:
            return _reply("UNKNOWN", UNKNOWN_TEXT, questions=question_list())
        question_id = found[0]
        # 숫자를 짐작하지 않는다: 수거함·구역 ID나 “적재”(Q-189), 날짜와 기간 길이가 아닌 시간 길이(Q-223)
        if BY_ID[question_id].kind == NUMBER and (
            names_target(text or "") or names_date(text or "") or names_other_length(text or "")
        ):
            return _reply("UNKNOWN", UNKNOWN_TEXT, questions=question_list())
    question = BY_ID[question_id]
    if question.kind != NUMBER:
        return _reply("ANSWER", question.answer, question.id)
    # 숫자 질문은 대시보드 조회 권한도 있어야 한다(원문 328행, 더-08)
    if not permissions.can(db, login.role, "DASHBOARD", "READ"):
        raise AppError("FORBIDDEN")
    if db.scalar(select(ActivePeriod.period_start).limit(1)) is None:  # 반영된 결과가 하나도 없다(Q-224)
        return _reply("NO_DATA", NO_RESULT_TEXT, question.id)
    if period_start is None:  # 볼 기간이 없다(Q-172)
        return _reply("NO_DATA", NO_DATA_TEXT, question.id)
    return _number(db, question, period_start, zone_id)
