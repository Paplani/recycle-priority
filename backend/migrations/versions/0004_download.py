"""목록·대기 목록 CSV의 다운로드 권한 (설계.md 3.2·4.9절, FR-33, Q-248)

목록·상세(BINS)는 네 역할 모두 켜고, 수거 작업 대기 목록(QUEUE)은 최고관리자만 켠다.
중간관리자와 일반 관리자에게는 꺼진 줄을 넣고, 사용자에게는 줄 수 없는 권한이라 줄을 만들지 않는다.
이미 쓰는 DB에도 돌리므로 없는 줄만 넣고 있는 줄은 덮어쓰지 않는다.

번호: 0004
앞 번호: 0003
"""

from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

# (메뉴, 역할, 켜짐)
ROWS = [
    ("BINS", "SUPER", True),
    ("BINS", "MIDDLE", True),
    ("BINS", "GENERAL", True),
    ("BINS", "USER", True),
    ("QUEUE", "SUPER", True),
    ("QUEUE", "MIDDLE", False),
    ("QUEUE", "GENERAL", False),
]


def upgrade() -> None:
    now = datetime.now(timezone(timedelta(hours=9))).replace(microsecond=0, tzinfo=None)
    add = sa.text(
        "INSERT IGNORE INTO role_permissions (role, menu_id, action, granted, updated_at)"
        " SELECT :role, id, 'DOWNLOAD', :granted, :now FROM menus WHERE code = :code"
    )
    for code, role, granted in ROWS:
        op.execute(add.bindparams(role=role, granted=granted, now=now, code=code))


def downgrade() -> None:
    op.execute(
        "DELETE FROM role_permissions WHERE action = 'DOWNLOAD'"
        " AND menu_id IN (SELECT id FROM menus WHERE code IN ('BINS', 'QUEUE'))"
    )
