"""DB 표를 만드는 명령(alembic)의 시작점. 시험은 시험용 DB의 연결을 넘겨준다."""

from alembic import context

from app.core.db import get_engine
from app.models import Base


def run(connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


given = context.config.attributes.get("connection")
if given is not None:
    run(given)
else:
    with get_engine().connect() as connection:
        run(connection)
        connection.commit()
