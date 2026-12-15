"""모든 표가 함께 쓰는 것."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated

from sqlalchemy import BigInteger, CheckConstraint, DateTime, MetaData, Numeric, String
from sqlalchemy.orm import DeclarativeBase, mapped_column

from app.core import clock


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_N_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


def table_args(*items):
    """모든 표의 글자와 비교 규칙을 같게 한다. utf8mb4_bin은 대소문자를 구분한다."""
    return (
        *items,
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_bin",
        },
    )


def one_of(column: str, *values: str) -> CheckConstraint:
    """정한 값만 들어가게 한다."""
    allowed = ", ".join(f"'{v}'" for v in values)
    return CheckConstraint(f"{column} IN ({allowed})", name=column)


ROLES = ("SUPER", "MIDDLE", "GENERAL", "USER")
ACTIONS = ("ACCESS", "READ", "CREATE", "UPDATE", "DOWNLOAD", "APPLY", "STATUS")

Pk = Annotated[int, mapped_column(BigInteger, primary_key=True, autoincrement=True)]
BigInt = Annotated[int, mapped_column(BigInteger)]
Code = Annotated[str, mapped_column(String(20))]
BinId = Annotated[str, mapped_column(String(50))]  # 수거함, 구역, 측정, 수거의 ID
Name = Annotated[str, mapped_column(String(200))]  # 수거함과 구역의 이름
Percent = Annotated[Decimal, mapped_column(Numeric(11, 8))]
At = Annotated[datetime, mapped_column(DateTime)]
CreatedAt = Annotated[datetime, mapped_column(DateTime, default=lambda: clock.now_kst())]
UpdatedAt = Annotated[
    datetime,
    mapped_column(DateTime, default=lambda: clock.now_kst(), onupdate=lambda: clock.now_kst()),
]
