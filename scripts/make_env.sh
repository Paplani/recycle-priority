#!/bin/bash
# .env를 만든다. 저장소 맨 위에서: bash scripts/make_env.sh
# DB 비밀번호 두 개는 무작위로 정하고, 나머지는 .env.example의 값을 쓴다.
# 비밀번호는 화면에 보이지 않고 다른 명령의 인자로도 넘기지 않는다.
set +x +a
set -eu
umask 077

fail() {
  echo "$1" >&2
  exit 1
}

cd "$(dirname "$0")/.." || fail "저장소 폴더로 갈 수 없습니다."

if [ -e .env ] || [ -L .env ]; then
  fail ".env가 이미 있습니다. 덮어쓰지 않고 끝냅니다."
fi
[ -r .env.example ] || fail ".env.example을 읽을 수 없어 .env를 만들지 못했습니다."

tmp=""
cleanup() {
  if [ -n "$tmp" ]; then rm -f "$tmp"; fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

new_password() {
  od -An -N24 -tx1 /dev/urandom | tr -d ' \n'
}

app_password=$(new_password)
root_password=$(new_password)
if [ "${#app_password}" -ne 48 ] || [ "${#root_password}" -ne 48 ] \
  || [ "$app_password" = "$root_password" ]; then
  fail "비밀번호를 정하지 못해 .env를 만들지 못했습니다. 다시 실행하세요."
fi

tmp=$(mktemp .env.tmp.XXXXXX) || fail "임시 파일을 만들 수 없어 .env를 만들지 못했습니다."
chmod 600 "$tmp"

# 먼저 임시 파일에 다 쓴다.
app_count=0
root_count=0
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    DB_PASSWORD=*)
      line="DB_PASSWORD=$app_password"
      app_count=$((app_count + 1))
      ;;
    DB_ROOT_PASSWORD=*)
      line="DB_ROOT_PASSWORD=$root_password"
      root_count=$((root_count + 1))
      ;;
  esac
  printf '%s\n' "$line" || fail ".env를 쓰지 못했습니다."
done < .env.example > "$tmp"

if [ "$app_count" -ne 1 ] || [ "$root_count" -ne 1 ]; then
  fail ".env.example에 비밀번호 줄이 하나씩 있어야 합니다. .env를 만들지 못했습니다."
fi

# 다 쓴 파일에 .env 이름을 붙인다. 그사이 .env가 생겼으면 ln이 실패하므로 덮어쓰지 않는다.
ln "$tmp" .env 2>/dev/null || fail ".env를 만들지 못했습니다. 이미 있는지 확인하세요."

echo ".env를 만들었습니다."
echo "다음 명령: docker compose up -d"
