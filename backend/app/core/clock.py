"""지금 시각. 서버는 모두 이 함수만 쓴다.

시험에서 바꿔 끼울 수 있게 `clock.now_kst()`처럼 모듈을 거쳐 부른다.
"""

from datetime import datetime
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")


def now_kst() -> datetime:
    """한국시간, 초 단위. DB의 DATETIME과 같게 시간대 표시가 없는 값을 준다."""
    return datetime.now(KST).replace(microsecond=0, tzinfo=None)
