"""서버 명령: python -m app.cli <명령> (설계.md 4.8절)"""

import argparse
import logging
import sys
from collections.abc import Callable, Sequence
from pathlib import Path

from app.cli import accounts, raw, results
from app.cli.console import CommandError
from app.core.errors import AppError
from app.core.logging import setup_logging
from app.core.middleware import describe_error

COMMANDS: dict[str, tuple[Callable[..., None], str]] = {
    "init-superadmin": (accounts.init_superadmin, "첫 최고관리자를 만듭니다. 이미 있으면 아무것도 하지 않습니다."),
    "add-superadmin": (accounts.add_superadmin, "최고관리자 계정을 새로 더합니다. 아이디와 비밀번호는 환경 변수나 입력으로 받습니다."),
    "disable-superadmin": (accounts.disable_superadmin, "최고관리자를 끕니다. 마지막 한 명은 끌 수 없습니다."),
    "enable-superadmin": (accounts.enable_superadmin, "꺼진 최고관리자를 다시 켭니다. 지운 회원은 되돌리지 않습니다."),
    "demote-superadmin": (accounts.demote_superadmin, "최고관리자의 역할을 낮춥니다. 마지막 한 명은 낮출 수 없습니다."),
    "set-superadmin-password": (accounts.set_superadmin_password, "최고관리자의 비밀번호를 정하고 그 로그인을 모두 끝냅니다."),
    "create-test-accounts": (accounts.create_test_accounts, "네 역할의 시험 계정을 만듭니다. 이미 있으면 그대로 둡니다."),
    "load-raw": (raw.load_raw, "원본 CSV 3개를 넣습니다. 이미 있으면 아무것도 하지 않습니다."),
    "reload-raw": (raw.reload_raw, "원본을 지우고 다시 넣습니다. 처음 넣은 날은 그대로입니다."),
    "cleanup": (results.cleanup, "24시간 지난 결과 묶음과 못 지운 Excel을 지웁니다."),
}
WITH_FOLDER = {"load-raw", "reload-raw"}
WITH_LOGIN_ID = {"disable-superadmin", "enable-superadmin", "demote-superadmin", "set-superadmin-password"}


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True, metavar="명령")
    for name, (_, text) in COMMANDS.items():
        sub = commands.add_parser(name, help=text, description=text)
        if name in WITH_FOLDER:
            sub.add_argument("folder", type=Path, metavar="폴더", help="CSV 3개가 있는 폴더")
        if name in WITH_LOGIN_ID:
            sub.add_argument("login_id", metavar="아이디", help="최고관리자의 아이디")
        if name == "demote-superadmin":
            sub.add_argument("role", choices=accounts.LOWER_ROLES, metavar="역할", help="MIDDLE, GENERAL, USER 중 하나")
    args = parser.parse_args(argv)
    command = args.command
    try:
        values = [getattr(args, name) for name in ("folder", "login_id", "role") if hasattr(args, name)]
        COMMANDS[command][0](*values)
    except AppError as error:
        print(f"{error.code}: {error.message}", file=sys.stderr)
        return 1
    except CommandError as error:
        print(error, file=sys.stderr)
        return 1
    except (KeyboardInterrupt, EOFError):
        print("\n멈췄습니다. 아무것도 바꾸지 않았습니다.", file=sys.stderr)
        return 1
    except Exception as error:
        # 오류 글에는 SQL이나 접속 정보가 있을 수 있어 보이지 않는다.
        logging.getLogger("app").error("command=%s %s", command, describe_error(error))
        print("명령을 끝내지 못했습니다. backend/logs/app.log를 확인하세요.", file=sys.stderr)
        return 1
    return 0


def run() -> int:
    setup_logging()
    return main()
