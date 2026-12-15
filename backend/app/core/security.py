"""비밀번호와 토큰. 원래 값은 DB와 기록에 남기지 않는다."""

import hashlib
import secrets

from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

_hasher = PasswordHash((Argon2Hasher(),))  # Argon2id
# 없는 아이디일 때도 같은 시간이 걸리게 견주는 값. 이 값에 맞는 비밀번호는 아무도 모른다.
_NOBODY = _hasher.hash(secrets.token_urlsafe(32))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    matched = _hasher.verify(password, password_hash or _NOBODY)
    return matched and password_hash is not None


def new_token() -> str:
    return secrets.token_hex(32)


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def same_text(a: str, b: str) -> bool:
    """틀린 자리에 따라 걸리는 시간이 달라지지 않게 견준다."""
    return secrets.compare_digest(a.encode(), b.encode())
