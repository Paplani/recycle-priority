#!/bin/bash
# 처음 받은 저장소를 데모 자료가 채워진 상태까지 준비한다. 저장소 맨 위에서: bash scripts/demo_setup.sh
# 하는 일: .env 만들기(없을 때만) → DB 켜기 → 서버·화면 설치 → DB 표 → 계정 → 샘플 원본 → 결과 Excel → 점검 요청·대기 목록
# 중간에 멈췄으면 같은 명령을 다시 실행한다. 이미 된 일은 건너뛴다. 지우는 일은 하지 않는다.
# 비밀번호는 묻는 대로 치거나 환경 변수 DEMO_PASSWORD로 준다. 화면에 보이지 않고 다른 명령의 인자로도 넘기지 않는다.
set +x +a
set -eu

# LC_ALL=C이면 파이썬이 한글이 든 설정 파일(alembic.ini)을 읽지 못한다. 풀면 파이썬이 UTF-8로 읽는다.
case "${LC_ALL:-}" in C | POSIX) unset LC_ALL ;; esac

# 비밀번호는 이 셸의 변수로만 두고, 쓰는 명령에만 환경 변수로 준다(npm, docker에는 넘어가지 않음).
unset demo_password
demo_password="${DEMO_PASSWORD:-}"
unset DEMO_PASSWORD

saved_tty=""
cleanup() {
  if [ -n "$saved_tty" ]; then stty "$saved_tty" 2>/dev/null || true; fi
}
trap cleanup EXIT
trap 'printf "\n멈췄습니다. 다시 실행하면 이어서 합니다.\n" >&2; exit 130' INT
trap 'exit 143' HUP TERM

fail() {
  printf '\n%s\n' "$1" >&2
  exit 1
}

step() {
  printf '\n== %s\n' "$1"
}

cd "$(dirname "$0")/.." || fail "저장소 폴더로 갈 수 없습니다."

RAW_FOLDER="data/재활용_수거_우선순위/샘플 CSV"
PYTHON=".venv/bin/python"  # backend/ 안에서 쓴다

# ---------- 1. 준비물. 없으면 아무것도 바꾸지 않고 멈춘다 ----------
step "1/8 준비물 확인"
missing=""
need() {
  missing="${missing}
- $1"
}

if ! command -v docker >/dev/null 2>&1; then
  need "Docker가 없습니다. Docker Desktop(https://docs.docker.com/get-docker/)을 깔고 켜세요."
elif ! docker compose version >/dev/null 2>&1; then
  need "'docker compose'를 쓸 수 없습니다. Docker Compose 플러그인(https://docs.docker.com/compose/install/)을 까세요."
elif ! docker info >/dev/null 2>&1; then
  need "Docker가 꺼져 있거나 쓸 권한이 없습니다. Docker를 켠 뒤 다시 실행하세요."
fi
command -v uv >/dev/null 2>&1 || need "uv가 없습니다. https://docs.astral.sh/uv/getting-started/installation/ 을 보고 까세요(Python 3.12는 uv가 받아 옵니다)."
if ! command -v node >/dev/null 2>&1; then
  need "Node.js가 없습니다. Node.js 24(https://nodejs.org)를 까세요."
else
  node_version=$(node --version 2>/dev/null || true)
  case "$node_version" in
    v24.*) ;;
    *) need "Node.js 24가 필요합니다. 지금은 ${node_version:-알 수 없는 버전}입니다." ;;
  esac
fi
command -v npm >/dev/null 2>&1 || need "npm이 없습니다. Node.js 24와 함께 깔립니다."

for path in scripts/make_env.sh scripts/demo_data.py .env.example compose.yaml backend/requirements.txt \
  frontend/package-lock.json "$RAW_FOLDER" docs/syncbox; do
  [ -e "$path" ] || need "저장소에 ${path} 이(가) 없습니다. 저장소를 다시 받으세요."
done

if [ -n "$missing" ]; then
  fail "준비물이 모자라 시작하지 않았습니다. 아무것도 바꾸지 않았습니다.${missing}"
