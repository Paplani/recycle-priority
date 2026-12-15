"""지난 자료 재생 메뉴와 권한 (설계.md 3.2절, FR-32, Q-242)

메뉴 REPLAY를 대시보드 바로 다음에 넣고 네 역할의 접근·조회를 켠다.
이미 쓰는 DB에도 돌리므로 없는 줄만 넣고 있는 줄은 덮어쓰지 않는다. 뒤 메뉴는 순서만 1씩 민다.

번호: 0005
앞 번호: 0004
"""

from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

ROLES = ("SUPER", "MIDDLE", "GENERAL", "USER")
ACTIONS = ("ACCESS", "READ")
SORT_ORDER_MAX = 9999  # 메뉴 순서로 넣을 수 있는 가장 큰 값


def upgrade() -> None:
    connection = op.get_bind()
    if connection.scalar(sa.text("SELECT COUNT(*) FROM menus WHERE code = 'REPLAY'")) == 0:
        dashboard = connection.scalar(sa.text("SELECT sort_order FROM menus WHERE code = 'DASHBOARD'"))
        if dashboard is None:
            raise RuntimeError("DASHBOARD 메뉴가 없어 멈췄습니다. 바꾼 것은 없습니다.")
        last = connection.scalar(sa.text("SELECT MAX(sort_order) FROM menus"))
        if last + 1 > SORT_ORDER_MAX:
            raise RuntimeError(f"메뉴 순서가 {SORT_ORDER_MAX}를 넘게 되어 멈췄습니다. 바꾼 것은 없습니다.")
        connection.execute(
            sa.text("UPDATE menus SET sort_order = sort_order + 1 WHERE sort_order > :dashboard"),
            {"dashboard": dashboard},
        )
        connection.execute(
            sa.text(
                "INSERT INTO menus (code, name, path, area, sort_order, is_active, is_fixed, in_nav)"
                " VALUES ('REPLAY', '지난 자료 재생', '/replay', 'USER', :sort_order, 1, 0, 1)"
            ),
            {"sort_order": dashboard + 1},
        )
    now = datetime.now(timezone(timedelta(hours=9))).replace(microsecond=0, tzinfo=None)
    add = sa.text(
        "INSERT IGNORE INTO role_permissions (role, menu_id, action, granted, updated_at)"
        " SELECT :role, id, :action, 1, :now FROM menus WHERE code = 'REPLAY'"
    )
    for role in ROLES:
        for action in ACTIONS:
            connection.execute(add, {"role": role, "action": action, "now": now})


def downgrade() -> None:
    connection = op.get_bind()
    replay = connection.execute(sa.text("SELECT id, sort_order FROM menus WHERE code = 'REPLAY'")).one_or_none()
    if replay is None:
        return
    for table in ("delegations", "permission_logs", "role_permissions"):
        connection.execute(sa.text(f"DELETE FROM {table} WHERE menu_id = :id"), {"id": replay.id})
    connection.execute(sa.text("DELETE FROM menus WHERE id = :id"), {"id": replay.id})
    # 같은 순서를 쓰는 메뉴가 남아 있으면 당기지 않는다. 당기면 관리자가 정한 앞뒤가 바뀔 수 있다.
    same = sa.text("SELECT COUNT(*) FROM menus WHERE sort_order = :sort_order")
    if connection.scalar(same, {"sort_order": replay.sort_order}) == 0:
        connection.execute(
            sa.text("UPDATE menus SET sort_order = sort_order - 1 WHERE sort_order > :sort_order"),
            {"sort_order": replay.sort_order},
        )
