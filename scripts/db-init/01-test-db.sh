#!/bin/bash
# MariaDB를 처음 켤 때 컨테이너 안에서 한 번 실행된다.
# 앱 DB와 앱 계정은 MariaDB 이미지가 먼저 만든다(앱 계정은 앱 DB 권한만 받음).
# 여기서는 시험 DB를 만들고, 같은 앱 계정에 시험 DB 권한을 더한다.
# 비밀번호는 환경 변수로만 받고 화면에 보이지 않는다.
# 괄호로 감싼 까닭: 이미지가 이 파일을 자기 셸에서 바로 읽어도 설정이 새지 않게 한다.
(
  set -u
  set +x

  stop() {
    echo "DB 준비를 멈췄습니다: $1" >&2
    echo "설정을 고친 뒤, 만들다 만 DB를 지우고 다시 켜세요: docker compose down -v" >&2
    exit 1
  }

  for name in "${MARIADB_DATABASE:-}" "${TEST_DB_NAME:-}" "${MARIADB_USER:-}"; do
    case "$name" in
      '' | *[!A-Za-z0-9_]*) stop "DB 이름과 계정 이름에는 영문, 숫자, 밑줄만 쓸 수 있습니다." ;;
    esac
  done
  if [ "$TEST_DB_NAME" = "$MARIADB_DATABASE" ]; then
    stop "TEST_DB_NAME은 DB_NAME과 달라야 합니다."
  fi

  # 권한에서 밑줄은 "아무 글자 하나"라는 뜻이라 앞에 \를 붙인다.
  grant_name=${TEST_DB_NAME//_/\\_}

  MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb --protocol=socket -uroot <<SQL
CREATE DATABASE \`$TEST_DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
GRANT ALL PRIVILEGES ON \`$grant_name\`.* TO '$MARIADB_USER'@'%';
SQL
) || exit 1