fi
if [ -z "$demo_password" ] && [ ! -t 0 ]; then
  fail "비밀번호를 물어볼 수 없습니다. 터미널에서 실행하거나 환경 변수 DEMO_PASSWORD(12~128자)를 정하세요. 아무것도 바꾸지 않았습니다."
fi
if [ -n "$demo_password" ] && { [ "${#demo_password}" -lt 12 ] || [ "${#demo_password}" -gt 512 ]; }; then
  # 글자 수는 demo_data.py가 다시 본다(셸은 설정에 따라 바이트로 셀 수 있음).
  fail "DEMO_PASSWORD는 12~128자여야 합니다. 아무것도 바꾸지 않았습니다."
fi
echo "모두 있습니다."

# ---------- 2. .env ----------
step "2/8 설정 파일(.env)"
if [ -e .env ] || [ -L .env ]; then
  echo ".env가 이미 있어 그대로 씁니다."
else
  # DB 볼륨에는 처음 정한 비밀번호가 남는다. 볼륨이 있는데 .env를 새로 만들면 로그인할 수 없게 된다.
  volumes=$(docker compose --env-file .env.example config 2>/dev/null \
    | awk '/^[^ ]/ { top = $1 } top == "volumes:" && $1 == "name:" { print $2 }') || volumes=""
  for volume in $volumes; do
    if docker volume inspect "$volume" >/dev/null 2>&1; then
      fail ".env는 없는데 전에 쓰던 DB(도커 볼륨 ${volume})가 남아 있습니다. .env를 새로 만들면 그 DB에 로그인할 수 없어서 멈췄습니다.
그 DB를 쓰던 폴더에서 실행하거나, 그때 쓰던 .env를 저장소 맨 위에 두고 다시 실행하세요. 아무것도 바꾸지 않았습니다."
    fi
  done
  bash scripts/make_env.sh >/dev/null || fail ".env를 만들지 못했습니다."
  echo ".env를 만들었습니다(DB 비밀번호는 무작위)."
fi

# ---------- 3. DB ----------
step "3/8 MariaDB 켜기 (처음에는 이미지를 받느라 몇 분 걸릴 수 있습니다)"
db_up() {
  docker compose up -d --wait "$@" || return 1
  # 앞에서 포트가 겹쳐 켜지 못한 컨테이너는 포트가 빈 뒤 다시 켜도 포트 없이 켜질 때가 있다.
  case "$(docker compose port mariadb 3306 2>/dev/null)" in
    *:[1-9]*) return 0 ;;
  esac
  return 2
}
code=0
db_up || code=$?
# 컨테이너만 새로 만든다. 자료(볼륨)는 그대로다.
if [ "$code" -eq 2 ]; then
  code=0
  db_up --force-recreate || code=$?
fi
if [ "$code" -ne 0 ]; then
  fail "MariaDB를 켜지 못했습니다.
- 위에 'port is already allocated'나 'address already in use'가 있으면 다른 프로그램이 같은 포트를 쓰고 있습니다. .env의 DB_PORT를 비어 있는 번호(예: 3307)로 바꾸고 다시 실행하세요.
- 그 밖에는 'docker compose logs mariadb'로 까닭을 보고 다시 실행하세요."
fi

# ---------- 4. 서버 설치, 쓰는 DB인지 확인 ----------
step "4/8 서버 설치"
# requirements.txt는 늘 맞춰 본다. 다 깔려 있으면 바로 끝나고, 깔다가 끊겼으면 이어서 깐다.
(
  cd backend \
    && { [ -x "$PYTHON" ] || uv venv --python 3.12 .venv; } \
    && uv pip install --python "$PYTHON" -r requirements.txt
) || fail "서버를 설치하지 못했습니다. 인터넷 연결을 확인하고 다시 실행하세요."

demo_data() {
  (cd backend && "$PYTHON" ../scripts/demo_data.py "$1")
}

