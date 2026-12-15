"""처음 메뉴와 권한 (설계.md 3.2절, 5.1절)

번호: 0002
앞 번호: 0001
"""

from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

# 이 파일은 처음 한 번 넣는 값이다. 나중에 모델이 바뀌어도 흔들리지 않게 값을 여기에 적는다.
# (code, 이름, 주소, 구역, 위쪽 메뉴에 보이는지)
MENUS = [
    ("DASHBOARD", "대시보드·기간 비교", "/dashboard", "USER", True),
    ("BINS", "목록·상세", "/bins", "USER", True),
    ("INSPECTIONS", "점검 요청·내 점검 요청", "/requests", "USER", True),
    ("CHATBOT", "챗봇", None, "USER", False),
    ("PRESETS", "조회 조건 저장", None, "USER", False),
    ("MEMBERS", "회원 관리", "/admin/members", "ADMIN", True),
    ("PERMISSIONS", "권한·메뉴 관리", "/admin/permissions", "ADMIN", True),
    ("RESULTS", "전처리 결과 관리", "/admin/results", "ADMIN", True),
    ("RAW", "별도 데이터 관리", "/admin/raw", "ADMIN", True),
    ("ACTIONS", "조치 요청 관리", "/admin/inspections", "ADMIN", True),
    ("QUEUE", "수거 작업 대기 목록", "/admin/queue", "ADMIN", True),
]

EVERYONE = {"SUPER": True, "MIDDLE": True, "GENERAL": True, "USER": True}
USER_ONLY = {"USER": True}
ADMINS = {"SUPER": True, "MIDDLE": False, "GENERAL": False}  # False = 꺼짐(△)

# 메뉴 → (기능, 역할마다 켜짐). 여기에 없는 짝은 줄 수 없는 권한(–)이라 줄을 만들지 않는다.
PERMISSIONS = {
    "DASHBOARD": (["ACCESS", "READ"], EVERYONE),
    "BINS": (["ACCESS", "READ"], EVERYONE),
    "INSPECTIONS": (["ACCESS", "READ", "CREATE"], USER_ONLY),
    "CHATBOT": (["ACCESS", "READ"], EVERYONE),
    "PRESETS": (["ACCESS", "READ", "CREATE"], EVERYONE),
    "MEMBERS": (["ACCESS", "READ", "CREATE", "UPDATE", "STATUS"], ADMINS),
    "PERMISSIONS": (["ACCESS", "READ", "UPDATE"], ADMINS),
    "RESULTS": (["ACCESS", "READ", "CREATE", "APPLY", "DOWNLOAD"], ADMINS),
    "RAW": (["ACCESS", "READ"], ADMINS),
    "ACTIONS": (["ACCESS", "READ", "UPDATE"], ADMINS),
    "QUEUE": (["ACCESS", "READ", "CREATE", "UPDATE"], ADMINS),
}

menus = sa.table(
    "menus",
    sa.column("id", sa.BigInteger),
    sa.column("code", sa.String),
    sa.column("name", sa.String),
    sa.column("path", sa.String),
    sa.column("area", sa.String),
    sa.column("sort_order", sa.Integer),
    sa.column("is_active", sa.Boolean),
    sa.column("is_fixed", sa.Boolean),
    sa.column("in_nav", sa.Boolean),
)
role_permissions = sa.table(
    "role_permissions",
    sa.column("role", sa.String),
    sa.column("menu_id", sa.BigInteger),
    sa.column("action", sa.String),
    sa.column("granted", sa.Boolean),
    sa.column("updated_at", sa.DateTime),
)


def upgrade() -> None:
    now = datetime.now(timezone(timedelta(hours=9))).replace(microsecond=0, tzinfo=None)
    op.bulk_insert(
        menus,
        [
            {
                "id": number,
                "code": code,
                "name": name,
                "path": path,
                "area": area,
                "sort_order": number,
                "is_active": True,
                "is_fixed": code == "PERMISSIONS",
                "in_nav": in_nav,
            }
            for number, (code, name, path, area, in_nav) in enumerate(MENUS, start=1)
        ],
    )
    menu_ids = {menu[0]: number for number, menu in enumerate(MENUS, start=1)}
    op.bulk_insert(
        role_permissions,
        [
            {
                "role": role,
                "menu_id": menu_ids[code],
                "action": action,
                "granted": granted,
                "updated_at": now,
            }
            for code, (actions, roles) in PERMISSIONS.items()
            for action in actions
            for role, granted in roles.items()
        ],
    )


def downgrade() -> None:
    op.execute(sa.delete(role_permissions))
    op.execute(sa.delete(menus))
