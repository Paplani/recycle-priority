"""반영된 기간(active_periods)"""

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ActivePeriod

PERIOD_HOURS = 12


def list_all(db: Session) -> list[ActivePeriod]:
    """최근 것부터"""
    return list(db.scalars(select(ActivePeriod).order_by(ActivePeriod.period_start.desc())))


def find(db: Session, period_start: datetime) -> ActivePeriod | None:
    """그 기간의 지금 결과. 반영된 것이 없으면 None.

    이 줄을 함께 읽는 잠금으로 잡는다. 여러 표를 차례로 읽는 동안 새 결과가 반영되어
    옛 숫자와 새 숫자가 한 응답에 섞이는 일을 막는다. 반영은 이 줄을 먼저 잠근다(설계.md 3.3절).
    """
    period = db.scalar(
        select(ActivePeriod)
        .where(ActivePeriod.period_start == period_start)
        .with_for_update(read=True)
    )
    if period is None or period.period_end - period.period_start != timedelta(hours=PERIOD_HOURS):
        return None
    return period
