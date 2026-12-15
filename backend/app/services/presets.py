"""조회 조건 저장(설계.md 3.5·4.7절, 요구사항 FR-25, Q-104).

한 사람에 10개까지, (회원, 이름)은 겹칠 수 없다(DB 제약). 고치기는 없고 지우고 다시 저장한다. 남의 것은 403.
겹쳐 오는 저장(Chrome이 다시 보내는 요청)은 회원 줄을 FOR UPDATE로 잠그고 센 뒤 넣어 막는다.
"""

from typing import Any

from sqlalchemy import select, union
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import clock
from app.core.errors import AppError
from app.models import BinHourlyRow, BinLatestRow, ListPreset, User
from app.schemas.preset import PresetIn
from app.services.dashboard import filter_errors
from app.services.sessions import CurrentLogin

LIMIT = 10


def _item(preset: ListPreset) -> dict[str, Any]:
    return {
        "id": preset.id,
        "name": preset.name,
        "q": preset.q,
        "zone_id": preset.zone_id,
        "bin_type": preset.bin_type,
        "state": preset.state,
        "sort": preset.sort,
        "order": preset.order,
        "created_at": preset.created_at,
    }


def list_mine(db: Session, login: CurrentLogin) -> dict[str, Any]:
    found = db.scalars(select(ListPreset).where(ListPreset.user_id == login.user_id).order_by(ListPreset.id))
    return {"items": [_item(preset) for preset in found]}


def _check_filters(db: Session, data: PresetIn) -> None:
    """없는 구역·유형은 400 INVALID_FILTER(목록과 같음). 조건 저장에는 기간이 없으므로 반영된 모든 기간에서 찾는다.
    DB는 끝의 빈칸을 무시하고 견주므로 글자까지 같은지 파이썬에서 본다."""
    wrong = []
    if data.zone_id is not None:
        zones = set(db.scalars(union(select(BinLatestRow.zone_id), select(BinHourlyRow.zone_id))))
        if data.zone_id not in zones:
            wrong.append(("zone_id", "구역"))
    if data.bin_type is not None:
        if data.bin_type not in set(db.scalars(select(BinLatestRow.bin_type).distinct())):
            wrong.append(("bin_type", "유형"))
    error = filter_errors(wrong)
    if error is not None:
        raise error


def create(db: Session, login: CurrentLogin, data: PresetIn) -> dict[str, Any]:
    """같은 이름을 먼저 보고(409 DUPLICATE_PRESET), 다음에 개수(409 PRESET_LIMIT).
    다시 보낸 저장이 “10개까지”가 아니라 “이미 있는 이름”으로 보이게 하려는 순서다."""
    _check_filters(db, data)
    db.execute(select(User.id).where(User.id == login.user_id).with_for_update())
    mine = list(db.scalars(select(ListPreset).where(ListPreset.user_id == login.user_id)))
    if any(preset.name == data.name for preset in mine):
        raise AppError("DUPLICATE_PRESET", field="name")
    if len(mine) >= LIMIT:
        raise AppError("PRESET_LIMIT")
    preset = ListPreset(
        user_id=login.user_id,
        name=data.name,
        q=data.q,
        zone_id=data.zone_id,
        bin_type=data.bin_type,
        state=data.state,
        sort=data.sort,
        order=data.order,
        created_at=clock.now_kst(),
    )
    try:
        with db.begin_nested():
            db.add(preset)
            db.flush()
    except IntegrityError:
        # 회원 줄을 잠갔으므로 일어나지 않는다. 그래도 겹친 이름이면 같은 오류로 준다.
        raise AppError("DUPLICATE_PRESET", field="name") from None
    return _item(preset)


def delete(db: Session, login: CurrentLogin, preset_id: int) -> None:
    preset = db.scalar(select(ListPreset).where(ListPreset.id == preset_id).with_for_update())
    if preset is None:
        raise AppError("NOT_FOUND")
    if preset.user_id != login.user_id:
        raise AppError("FORBIDDEN")
    db.delete(preset)
    db.flush()