# 표를 만들기 전에 본다. 데모 계정 말고 다른 회원이 있으면 여기서 멈춘다.
demo_data check-db || exit 1

# ---------- 5. 비밀번호 ----------
step "5/8 데모 계정 비밀번호"

# 0: 씀, 2: 글자 수가 틀림, 그 밖: 이미 있는 데모 계정의 비밀번호와 다르거나 확인하지 못함
check_password() {
  (cd backend && DEMO_PASSWORD="$demo_password" "$PYTHON" ../scripts/demo_data.py check-password)
}

# 한 줄을 읽어 answer에 둔다. 화면에 보이지 않게 하는 일은 묻는 동안 내내 켜 둔다(미리 친 글도 보이지 않게).
ask() {
  printf '%s' "$1" >&2
  answer=""
  IFS= read -r answer || fail "입력이 끝나 멈췄습니다. 다시 실행하면 이어서 합니다."
  printf '\n' >&2
}

unset answer
if [ -n "$demo_password" ]; then
  echo "환경 변수 DEMO_PASSWORD를 씁니다."
  check_password || exit 1
else
  echo "데모 계정 다섯 개가 함께 쓸 비밀번호를 정하세요(12~128자, 화면에 보이지 않음)."
  echo "전에 이 명령으로 계정을 만들었으면 그때 정한 비밀번호를 치세요."
  saved_tty=$(stty -g)  # 어떻게 끝나도 cleanup이 되돌린다
  stty -echo
  while :; do
    ask "비밀번호: "
    demo_password="$answer"
    if [ -z "$demo_password" ]; then
      echo "비밀번호를 치세요." >&2
      continue
    fi
    ask "비밀번호 확인: "
    if [ "$answer" != "$demo_password" ]; then
      echo "두 비밀번호가 다릅니다. 다시 치세요." >&2
      continue
    fi
    answer=""
    code=0
    check_password || code=$?
    case "$code" in
      0) break ;;
      2) continue ;;
      *) exit 1 ;;
    esac
  done
  stty "$saved_tty"
  saved_tty=""
fi
echo "확인했습니다."

# ---------- 6. 화면 설치 ----------
step "6/8 화면 설치"
# 설치를 마쳐야 생기는 파일을 본다. 깔다가 끊긴 node_modules는 npm ci가 다시 깐다.
if [ -f frontend/node_modules/.package-lock.json ]; then
  echo "이미 설치되어 있습니다."
else
  npm --prefix frontend ci --no-audit --no-fund \
    || fail "화면을 설치하지 못했습니다. 인터넷 연결을 확인하고 다시 실행하세요."
fi

# ---------- 7. DB 표, 계정, 샘플 원본 ----------
step "7/8 DB 표, 계정, 샘플 원본"
(cd backend && "$PYTHON" -m alembic upgrade head) || fail "DB 표를 만들지 못했습니다."

# 첫 최고관리자가 먼저다. 시험 계정에도 최고관리자가 있어 차례가 바뀌면 첫 최고관리자가 만들어지지 않는다.
(
  cd backend \
    && SUPERADMIN_LOGIN_ID=demo_admin SUPERADMIN_PASSWORD="$demo_password" "$PYTHON" -m app.cli init-superadmin \
    && TEST_ACCOUNT_PASSWORD="$demo_password" "$PYTHON" -m app.cli create-test-accounts
) || fail "계정을 만들지 못했습니다."

if result=$(cd backend && "$PYTHON" -m app.cli load-raw "../$RAW_FOLDER" 2>&1); then
  printf '%s\n' "$result"
else
  case "$result" in
    ALREADY_IMPORTED:*) echo "샘플 원본은 이미 넣었습니다." ;;
    *) fail "샘플 원본을 넣지 못했습니다.
${result}" ;;
  esac
fi

# ---------- 8. 결과 Excel, 점검 요청, 대기 목록 ----------
step "8/8 결과 Excel, 점검 요청, 대기 목록"
(cd backend && DEMO_PASSWORD="$demo_password" "$PYTHON" ../scripts/demo_data.py fill) || exit 1
