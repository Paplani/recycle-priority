# 재활용 수거 우선순위 웹

<img src="docs/깃허브/로고.svg" width="56" alt="">

재활용 수거함 120개의 적재율 측정 자료를 빅데이터 솔루션 SYNCBOX로 전처리하고, 그 결과를 올려 **경보 기준을 넘은 수거함과 먼저 비울 순서**를 대시보드·목록·지난 자료 재생으로 보는 웹입니다. 사용자는 점검을 요청하고, 관리자는 요청을 처리하고 수거 작업을 대기 목록에 담습니다. 측정·수거 자료와 경보 기준은 교육용 가상 값입니다(장소 이름만 공개자료).

![사용자 대시보드](docs/깃허브/01_대시보드.png)

| 부분 | 기술 | 폴더 | 주소 |
|---|---|---|---|
| 화면 | React + Vite (TypeScript) | `frontend/` | http://localhost:5173 |
| 서버 | FastAPI (Python 3.12) | `backend/` | http://localhost:8000 (API 문서 http://localhost:8000/docs) |
| DB | MariaDB 11.8 (도커 컨테이너 `recycle-mariadb`) | `compose.yaml` | `127.0.0.1:${DB_PORT}` (기본 3306) |
| 전처리 | SYNCBOX (웹 밖) | `docs/syncbox/` | 결과 Excel을 화면에서 올림 |

## 할 수 있는 것

| 누가 | 메뉴 | 하는 일 |
|---|---|---|
| 모두 | 대시보드·기간 비교 | 현재 초과 수거함 수와 직전 기간과의 차이, 기간 내 초과 건수, 수거 권장 목록(CSV 받기), 구역별 초과 건수와 최근 3일 **반복 초과** 표시, 시간대별 평균 적재율. 두 기간을 골라 견주기 |
| 모두 | 지난 자료 재생 | 원본 측정을 시간 순서대로 다시 틀어 수거함 120개의 적재율이 바뀌는 모습을 봄(속도 4가지, 끌어서 옮기기) |
| 모두 | 목록·상세 | 조건으로 수거함을 찾고 구역·수거함 상세로 들어감. 조회 조건 저장 |
| 사용자 | 점검 요청·내 점검 요청 | 수거함 점검을 요청하고 처리 상태를 봄 |
| 관리자 | 회원 관리, 권한·메뉴 관리 | 회원 등록·수정, 역할마다 메뉴와 기능 켜기, 낮은 역할 회원 관리를 맡기기(위임) |
| 관리자 | 전처리 결과 관리 | SYNCBOX 결과 Excel 2개를 한 묶음으로 올려 검사 → 미리보기 → 반영 |
| 관리자 | 별도 데이터 관리 | DB에 넣은 원본(수거함·측정·수거)을 찾아봄 |
| 관리자 | 조치 요청 관리, 수거 작업 대기 목록 | 점검 요청을 검토·처리하고, 수거할 수거함을 담당자·예정일과 함께 담음(CSV 받기). 메뉴에 처리할 일의 수가 보임 |
| 모두 | 챗봇 | “지금 초과인 수거함” 같은 질문에 반영된 결과로 답함 |

## 빠르게 켜 보기 (데모 준비 스크립트)

