"""회원과 로그인의 입력과 출력(설계.md 4.2절). 글자 수는 Q-23, 문구는 요구사항 6절과 Q-113."""

import re
from typing import Annotated, Any

from email_validator import EmailNotValidError, validate_email
from pydantic import AfterValidator, BaseModel, BeforeValidator, WithJsonSchema, model_validator

from app.core.error_codes import (
    ERRORS,
    MSG_EMAIL_FORMAT,
    MSG_MISSING,
    MSG_PASSWORD_CONFIRM,
    MSG_PASSWORD_LENGTH,
    MSG_PHONE_FORMAT,
    MSG_TOO_LONG,
    MSG_TOO_SHORT,
)
from app.core.errors import input_error
from app.schemas.common import InModel, KstDateTime

_INVALID = ERRORS["VALIDATION_ERROR"].message


def _check_length(text: str, shortest: int, longest: int) -> str:
    if not text:
        raise input_error(MSG_MISSING)
    if len(text) < shortest:
        raise input_error(MSG_TOO_SHORT.format(n=shortest))
    if len(text) > longest:
        raise input_error(MSG_TOO_LONG.format(n=longest))
    return text


def check_login_id(value: str) -> str:
    text = _check_length(value.strip(), 4, 20)
    if not re.fullmatch(r"[A-Za-z0-9_]+", text):
        raise input_error(_INVALID)
    return text.lower()


def _check_display_name(value: str) -> str:
    return _check_length(value.strip(), 1, 50)


def _check_email(value: str) -> str:
    text = _check_length(value.strip(), 1, 254)
    try:
        # 메일 서버가 있는지는 묻지 않고 모양만 본다.
        result = validate_email(text, check_deliverability=False, allow_smtputf8=False)
    except EmailNotValidError:  # 모양 오류는 칸 문구(Q-190). 빈칸·길이는 공통 문구 그대로
        raise input_error(MSG_EMAIL_FORMAT) from None
    return _check_length(result.normalized.lower(), 1, 254)


def _check_phone(value: str | None) -> str | None:
    digits = re.sub(r"[\s-]", "", value or "")
    if not digits:
        return None
    if not re.fullmatch(r"[0-9]{10,11}", digits):  # 짧음·김·숫자 아님 모두 같은 문구(Q-190)
        raise input_error(MSG_PHONE_FORMAT)
    return digits


def check_password(value: str) -> str:
    if not 12 <= len(value) <= 128:
        raise input_error(MSG_PASSWORD_LENGTH)
    return value


def _check_new_password(value: str) -> str:
    """가입·회원 등록·비밀번호 변경·회원 상세의 새 비밀번호. 비워서 보내면 길이 문구가 아니라 “필수 항목입니다”(Q-219).

    빈칸도 글자이므로 아무것도 없을 때만 빈칸이다(Q-125). 서버 명령은 check_password를 그대로 쓴다.
    """
    if not value:
        raise input_error(MSG_MISSING)
    return check_password(value)


class _Different:
    """확인 칸이 비밀번호와 다르다는 표시"""


def _mark_different(data: Any, password: str, confirm: str) -> Any:
    """비밀번호의 길이가 틀려도 확인값이 다른 것을 함께 알리려고, 칸을 보기 전에 견준다(Q-112).

    어느 한 칸이 비었으면 견주지 않는다. 빈 칸은 “필수 항목입니다”가 그 칸의 문구다(Q-219).
    """
    if not isinstance(data, dict):
        return data
    first, second = data.get(password), data.get(confirm)
    if isinstance(first, str) and isinstance(second, str) and first and second and first != second:
        return {**data, confirm: _Different()}
    return data


def _check_confirm(value: Any) -> Any:
    if isinstance(value, _Different):
        raise input_error(MSG_PASSWORD_CONFIRM)
    if value == "":  # 비워서 보낸 확인 칸(Q-219)
        raise input_error(MSG_MISSING)
    return value


def _tidy_login_id(value: str) -> str:
    text = value.strip().lower()
    if not text:  # 빈칸은 틀린 횟수에 세지 않고 400(Q-125)
        raise input_error(MSG_MISSING)
    return text


def _not_empty(value: str) -> str:
    """비밀번호는 빈칸도 글자이므로 아무것도 없을 때만 빈칸이다(Q-125)."""
    if not value:
        raise input_error(MSG_MISSING)
    return value


LoginId = Annotated[str, AfterValidator(check_login_id), WithJsonSchema({"type": "string", "minLength": 4, "maxLength": 20})]
DisplayName = Annotated[str, AfterValidator(_check_display_name), WithJsonSchema({"type": "string", "minLength": 1, "maxLength": 50})]
Email = Annotated[str, AfterValidator(_check_email), WithJsonSchema({"type": "string", "format": "email", "maxLength": 254})]
Phone = Annotated[str | None, AfterValidator(_check_phone)]
Password = Annotated[
    str,
    AfterValidator(_check_new_password),
    WithJsonSchema({"type": "string", "format": "password", "minLength": 12, "maxLength": 128}),
]
PasswordConfirm = Annotated[
    str, BeforeValidator(_check_confirm), WithJsonSchema({"type": "string", "format": "password"})
]


class SignupIn(InModel):
    login_id: LoginId
    display_name: DisplayName
    email: Email
    phone: Phone = None
    password: Password
    password_confirm: PasswordConfirm

    @model_validator(mode="before")
    @classmethod
    def _compare(cls, data: Any) -> Any:
        return _mark_different(data, "password", "password_confirm")


class SignupOut(BaseModel):
    login_id: str


class LoginIn(InModel):
    login_id: Annotated[str, AfterValidator(_tidy_login_id)]
    password: Annotated[str, AfterValidator(_not_empty), WithJsonSchema({"type": "string", "format": "password"})]


class MeUserOut(BaseModel):
    id: int
    login_id: str
    display_name: str
    role: str


class MeMenuOut(BaseModel):
    code: str
    name: str
    path: str | None
    area: str
    in_nav: bool
    actions: list[str]


class MeOut(BaseModel):
    """로그인 상태"""

    user: MeUserOut
    menus: list[MeMenuOut]
    first_path: str | None


class CsrfOut(BaseModel):
    csrf_token: str


class ProfileIn(InModel):
    display_name: DisplayName
    email: Email
    phone: Phone


class ProfileOut(BaseModel):
    """내 정보"""

    login_id: str
    display_name: str
    email: str | None
    phone: str | None
    role: str
    status: str
    join_route: str
    created_at: KstDateTime


class PasswordChangeIn(InModel):
    # 비워서 보내면 맞지 않음(CURRENT_PASSWORD_MISMATCH)이 아니라 “필수 항목입니다”(Q-219). 빈칸 하나(" ")는 글자라
    # 비밀번호를 견주어 맞지 않음이 된다(Q-125). 다른 칸의 오류와 함께 errors[]에 칸마다 나온다(Q-112).
    current_password: Annotated[
        str, AfterValidator(_not_empty), WithJsonSchema({"type": "string", "format": "password"})
    ]
    new_password: Password
    new_password_confirm: PasswordConfirm

    @model_validator(mode="before")
    @classmethod
    def _compare(cls, data: Any) -> Any:
        return _mark_different(data, "new_password", "new_password_confirm")
