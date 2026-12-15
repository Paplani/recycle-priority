from sqlalchemy import text
from sqlalchemy.orm import Session


def check_db(db: Session) -> None:
    """DB에 물어본다. 연결하지 못하면 오류가 난다."""
    db.execute(text("SELECT 1"))