준비물: Docker(`docker compose`), [uv](https://docs.astral.sh/uv/), Node.js 24와 npm. Python 3.12는 uv가 받아 옵니다.

저장소 맨 위에서 실행합니다.

```bash
bash scripts/demo_setup.sh
```

- 8단계를 차례로 합니다: 준비물 확인 → `.env` 만들기(없을 때만) → MariaDB 켜기 → 서버 설치 → 데모 계정 비밀번호 → 화면 설치 → DB 표·계정·샘플 원본 → 결과 Excel 4묶음(11/28 → 11/29 → 11/30 → 11/30 갱신)·점검 요청 3건·대기 목록 2건.
- 비밀번호(12~128자)는 물을 때 한 번 정하고, 다섯 계정이 함께 씁니다. 화면에 보이지 않고 기록에 남지 않습니다. 환경 변수 `DEMO_PASSWORD`로 줘도 됩니다.
- 중간에 멈췄으면 같은 명령을 다시 실행합니다. 이미 된 일은 건너뜁니다. 지우는 일은 하지 않습니다.
- 데모 계정이 아닌 회원이 이미 있는 DB면 자료가 섞이지 않게 아무것도 바꾸지 않고 멈춥니다.

끝나면 터미널 두 개에서 서버와 화면을 켜고 http://localhost:5173 을 엽니다.

```bash
(cd backend && .venv/bin/python -m uvicorn main:app --host localhost --port 8000)          # 터미널 1
npm --prefix frontend run dev -- --host localhost --port 5173 --strictPort                 # 터미널 2
```

| 아이디 | 역할 |
|---|---|
| `demo_admin` | 최고관리자 (첫 최고관리자) |
| `test_super` | 최고관리자 |
| `test_middle` | 중간관리자 |
| `test_general` | 일반 관리자 |
| `test_user` | 사용자 |

스크립트 없이 하나씩 설치하려면 아래 [직접 설치하기](#직접-설치하기)를 봅니다.

## 역할마다 보이는 화면

역할은 넷입니다. 최고관리자는 모든 관리자 메뉴를 쓰고, 중간·일반 관리자는 최고관리자가 “권한·메뉴 관리”에서 켜 준 메뉴만 씁니다. 처음에는 중간·일반 관리자의 관리자 메뉴가 모두 꺼져 있습니다.

| 최고관리자 (`test_super`) | 사용자 (`test_user`) |
|---|---|
| ![최고관리자: 관리자 메뉴 6개](docs/깃허브/02_역할_최고관리자.png) | ![사용자: 메뉴 4개](docs/깃허브/05_역할_사용자.png) |
| 관리자 메뉴 6개, “사용자 화면”으로 바꿀 수 있음 | 대시보드·기간 비교, 지난 자료 재생, 목록·상세, 점검 요청 |

| 중간관리자 (`test_middle`) | 일반 관리자 (`test_general`) |
|---|---|
| ![중간관리자: 조치 요청 관리를 켠 뒤](docs/깃허브/03_역할_중간관리자.png) | ![일반 관리자: 별도 데이터 관리를 켠 뒤](docs/깃허브/04_역할_일반관리자.png) |
| 최고관리자가 “조치 요청 관리”를 켠 뒤의 모습 | 최고관리자가 “별도 데이터 관리”를 켠 뒤의 모습 |

- 권한은 역할 단위로 켜고, 다음 요청부터 적용됩니다. 이미 열린 화면의 메뉴는 새로고침하면 바뀝니다.
- 처음 권한 전체 표는 [요구사항 정의서](docs/제출/요구사항_정의서.md) 5절에 있습니다.
- 서버도 요청마다 권한을 다시 봅니다. 메뉴에 없는 주소를 직접 열거나 API를 불러도 403 `FORBIDDEN`입니다.

## 지난 자료 재생

![지난 자료 재생](docs/깃허브/06_재생.gif)

원본 측정(2026-09-01 ~ 11-30, 50,000줄)을 시각 순서대로 다시 틉니다. 대시보드는 SYNCBOX 결과만 읽으므로, 재생은 원본을 읽기만 하고 결과에는 손대지 않습니다.

- **샘플 자료에 대해:** 이 측정 자료는 시각 순서와 상관없이 만들어진 가상 값이라, 재생해도 수거함이 차오르다 비는 모습이 잘 드러나지 않습니다. 같은 수거함의 이웃한 두 측정 중 오른 것이 20,877쌍, 내리거나 같은 것이 24,498쌍이고, 수거 직후 첫 측정의 평균이 52.6%입니다. 9월에는 수거 기록이 없고 9/25~10/1에는 측정이 비어 있습니다. 실제 센서 자료라면 차오르고 비는 모습이 보일 것입니다.

## 자료가 흐르는 길

```mermaid
flowchart LR
  csv["샘플 CSV<br>master · measurements · collections"]
  subgraph sb["SYNCBOX (웹 밖)"]
    lib["LIBRARY 등록"] --> prj["PROJECT<br>정제 · 조인 · 집계"] --> pin["출력 Pin 2개<br>bin_latest · bin_hourly"]
  end
  csv --> lib
  pin --> xlsx["CSV 내려받기 →<br>Numbers로 Excel"]
  xlsx --> up["관리자가 화면에서 올림<br>검사 → 미리보기 → 반영"]
  csv -- "서버 명령 load-raw" --> raw[("원본 표")]
  up --> res[("결과 표")]
  res --> dash["대시보드 · 목록 · 챗봇"]
  raw --> view["지난 자료 재생 · 별도 데이터"]
```

- 길이 둘입니다. **결과 길**은 SYNCBOX에서 계산한 결과를 파일로 옮겨 관리자가 올리고, 대시보드·목록·챗봇이 그 결과를 읽습니다. **원본 길**은 같은 CSV를 서버 명령으로 DB에 넣고, 재생과 별도 데이터 화면이 읽습니다.
- SYNCBOX와 웹은 네트워크로 이어지지 않습니다. 결과를 반영하려면 수거함 원본이 먼저 DB에 있어야 합니다.
- 브라우저·화면 서버·FastAPI·MariaDB의 연결은 [아키텍처 구성도](docs/제출/아키텍처_구성도.md)에 있습니다.

## SYNCBOX로 한 전처리

빅데이터 솔루션 SYNCBOX로 **데이터 수집, 빅데이터 전처리, 전처리 자동화, 분석과 시각화**를 차례로 해 보았습니다.

| 단계 | SYNCBOX에서 한 일 |
|---|---|
| 수집 | 원본 CSV 3개(수거함 120줄, 측정 50,000줄, 수거 5,000줄)와 갱신 CSV 2개를 LIBRARY에 등록. ID는 글자로 지정 |
| 전처리 | PROJECT에서 측정 중복을 빼고, 같은 수거함·같은 시각은 큰 값 하나만 남기고, 기준 목록(master)과 조인. 최신 상태는 마지막 수거 뒤의 최신 측정, 시간대 집계는 수거함 × 0~11시(측정이 없는 시간도 0건으로 넣음). 0~100 밖의 값, 읽을 수 없는 시각, 없는 수거함은 따로 빼고 이유를 남김 |
| 전처리 자동화 | 한 번 만든 전처리 흐름을 기간마다 PROJECT로 되풀이해 4개 기간(11/28 · 11/29 · 11/30 · 11/30 갱신)의 결과를 같은 단계로 만듦. 갱신 자료는 원본에 행 병합한 합본으로 다시 돌림 |
| 결과 | 출력 Pin 2개: `bin_latest`(수거함마다 초과·정상·미확인, 120줄)와 `bin_hourly`(1,440줄). CSV로 내려받아 Numbers로 Excel을 만들고 웹에 올림. 결과는 [`docs/syncbox/`](docs/syncbox/) |
| 분석·시각화 | REPORT로 대시보드를 만들어 웹과 같은 숫자인지 견줌(갱신 11/30 결과, 기간·구역 필터) |

| REPORT 대시보드 | REPORT 필터(기간 2026-11-30, 구역 PZ001) |
|---|---|
| ![SYNCBOX REPORT 대시보드](docs/깃허브/syncbox_5_report_대시보드.jpg) | ![SYNCBOX REPORT 필터](docs/깃허브/syncbox_6_report_필터.jpg) |

## 오류 처리

모든 오류는 `code`와 `message`를 주고, 고칠 곳이 있으면 `field`나 `row`도 줍니다. 서버 내부 오류의 내용은 화면에 보이지 않고 추적 ID만 보입니다. 숫자를 불러오지 못했을 때 0이나 빈 목록으로 보이지 않게 했습니다.

| 상황 | HTTP | 코드 | 화면 |
|---|---|---|---|
| 입력 오류 | 400 | `VALIDATION_ERROR` | 머무름, 틀린 칸마다 이유 |
| 로그인 실패 | 401 | `LOGIN_FAILED` | “아이디 또는 비밀번호가 맞지 않습니다”. 계정 상태는 알리지 않음 |
| 로그인 잠김 | 429 | `LOGIN_LOCKED` | 남은 시간을 알림 |
| 로그인 안 함·만료 | 401 | `UNAUTHENTICATED` | 로그인 화면으로 |
| 권한 없음 | 403 | `FORBIDDEN` | “권한이 없습니다” |
| 결과 파일 오류 | 400 | `FILE_TYPE`·`ROW_INVALID`·`PERIOD_MISMATCH` 등 | 파일·행·열과 이유, 반영 단추 끔, 직전 결과 그대로 |
| 남이 먼저 처리함 | 409 | `VERSION_CONFLICT` | “다른 사람이 먼저 바꿨습니다”와 지금 상태. 쓴 사유는 남김 |
| 더 새로운 결과가 반영됨 | 409 | `NEWER_RESULT` | 저장 안 함, 새 결과로 가는 단추 |
| 서버 오류 | 500 | `INTERNAL_ERROR` | “데이터를 불러오지 못했습니다 (추적 ID)”와 다시 시도 단추 |
| 저장됐는지 모름(응답이 끊김) | – | `RESULT_UNKNOWN` | 쓴 내용을 남기고 저절로 다시 보내지 않음. “지금 상태 확인” 단추 |

주요 줄은 [요구사항 정의서](docs/제출/요구사항_정의서.md) 6절, 오류 코드 전체는 [API 명세서](docs/제출/API_명세서.md)에 있습니다.

## 시험

| 무엇 | 명령 | 수 | 알아 둘 것 |
|---|---|---|---|
| 서버 | `cd backend && .venv/bin/python -m pytest -q` | 1,273개 | DB가 켜져 있어야 합니다. 시험용 DB(`TEST_DB_NAME`)만 비우고 다시 만들고, 이름이 `_test`로 끝나지 않거나 앱 DB와 같으면 멈춥니다. 작업 문서와 오류 문구를 대조하는 3개는 그 문서가 이 저장소에 없어 건너뜁니다 |
| 화면 | `cd frontend && node --test --test-concurrency=1 "tests/*.test.ts"` | 661개 | 헤드리스 Chrome을 쓰는 시험이 있습니다(macOS의 Google Chrome, 다른 곳이면 환경 변수 `CHROME`). 여러 파일을 함께 돌리면 Chrome 시험이 가끔 늦어 실패하므로 하나씩 돌립니다. `npm --prefix frontend test`는 함께 돌립니다 |
| 화면 빌드 | `npm --prefix frontend run build` | – | 형식 검사(`tsc --noEmit`)와 묶기(`vite build`) |

<a id="직접-설치하기"></a>

## 직접 설치하기

데모 준비 스크립트가 하는 일을 하나씩 합니다. 순서: `.env` 만들기 → DB 켜기 → 서버 설치·DB 표 → 첫 최고관리자 → 원본 CSV 넣기 → 서버 켜기 → 화면 켜기 → 결과 Excel 올리기.

### 1. 준비물

- Docker(`docker compose`를 쓸 수 있어야 함)
- [uv](https://docs.astral.sh/uv/)와 Python 3.12 (`uv venv --python 3.12`가 받아 옴)
- Node.js 24 (`frontend/package.json`의 `engines`: `>=24 <25`)와 npm

### 2. 처음 한 번: `.env` 만들기

저장소 맨 위에서 실행합니다.

```bash
bash scripts/make_env.sh
```

- `.env.example`을 바탕으로 저장소 맨 위에 `.env`를 만듭니다. DB 비밀번호 두 개(`DB_PASSWORD`, `DB_ROOT_PASSWORD`)는 무작위로 정하고 화면에 보이지 않습니다.
- `.env`가 이미 있으면 덮어쓰지 않고 끝납니다.
- `.env`가 없으면 `docker compose`가 필요한 값이 없다며 멈춥니다(`compose.yaml`의 `${...:?}`). 그때는 이 명령부터 실행합니다.
- **주의: DB를 한 번 켠 뒤에는 `.env`를 지우고 다시 만들지 않습니다.** DB(도커 볼륨 `recycle-mariadb-data`)에는 처음 정한 비밀번호가 남아 있어서, 새로 만든 `.env`의 비밀번호로는 서버가 DB에 로그인하지 못합니다. 처음부터 다시 하려면 `docker compose down -v`로 DB 볼륨까지 지운 뒤 만듭니다. 이때 DB 자료가 모두 지워지므로 먼저 백업합니다(9절).
- `.env`는 Git에 넣지 않습니다(`.gitignore`).

#### 설정 값

서버(`backend/app/core/config.py`)는 저장소 맨 위의 `.env`와 환경 변수를 읽습니다. 어느 폴더에서 서버를 켜도 같은 `.env`를 씁니다.

| 이름 | 뜻 | `.env.example`의 값 |
|---|---|---|
| `DB_HOST` | DB 주소 | `127.0.0.1` |
| `DB_PORT` | DB 포트. 도커가 이 포트로 엶 | `3306` |
| `DB_NAME` | 앱 DB 이름 | `recycle` |
| `DB_USER` | 앱이 DB에 로그인할 이름 | `recycle_app` |
| `DB_PASSWORD` | 앱 계정 비밀번호 | `make_env.sh`가 정함 |
| `DB_ROOT_PASSWORD` | DB root 비밀번호(앱은 쓰지 않음) | `make_env.sh`가 정함 |
| `TEST_DB_NAME` | 시험용 DB 이름. `_test`로 끝나고 `DB_NAME`과 달라야 함 | `recycle_test` |
| `FRONTEND_ORIGIN` | 화면 주소. CORS가 허용하는 출처이고, 가입·로그인 요청의 출처도 이것과 견줌(7절) | `http://localhost:5173` |
| `COOKIE_SECURE` | 로그인 쿠키를 https에서만 보낼지 | `false` |
| `RESULT_STORAGE_DIR` | (선택) 올린 결과 Excel을 두는 폴더 | 적지 않으면 `backend/storage/results` |

- 화면 쪽 `VITE_API_BASE`(선택): 적지 않으면 API 기본 주소는 `http://localhost:8000`입니다(`frontend/src/api/client.ts`).
- 서버 명령이 읽는 `SUPERADMIN_LOGIN_ID`, `SUPERADMIN_PASSWORD`, `TEST_ACCOUNT_PASSWORD`는 `.env`에 적어도 읽지 않습니다(4절).

### 3. 로컬 MariaDB 켜기

저장소 맨 위에서 실행합니다.

```bash
docker compose up -d
docker compose ps        # recycle-mariadb가 (healthy)가 될 때까지 기다림(처음에는 1분쯤)
```

- 이미지 `mariadb:11.8`, 컨테이너 `recycle-mariadb`, 자료는 도커 볼륨 `recycle-mariadb-data`에 남습니다.
- 글자 `utf8mb4`(비교 `utf8mb4_bin`), 시간대 `+09:00`.
- 포트는 이 컴퓨터(`127.0.0.1`)에서만 열립니다. root는 컨테이너 안에서만 로그인할 수 있습니다.
- 처음 켤 때 MariaDB 이미지가 앱 DB(`DB_NAME`)와 앱 계정(`DB_USER`)을 만들고, `scripts/db-init/01-test-db.sh`가 시험용 DB(`TEST_DB_NAME`)를 만들어 앱 계정에 권한을 줍니다.
- 3306을 이미 다른 MariaDB가 쓰고 있으면, 처음 켜기 전에 `.env`의 `DB_PORT`를 비어 있는 번호로 바꿉니다. 서버도 같은 값을 읽습니다.
- 끄기: `docker compose stop` (자료는 남음)

### 4. FastAPI 서버 설치와 첫 최고관리자 (터미널 1)

저장소 맨 위에서 시작합니다. 첫 줄에서 `backend/`로 들어가고, 아래 명령은 모두 `backend/`에서 실행됩니다.

```bash
cd backend
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt   # 처음 한 번
.venv/bin/python -m alembic upgrade head                              # DB 표 만들기
.venv/bin/python -m app.cli init-superadmin                           # 첫 최고관리자
.venv/bin/python -m app.cli create-test-accounts                      # (선택) 역할마다 시험 계정
```

#### 첫 최고관리자 (`init-superadmin`)

- 아이디와 비밀번호는 환경 변수 `SUPERADMIN_LOGIN_ID`, `SUPERADMIN_PASSWORD`를 먼저 보고, 없으면 터미널에서 묻습니다. 비밀번호는 화면에 보이지 않고 한 번 더 확인합니다. 터미널이 아니고 변수도 없으면 멈춥니다.
- 이 변수들은 `.env`에서 읽지 않습니다. 명령을 실행할 때 환경 변수로 주거나, 묻는 대로 입력합니다.
- 아이디는 4~20자 영문·숫자·밑줄(소문자로 저장), 비밀번호는 12~128자.
- 최고관리자가 이미 있으면 “최고관리자가 이미 있습니다. 아무것도 하지 않았습니다.”를 보이고 끝납니다.

#### 시험 계정 (`create-test-accounts`)

- `test_super`(최고관리자), `test_middle`(중간관리자), `test_general`(일반 관리자), `test_user`(사용자) 네 개를 만듭니다. 비밀번호는 `TEST_ACCOUNT_PASSWORD`(없으면 물음) 하나를 함께 씁니다. 이미 있으면 그대로 둡니다.
- **순서: `init-superadmin`을 먼저, `create-test-accounts`를 나중에 실행합니다.** `test_super`도 최고관리자라서 시험 계정을 먼저 만들면 `init-superadmin`이 아무것도 하지 않아 첫 최고관리자가 만들어지지 않습니다.
- 명령으로 만든 계정(첫 최고관리자, 시험 계정, `add-superadmin`)은 이메일이 없습니다. 회원 정보나 내 정보를 고칠 때는 이메일이 꼭 있어야 하므로, **고칠 때 이메일을 넣고 저장합니다.**
- 모든 역할은 오른쪽 위 이름(예: “시험 사용자 님 · 사용자”)을 누르면 “내 정보”가 열리고, 그 화면에서 “비밀번호 변경”으로 갑니다.

#### 그 밖의 서버 명령

모두 `backend/`에서 `.venv/bin/python -m app.cli <명령>`으로 실행합니다. `--help`로 설명을 볼 수 있습니다.

| 명령 | 하는 일 |
|---|---|
| `add-superadmin` | 최고관리자 계정을 새로 더함(`SUPERADMIN_LOGIN_ID`, `SUPERADMIN_PASSWORD` 또는 입력) |
| `disable-superadmin <아이디>` | 최고관리자를 끔. 마지막 한 명은 끌 수 없음 |
| `enable-superadmin <아이디>` | 꺼진 최고관리자를 다시 켬 |
| `demote-superadmin <아이디> <MIDDLE\|GENERAL\|USER>` | 최고관리자의 역할을 낮춤. 마지막 한 명은 낮출 수 없음 |
| `set-superadmin-password <아이디>` | 최고관리자의 비밀번호를 정하고 그 로그인을 모두 끝냄(`SUPERADMIN_PASSWORD` 또는 입력) |
| `load-raw <폴더>` | 원본 CSV 3개를 넣음(5절) |
| `reload-raw <폴더>` | 넣은 원본을 지우고 다시 넣음 |
| `cleanup` | 24시간 지난 결과 묶음과 못 지운 Excel을 지움(서버를 켤 때도 같은 정리를 한 번 함) |

### 5. 샘플 CSV(원본) 넣기

`backend/`에서 실행합니다.

```bash
.venv/bin/python -m app.cli load-raw "../data/재활용_수거_우선순위/샘플 CSV"
```

- 폴더의 `master.csv`(120줄), `measurements.csv`(50,000줄), `collections.csv`(5,000줄)를 넣고 파일마다 넣은 줄 수를 보입니다.
- 갱신 파일 두 개(`measurements_update.csv`, `collections_update.csv`)는 넣지 않습니다. SYNCBOX 전처리에서만 씁니다.
- **원본은 한 번만 넣고, 내용을 바꾼 원본은 넣지 않습니다.** 처음 넣은 것과 내용이 같으면 `ALREADY_IMPORTED`로 아무것도 하지 않습니다. 내용이 다르면 `load-raw`도 `reload-raw`와 같이 `IMPORT_CHANGED`로 멈추고 아무것도 바꾸지 않습니다. 같은 원본을 지우고 다시 넣으려면 `reload-raw <같은 폴더>`를 씁니다.
- 원본을 넣어야 결과 Excel을 올릴 수 있습니다. 원본이 없으면 올릴 때 `MASTER_EMPTY`(“원본을 먼저 넣어 주세요”)가 나옵니다.

#### 데이터 출처

- 실습 CSV는 교육 과정에서 배포받은 파일입니다(`data/재활용_수거_우선순위/샘플 CSV/`). 포털에서 내려받거나 API 키를 받지 않았습니다.
- 기준 목록(`master.csv` 120줄)은 파주시 공개 설치장소 15곳마다 교육용 논리 수거함 8개를 만든 것입니다. 장소 이름은 공개자료에서 왔고, 수거함은 교육용입니다.
- 측정(`measurements.csv` 50,000줄)·수거(`collections.csv` 5,000줄) 이력, 경보 기준, 수거함 개수는 교육용 가상 값입니다. 화면 위쪽에 “교육용 가상 데이터”라고 보입니다.

### 6. 서버와 화면 켜기

터미널 1 (`backend/`):

```bash
.venv/bin/python -m uvicorn main:app --host localhost --port 8000
```

- 진입 모듈은 `backend/main.py`의 `app`입니다. 서버 기록은 `backend/logs/app.log`에 남습니다.
- 서버 확인: http://localhost:8000/api/health

터미널 2 (저장소 맨 위):

```bash
npm --prefix frontend ci                                                   # 처음 한 번
npm --prefix frontend run dev -- --host localhost --port 5173 --strictPort
```

- 브라우저에서 http://localhost:5173 을 엽니다. `http://127.0.0.1:5173`은 쓰지 않습니다. macOS에서는 화면 서버가 `localhost`(IPv6 `::1`)에서만 열려 그 주소로는 화면이 열리지 않고, 다른 출처로 가입·로그인하면 서버가 403 `ORIGIN_NOT_ALLOWED`로 막습니다(7절).

### 7. 쿠키 로그인과 CORS

- 화면(5173)이 FastAPI(8000)를 직접 부릅니다. 모든 요청에 `credentials: 'include'`를 붙여 쿠키를 함께 보냅니다(`frontend/src/api/client.ts`).
- 로그인하면 서버가 쿠키 `session_token`을 줍니다: `HttpOnly`, `SameSite=Lax`, `Path=/api`, 8시간, `Secure`는 `COOKIE_SECURE`를 따릅니다(로컬은 http라서 `false`). (`backend/app/core/session_cookie.py`)
- CSRF: 화면이 `GET /api/auth/csrf`로 토큰을 받아 메모리에만 두고, 바꾸는 요청(POST·PUT·PATCH·DELETE)에 `X-CSRF-Token` 헤더로 보냅니다. 가입과 로그인은 CSRF 토큰 대신 출처(Origin)를 봅니다(아래).
- CORS(`backend/main.py`): `allow_origins=[FRONTEND_ORIGIN]`(기본 `http://localhost:5173`), 방법 `GET`·`POST`·`PUT`·`PATCH`·`DELETE`, 헤더 `Content-Type`·`X-CSRF-Token`, `allow_credentials=True`.
- 가입과 로그인 요청의 출처(Origin)가 `FRONTEND_ORIGIN`과 다르면 403 `ORIGIN_NOT_ALLOWED`. 화면 주소를 바꾸면 `.env`의 `FRONTEND_ORIGIN`도 바꾸고 서버를 다시 켭니다.

### 8. 결과 Excel 올리기

결과 Excel은 SYNCBOX 결과를 Numbers로 저장한 것이고, 기간마다 폴더 하나에 두 개씩 있습니다(같은 내용의 CSV도 함께 있음).

| 폴더 | 파일 |
|---|---|
| `docs/syncbox/2026-11-28/` | `bin_latest.xlsx`, `bin_hourly.xlsx` |
| `docs/syncbox/2026-11-29/` | `bin_latest.xlsx`, `bin_hourly.xlsx` |
| `docs/syncbox/2026-11-30/` | `bin_latest.xlsx`, `bin_hourly.xlsx` |
| `docs/syncbox/2026-11-30갱신/` | `bin_latest.xlsx`, `bin_hourly.xlsx` (11/30에 갱신 자료를 합친 결과) |

1. 최고관리자로 로그인하고 관리자 메뉴 “전처리 결과 관리”(http://localhost:5173/admin/results)를 엽니다.
2. “Excel 올리기”에서 **같은 폴더의 두 파일을 한 묶음으로** 고릅니다. 파일마다 “결과 종류”(최신 상태 `bin_latest` / 시간대 집계 `bin_hourly`), “출력 Pin”(`bin_latest` / `bin_hourly`), “Excel 파일”을 고릅니다.
3. “올리기” → “미리보기”에서 기간과 내용을 확인 → “반영”. 그만두려면 “취소”.

- 파일은 `.xlsx` 한 개에 10MB, 데이터 10,000줄까지. 검사에서 걸린 줄은 오류 CSV로 받을 수 있습니다.
- `2026-11-30`과 `2026-11-30갱신`은 같은 기간이라 나중에 올려 반영한 것이 앞의 것을 바꿉니다. 둘 다 올릴 때는 `2026-11-30`을 먼저, `2026-11-30갱신`을 나중에 올립니다.

### 9. 백업과 복구

저장소 맨 위에서 실행합니다. 비밀번호는 컨테이너 안의 환경 변수(`MARIADB_PASSWORD`)로 넘기므로 치거나 화면에 보이지 않습니다. 백업 파일은 저장소 밖(아래는 홈 폴더)에 둡니다.

백업 (서버를 켜 둔 채로 해도 됨):

```bash
(umask 077 && docker compose exec -T mariadb sh -c 'MYSQL_PWD="$MARIADB_PASSWORD" mariadb-dump --single-transaction --no-tablespaces -u"$MARIADB_USER" "$MARIADB_DATABASE"' > ~/recycle_backup_$(date +%Y%m%d_%H%M).sql)
```

- 백업에는 회원 비밀번호 해시와 로그인 세션이 들어 있습니다. 괄호 안의 `umask 077`이 백업 파일을 나만 읽을 수 있게(권한 600) 만듭니다. 이 명령 없이 만든 백업은 `chmod 600 <파일>`로 바꿉니다.

복구가 되는지 먼저 보려면 시험용 DB에 넣어 봅니다(시험용 DB는 pytest가 다시 비움):

```bash
docker compose exec -T mariadb sh -c 'MYSQL_PWD="$MARIADB_PASSWORD" mariadb -u"$MARIADB_USER" "$TEST_DB_NAME"' < ~/recycle_backup_YYYYMMDD_HHMM.sql
```

앱 DB 복구: 서버(uvicorn)를 끈 뒤, 위 명령의 `"$TEST_DB_NAME"`을 앱 DB `"$MARIADB_DATABASE"`로 바꿔 실행하고 서버를 다시 켭니다.

```bash
docker compose exec -T mariadb sh -c 'MYSQL_PWD="$MARIADB_PASSWORD" mariadb -u"$MARIADB_USER" "$MARIADB_DATABASE"' < ~/recycle_backup_YYYYMMDD_HHMM.sql
```

- 백업 파일에는 표 만들기와 자료가 모두 들어 있고, 복구하면 같은 이름의 표를 지우고 다시 만듭니다.
- 대시보드·목록의 숫자는 DB에 있어 이 백업으로 되살아납니다. 올린 Excel 파일 자체는 `backend/storage/results`(또는 `RESULT_STORAGE_DIR`)에 따로 있고 백업에 들어가지 않습니다.

## 그림 출처

| 그림 | 출처 | 파일 | 쓰는 곳 |
|---|---|---|---|
| 로고 “차오른 수거함” | 직접 그린 SVG(외부 그림 없음). 수거함 몸통에 초록으로 찬 높이, 주황 점선은 경보 기준 | `frontend/src/components/Brand.tsx`, README용 `docs/깃허브/로고.svg` | 로그인·가입 화면과 사용자·관리자 공통 위쪽 띠 왼쪽. 꾸밈이라 화면 읽기 프로그램에는 옆의 서비스 이름만 읽힘 |
| 수거함 유형 그림 2개(종이팩, 투명페트병) | 직접 그린 SVG(외부 그림 없음) | `frontend/src/components/BinType.tsx` | 수거함 목록 표와 수거함 상세. 옆에 유형 이름을 함께 씀 |
| README 캡처 | 데모 준비 스크립트로 채운 화면을 찍음. SYNCBOX 캡처는 자료 이름 칸을 가림 | `docs/깃허브/` | 이 파일 |

- 차트는 Recharts 라이브러리로 그립니다(그림 파일이 아님).

## 설계 문서

`docs/제출/`에 있습니다.

| 문서 | 파일 |
|---|---|
| 요구사항 정의서 | [`요구사항_정의서.md`](docs/제출/요구사항_정의서.md) |
| 테이블 정의서 | [`테이블_정의서.md`](docs/제출/테이블_정의서.md) |
| API 명세서 | [`API_명세서.md`](docs/제출/API_명세서.md) |
| 아키텍처 구성도 | [`아키텍처_구성도.md`](docs/제출/아키텍처_구성도.md) (그림 `아키텍처_구성도.png`, 원본 `아키텍처_구성도.html`) |

- 네 문서는 처음 만든 판(2026-12-07)이라, 그 뒤 더한 기능(지난 자료 재생, CSV 받기, 메뉴의 할 일 수, 직전 기간과의 차이, 반복 초과 표시)은 이 README와 코드에만 있습니다.
- SYNCBOX 결과 CSV: `docs/syncbox/2026-11-30갱신/bin_latest.csv`, `bin_hourly.csv` (다른 기간 폴더는 웹 시험용)
