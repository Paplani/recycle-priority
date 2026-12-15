"""반복 초과(FR-36, 설계.md 3.6·4.9절). 같은 시각 반영 기간을 고르고 구역별 합을 읽는다. 판정은 metrics가 한다.

대시보드와 구역 상세가 같은 함수를 부른다.
"""

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ActivePeriod
from app.services import metrics, periods

PERIOD_COUNT = 3  # 고른 기간을 넣어 최근 3개(Q-261)


@dataclass(frozen=True)
class RepeatSums:
    """판정에 볼 기간들의 구역별 합. 오래된 기간부터다."""

    by_period: list[tuple[datetime, dict[str, metrics.ZoneCount]]]

    @property
    def state(self) -> str:
        """구역과 상관없는 판정 상태: 같은 시각 반영 기간이 모자라는지"""
        return metrics.repeat_state(len(self.by_period))

    def judge(self, zone_id: str) -> metrics.Repeat:
        return metrics.judge_repeat([(start, zones.get(zone_id)) for start, zones in self.by_period])


def same_time_periods(db: Session, period: ActivePeriod) -> list[ActivePeriod]:
    """시작 시:분:초가 고른 기간과 같고 고른 기간 이하인 반영 기간 중 최근 3개(고른 기간 포함). 오래된 것부터.

    기간 줄마다 periods.find로 함께 읽는 잠금을 잡아 읽는 동안 새 결과가 섞이지 않게 한다(설계.md 4.9절).
    """
    starts = db.scalars(
        select(ActivePeriod.period_start)
        .where(ActivePeriod.period_start <= period.period_start)
        .order_by(ActivePeriod.period_start.desc())
    ).all()
    found: list[ActivePeriod] = []
    for start in starts:
        if start.time() != period.period_start.time():
            continue
        same = periods.find(db, start)
        if same is not None:
            found.append(same)
        if len(found) == PERIOD_COUNT:
            break
    return found[::-1]


def read(db: Session, period: ActivePeriod) -> RepeatSums:
    return RepeatSums(
        [
            (same.period_start, {zone.zone_id: zone for zone in metrics.zone_counts(db, same)})
            for same in same_time_periods(db, period)
        ]
    )
