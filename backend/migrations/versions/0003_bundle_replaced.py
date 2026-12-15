"""결과 묶음의 상태에 REPLACED를 더함 (설계.md 3.3절 `result_bundles`, 4.6절, 2026-12-09 Q-207)

다른 창에서 결과 화면을 열어 버린 앞 묶음을 REPLACED로 닫아, 그 묶음으로 오는 요청에 BUNDLE_REPLACED를 준다.
표와 칸은 그대로이고 값 검사(CHECK)만 바꾼다.

번호: 0003
앞 번호: 0002
"""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

NAME = "ck_result_bundles_status"
OLD = ("WAITING", "READY", "ERROR", "CANCELLED", "APPLIED", "STALE")
NEW = (*OLD, "REPLACED")


def _check(values: tuple[str, ...]) -> str:
    return "status IN ({})".format(", ".join(f"'{value}'" for value in values))


def upgrade() -> None:
    op.drop_constraint(op.f(NAME), "result_bundles", type_="check")
    op.create_check_constraint(op.f(NAME), "result_bundles", _check(NEW))


def downgrade() -> None:
    # 되돌리기 전에 REPLACED 묶음은 그전의 이름 CANCELLED로 바꾼다(옛 검사에 걸리지 않게).
    op.execute("UPDATE result_bundles SET status = 'CANCELLED' WHERE status = 'REPLACED'")
    op.drop_constraint(op.f(NAME), "result_bundles", type_="check")
    op.create_check_constraint(op.f(NAME), "result_bundles", _check(OLD))
