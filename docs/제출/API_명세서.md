# API 명세서 · 재활용 수거함 수거 우선순위

| 항목 | 내용 |
|---|---|
| 문서 | API 명세서(제출물) |
| 날짜 | 2026-12-06 |
| 기준 커밋 | `7670f81` |
| 기준 문서 | `요구사항.md` 1.21(6절 오류), `설계.md` 1.20(4절 계약). 둘 다 (작업 문서, 이 저장소에는 없음) |
| 기준 | **실제 코드.** 주소·입력·응답·오류 코드는 FastAPI 앱 객체(`app.openapi()`, `app.routes`)와 `backend/app/core/error_codes.py`에서 뽑았다 |
| 주소 수 | 63개(서버 확인 1, 로그인과 내 정보 8, 대시보드·목록·상세 8, 점검 7, 회원과 권한 17, 전처리 결과와 원본 12, 추가 기능 10) |
| 다시 만들기 | 작업 저장소의 생성기(`tools/제출문서/`)로 만듦(이 저장소에는 없음) |

읽는 법: 1절은 모든 주소에 같은 규칙, 2절은 주소 목록, 3~9절은 주소마다 자세히, 부록 A는 입력·응답의 모양, 부록 B는 오류 코드, 부록 C는 서버 명령이다.

같은 폴더의 다른 제출 문서: [요구사항 정의서](요구사항_정의서.md)(구현 범위, 메뉴, 기능별 동작, 역할별 권한), [테이블 정의서](테이블_정의서.md)(표와 칸), [아키텍처 구성도](아키텍처_구성도.md)(연결과 데이터 흐름). 겹치는 내용은 그쪽을 본다.

## 1. 공통

### 1.1 주소와 형식

| 항목 | 내용 |
|---|---|
| 서버 주소 | `http://localhost:8000` (화면은 `http://localhost:5173`) |
| 주소 | 모두 `/api`로 시작한다. 끝에 `/`를 붙인 주소는 없는 주소다(404) |
| 본문 | JSON(UTF-8). 결과 Excel 올리기만 `multipart/form-data`, 오류 줄 받기만 `text/csv` |
| 시각 | 받을 때와 줄 때 모두 한국시간 `YYYY-MM-DD HH:mm:ss`(시간대 표시 없음). 날짜만 뜻하는 값(예정일)은 `00:00:00`을 붙인다. 모양이 다르거나 없는 날짜면 400 `INVALID_DATETIME`과 `field` |
| 기간 | 시작은 넣고 끝은 넣지 않는다(시작 ≤ 시각 < 끝). 기간은 `period_start`로 고른다 |
| 소수 | 글자로 준다(예: `"51.815"`). 서버는 반올림하지 않는다 |
| 설명서 | `GET /docs`(Swagger 화면)와 `GET /openapi.json`. 로그인 없이 열린다. 아래 목록에는 넣지 않았다 |

### 1.2 로그인(세션 쿠키)

| 항목 | 내용 |
|---|---|
| 쿠키 이름 | `session_token` |
| 쿠키 속성 | `Path=/api`, `HttpOnly`, `SameSite=Lax`, `Max-Age=28800`(8시간). `Secure`는 설정 `COOKIE_SECURE`를 따른다(이 컴퓨터는 http라서 false) |
| 받는 때 | `POST /api/auth/login` 성공 |
| 늘리는 때 | 로그인한 요청마다 끝나는 때를 8시간 뒤로 다시 쓰고 쿠키를 다시 준다. 단, 주소에 `auto=1`을 붙인 요청(저절로 하는 새로고침)은 늘리지 않는다 |
| 끝나는 때 | 마지막으로 사람이 한 요청 + 8시간, 로그아웃, 비밀번호 바꾸기(다른 기기), 관리자의 새 비밀번호·끄기·삭제 |
| 저장 | 토큰은 SHA-256 해시만 DB(`sessions`)에 둔다 |
| 없거나 끝난 쿠키 | 401 `UNAUTHENTICATED` |

### 1.3 CSRF와 출처 검사

- 로그인한 뒤의 `POST`·`PUT`·`PATCH`·`DELETE`는 헤더 `X-CSRF-Token`가 있어야 한다. 값은 `GET /api/auth/csrf`로 받는다. 없거나 다르면 403 `CSRF_INVALID`.
- 가입과 로그인은 로그인 전이라 CSRF 대신 `Origin` 헤더를 본다. `Origin`이 있고 화면 주소(설정 `FRONTEND_ORIGIN`)와 다르면 403 `ORIGIN_NOT_ALLOWED`. `Origin`이 없는 요청(시험 도구)은 받는다(Q-98).
- CORS: 허용 출처는 `FRONTEND_ORIGIN` 하나, 허용 메서드 `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, 허용 헤더 `Content-Type`, `X-CSRF-Token`, 쿠키 허용. 500 응답에도 CORS 헤더가 붙는다.

### 1.4 권한

- 역할은 넷이다: `SUPER`(최고관리자), `MIDDLE`(중간관리자), `GENERAL`(일반 관리자), `USER`(사용자).
- 아래 “로그인·권한”의 `메뉴.기능`은 역할 권한 표(`role_permissions`)의 칸이다. 서버는 **메뉴가 켜져 있고, 그 역할에 메뉴 접근(`ACCESS`)과 그 기능이 모두 켜져 있을 때만** 통과시킨다. 아니면 403 `FORBIDDEN`.
- 메뉴 코드: `DASHBOARD`, `BINS`, `INSPECTIONS`, `CHATBOT`, `PRESETS`, `MEMBERS`, `PERMISSIONS`, `RESULTS`, `RAW`, `ACTIONS`, `QUEUE`. 기능: `ACCESS`, `READ`, `CREATE`, `UPDATE`, `DOWNLOAD`, `APPLY`, `STATUS`. 처음 값은 [테이블 정의서](테이블_정의서.md)의 `menus`·`role_permissions`.
- “최고관리자(`SUPER`)”라고 적은 주소는 역할이 `SUPER`이고 그 메뉴가 켜져 있으며 접근·조회가 켜져 있어야 한다.
- 내 정보(`/api/me`)는 메뉴 표에 없고 로그인만 있으면 된다.
- 권한을 거두면 열린 화면이 새로고침 전까지 옛 메뉴를 보여도 서버가 403을 준다.

### 1.5 요청을 보는 순서

추적 ID 붙이기 → 로그인 확인(401) → CSRF 확인(403, 바꾸는 요청만) → 메뉴와 기능 확인(403) → 입력 확인(400) → 업무 규칙(404·409 등) → 저장.
그래서 깨진 JSON이나 틀린 파일도 로그인과 권한을 먼저 본 뒤에 400이 된다.

### 1.6 오류 응답

모든 오류는 같은 모양이다([ErrorResponse](#errorresponse)). 해당하지 않는 칸은 응답에 없다.

```json
{"code": "VALIDATION_ERROR", "message": "입력한 값을 확인해 주세요", "field": "email"}
```

| 칸 | 언제 있나 |
|---|---|
| `code`, `message` | 늘. `message`는 사용자에게 그대로 보일 문구. 입력한 값은 문구에 넣지 않는다 |
| `field` | 고칠 칸이 있을 때 |
| `row` | 파일의 고칠 줄이 있을 때 |
| `trace_id` | 500일 때만. 서버 기록(`backend/logs/app.log`)에서 이 값으로 찾는다 |
| `errors`, `error_count` | 틀린 입력 칸이 둘 이상이면 `errors: [{field, message}]`에 모두 넣고 `field`·`message`에는 첫 칸을 둔다(Q-112). 파일 줄 오류는 `errors: [{row, field, message}]`(앞 200개)와 `error_count` |
| `file_id` | 결과 파일의 줄 오류. 오류 줄 CSV를 받을 때 쓴다 |
| `current` | 409에서 지금 상태를 함께 줄 때(점검 요청, 대기) |
| `retry_after_seconds` | 429 `LOGIN_LOCKED` |

- FastAPI의 422는 쓰지 않고 400 `VALIDATION_ERROR`로 바꾼다. 정하지 않은 칸을 본문에 보내면 400이다(Q-114). 주소의 `?` 뒤의 모르는 값은 무시한다(Q-119).
- 없는 주소와 메서드가 틀린 요청(405)은 모두 404 `NOT_FOUND`로 준다(Q-111).
- 500 `INTERNAL_ERROR`의 문구는 조회(`GET`·`HEAD`)면 “데이터를 불러오지 못했습니다”, 저장이면 “저장하지 못했습니다. 잠시 후 다시 시도하세요”. 로그인·로그아웃은 따로 정한 문구(Q-116).
- 모든 오류 코드와 문구는 [부록 B](#부록-b-오류-코드).

### 1.7 목록(쪽 나누기)

- 조회 조건 `page`(1부터). 한 쪽은 20줄. `page`가 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`.
- 응답: `{items, total, page, size}`([쪽 목록](#쪽-목록)).

### 1.8 결과를 읽는 주소

- 대시보드·목록·상세는 `period_start`(기간 시작)를 받는다. 그 기간의 결과가 없으면 200 `{"result_state": "NO_RESULT"}`([NoResultOut](#noresultout)).
- 있으면 `result_state: "OK"`, `period`(`start`, `end`), `uploaded_at`을 함께 준다.

### 1.9 시간대

- 서버의 지금 시각은 한국시간(`Asia/Seoul`)이고 초 단위다. DB의 `DATETIME`도 한국시간이다. 응답의 시각에는 시간대 표시가 없다.
## 2. 주소 목록

| 번호 | 메서드 | 주소 | 하는 일 | 로그인·권한 |
|---|---|---|---|---|
| 3.1 | `GET` | `/api/health` | 서버와 DB가 살아 있는지 확인 | 로그인 없음 |
| 4.1 | `POST` | `/api/auth/signup` | 회원 가입(사용자 역할로 만듦) | 로그인 없음. `Origin` 검사 |
| 4.2 | `POST` | `/api/auth/login` | 로그인. 세션 쿠키를 준다 | 로그인 없음. `Origin` 검사 |
| 4.3 | `GET` | `/api/auth/me` | 로그인 상태와 쓸 수 있는 메뉴 | 로그인 |
| 4.4 | `GET` | `/api/auth/csrf` | CSRF 토큰 받기 | 로그인 |
| 4.5 | `POST` | `/api/auth/logout` | 로그아웃 | 로그인 |
| 4.6 | `GET` | `/api/me` | 내 정보 보기 | 로그인 |
| 4.7 | `PATCH` | `/api/me` | 내 정보 고치기 | 로그인 |
| 4.8 | `PUT` | `/api/me/password` | 내 비밀번호 바꾸기 | 로그인 |
| 5.1 | `GET` | `/api/periods` | 반영된 기간 목록 | 로그인 + `DASHBOARD.READ` 또는 `BINS.READ` |
| 5.2 | `GET` | `/api/dashboard` | 대시보드 숫자(KPI, 상태별 수, 구역별 초과, 수거 권장 5개) | 로그인 + `DASHBOARD.READ` |
| 5.3 | `GET` | `/api/dashboard/trend` | 수거함 하나의 시간대별 추이(12개) | 로그인 + `DASHBOARD.READ` |
| 5.4 | `GET` | `/api/dashboard/compare` | 두 기간의 초과 건수 비교 | 로그인 + `DASHBOARD.READ` |
| 5.5 | `GET` | `/api/zones` | 그 기간의 구역 목록 | 로그인 + `DASHBOARD.READ` 또는 `BINS.READ` |
| 5.6 | `GET` | `/api/zones/{zone_id}` | 구역 상세(초과 건수·비율과 그 구역의 수거함) | 로그인 + `BINS.READ` |
| 5.7 | `GET` | `/api/bins` | 수거함 목록(찾기, 거르기, 정렬, 쪽 나누기) | 로그인 + `BINS.READ` |
| 5.8 | `GET` | `/api/bins/{bin_id}` | 수거함 상세(목록의 한 줄 + 시간대 12개 + 내 요청) | 로그인 + `BINS.READ` |
| 6.1 | `POST` | `/api/inspections` | 점검 요청 내기(사용자) | 로그인 + `INSPECTIONS.CREATE` |
| 6.2 | `GET` | `/api/inspections` | 내 점검 요청 목록 | 로그인 + `INSPECTIONS.READ` |
| 6.3 | `GET` | `/api/inspections/{request_id}` | 내 점검 요청 하나 | 로그인 + `INSPECTIONS.READ` |
| 6.4 | `POST` | `/api/inspections/{request_id}/cancel` | 내 점검 요청 취소 | 로그인 + `INSPECTIONS.CREATE` |
| 6.5 | `GET` | `/api/admin/inspections` | 조치 요청 목록(관리자) | 로그인 + `ACTIONS.READ` |
| 6.6 | `GET` | `/api/admin/inspections/{request_id}` | 조치 요청 하나(관리자) | 로그인 + `ACTIONS.READ` |
| 6.7 | `PATCH` | `/api/admin/inspections/{request_id}` | 조치 요청 처리(상태 바꾸기) | 로그인 + `ACTIONS.UPDATE` |
| 7.1 | `GET` | `/api/admin/members` | 회원 목록 | 로그인 + `MEMBERS.READ` |
| 7.2 | `GET` | `/api/admin/members/{member_id}` | 회원 하나 | 로그인 + `MEMBERS.READ` |
| 7.3 | `GET` | `/api/admin/members/{member_id}/logs` | 회원의 작업 기록 | 로그인 + `MEMBERS.READ` |
| 7.4 | `POST` | `/api/admin/members` | 회원 새로 등록(관리자) | 로그인 + `MEMBERS.CREATE` |
| 7.5 | `PATCH` | `/api/admin/members/{member_id}` | 회원 정보 고치기 | 로그인 + `MEMBERS.UPDATE` |
| 7.6 | `POST` | `/api/admin/members/{member_id}/password` | 회원에게 새 비밀번호 주기 | 로그인 + `MEMBERS.UPDATE` |
| 7.7 | `POST` | `/api/admin/members/{member_id}/status` | 회원 켜기·끄기 | 로그인 + `MEMBERS.STATUS` |
| 7.8 | `DELETE` | `/api/admin/members/{member_id}` | 회원 삭제 | 로그인 + `MEMBERS.STATUS` |
| 7.9 | `PUT` | `/api/admin/members/{member_id}/role` | 회원 역할 바꾸기(최고관리자만) | 로그인 + 최고관리자(`SUPER`) + `MEMBERS.READ` |
| 7.10 | `GET` | `/api/admin/permissions` | 역할 × 메뉴 × 기능 권한 표 | 로그인 + `PERMISSIONS.READ` |
| 7.11 | `PUT` | `/api/admin/permissions` | 역할 권한 켜고 끄기 | 로그인 + `PERMISSIONS.UPDATE` |
| 7.12 | `GET` | `/api/admin/menus` | 메뉴 목록 | 로그인 + `PERMISSIONS.READ` |
| 7.13 | `PUT` | `/api/admin/menus` | 메뉴 이름·순서·켜고 끄기(최고관리자만) | 로그인 + 최고관리자(`SUPER`) + `PERMISSIONS.READ` |
| 7.14 | `GET` | `/api/admin/delegations` | 위임 목록 | 로그인 + `PERMISSIONS.READ` |
| 7.15 | `POST` | `/api/admin/delegations` | 위임하기 | 로그인 + `PERMISSIONS.UPDATE` |
| 7.16 | `DELETE` | `/api/admin/delegations/{delegation_id}` | 위임 거두기 | 로그인 + `PERMISSIONS.UPDATE` |
| 7.17 | `GET` | `/api/admin/permission-logs` | 권한·위임·메뉴·역할 변경 기록 | 로그인 + `PERMISSIONS.READ` |
| 8.1 | `POST` | `/api/admin/results/bundles` | 결과 올리기 묶음 만들기 | 로그인 + `RESULTS.CREATE` |
| 8.2 | `POST` | `/api/admin/results/bundles/{bundle_id}/files` | 결과 Excel 하나 올리고 검사 | 로그인 + `RESULTS.CREATE` |
| 8.3 | `GET` | `/api/admin/results/bundles/{bundle_id}` | 묶음 상태와 올린 파일 | 로그인 + `RESULTS.READ` |
| 8.4 | `DELETE` | `/api/admin/results/bundles/{bundle_id}` | 묶음 취소(나가기) | 로그인 + `RESULTS.CREATE` |
| 8.5 | `POST` | `/api/admin/results/bundles/{bundle_id}/apply` | 두 파일을 반영 | 로그인 + `RESULTS.APPLY` |
| 8.6 | `GET` | `/api/admin/results/current` | 기간마다 지금 쓰는 결과 파일 | 로그인 + `RESULTS.READ` |
| 8.7 | `GET` | `/api/admin/results/rows/latest` | 반영된 최신 상태 줄(`bin_latest_rows`) | 로그인 + `RESULTS.READ` |
| 8.8 | `GET` | `/api/admin/results/rows/hourly` | 반영된 시간대 집계 줄(`bin_hourly_rows`) | 로그인 + `RESULTS.READ` |
| 8.9 | `GET` | `/api/admin/results/files/{file_id}/errors.csv` | 오류 줄 CSV 내려받기 | 로그인 + `RESULTS.DOWNLOAD` |
| 8.10 | `GET` | `/api/admin/raw/bins` | 원본 `master.csv` 보기 | 로그인 + `RAW.READ` |
| 8.11 | `GET` | `/api/admin/raw/measurements` | 원본 `measurements.csv` 보기 | 로그인 + `RAW.READ` |
| 8.12 | `GET` | `/api/admin/raw/collections` | 원본 `collections.csv` 보기 | 로그인 + `RAW.READ` |
| 9.1 | `GET` | `/api/presets` | 내 조회 조건 목록 | 로그인 + `PRESETS.READ` |
| 9.2 | `POST` | `/api/presets` | 조회 조건 저장 | 로그인 + `PRESETS.CREATE` |
| 9.3 | `DELETE` | `/api/presets/{preset_id}` | 조회 조건 지우기 | 로그인 + `PRESETS.CREATE` |
| 9.4 | `GET` | `/api/chatbot/questions` | 챗봇 질문 목록 | 로그인 + `CHATBOT.READ` |
| 9.5 | `POST` | `/api/chatbot/ask` | 챗봇에 묻기 | 로그인 + `CHATBOT.READ` |
| 9.6 | `GET` | `/api/admin/queue` | 수거 작업 대기 목록 | 로그인 + `QUEUE.READ` |
| 9.7 | `POST` | `/api/admin/queue` | 대기 목록에 담기 | 로그인 + `QUEUE.CREATE` |
| 9.8 | `PATCH` | `/api/admin/queue/{item_id}` | 담당자와 예정일 고치기 | 로그인 + `QUEUE.UPDATE` |
| 9.9 | `POST` | `/api/admin/queue/{item_id}/done` | 완료로 바꾸기 | 로그인 + `QUEUE.UPDATE` |
| 9.10 | `DELETE` | `/api/admin/queue/{item_id}` | 대기 목록에서 빼기 | 로그인 + `QUEUE.UPDATE` |

## 3. 서버 확인

설계.md 4.1절.

### 3.1 GET `/api/health`

서버와 DB가 살아 있는지 확인.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 없음 |
| CSRF | 필요 없음 |
| 성공 | `200` [HealthResponse](#healthresponse) |
| 주요 오류 | 500 `INTERNAL_ERROR` |

입력 없음.

- DB에 `SELECT 1`이 되면 200 `{"status": "ok"}`. DB에 연결하지 못하면 500 `INTERNAL_ERROR`.
- 접속 정보나 버전은 주지 않는다.

## 4. 로그인과 내 정보

설계.md 4.2절.

### 4.1 POST `/api/auth/signup`

회원 가입(사용자 역할로 만듦).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 없음. `Origin` 검사 |
| CSRF | 필요 없음 |
| 성공 | `201` [SignupOut](#signupout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 403 `ORIGIN_NOT_ALLOWED` · 409 `DUPLICATE_LOGIN_ID`·`DUPLICATE_EMAIL` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 본문(JSON) | `login_id` | 글자(4~20자) | 예 | 아이디(소문자) |
| 본문(JSON) | `display_name` | 글자(1~50자) | 예 | 이름 |
| 본문(JSON) | `email` | 글자(이메일, 254자까지) | 예 | 이메일(소문자로 저장) |
| 본문(JSON) | `phone` | 글자 | 아니오 | 전화번호(숫자만. 빈 값이면 없음) |
| 본문(JSON) | `password` | 글자(비밀번호, 12~128자) | 예 | 비밀번호 |
| 본문(JSON) | `password_confirm` | 글자(비밀번호) | 예 | 비밀번호 확인(같아야 함) |

- `login_id`는 영문·숫자·밑줄 4~20자, 소문자로 바꿔 저장한다. `email`도 소문자로 저장한다.
- `phone`은 빈칸·`-`를 뺀 숫자 10~11자. 비우면 저장하지 않는다.
- `password_confirm`이 `password`와 다르면 400 `VALIDATION_ERROR`(`field: password_confirm`).
- 가입만 하고 로그인하지 않는다(쿠키를 주지 않음).

### 4.2 POST `/api/auth/login`

로그인. 세션 쿠키를 준다.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 없음. `Origin` 검사 |
| CSRF | 필요 없음 |
| 성공 | `200` [MeOut](#meout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `LOGIN_FAILED` · 403 `ORIGIN_NOT_ALLOWED` · 429 `LOGIN_LOCKED` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 본문(JSON) | `login_id` | 글자 | 예 | 아이디(소문자) |
| 본문(JSON) | `password` | 글자(비밀번호) | 예 | 비밀번호 |

- 성공하면 `session_token` 쿠키를 주고 `GET /api/auth/me`와 같은 모양을 준다.
- 빈 아이디·비밀번호는 400이고 틀린 횟수에 세지 않는다(Q-125).
- 같은 아이디로 5번 틀리면 10분 동안 잠긴다. 5번째로 틀린 응답부터 429 `LOGIN_LOCKED`와 `retry_after_seconds`. 잠긴 동안은 비밀번호를 확인하지 않는다.
- 없는 아이디·꺼진 계정·틀린 비밀번호는 모두 401 `LOGIN_FAILED`(구분하지 않음).

### 4.3 GET `/api/auth/me`

로그인 상태와 쓸 수 있는 메뉴.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 |
| CSRF | 필요 없음 |
| 성공 | `200` [MeOut](#meout) |
| 주요 오류 | 401 `UNAUTHENTICATED` · 500 `INTERNAL_ERROR` |

입력 없음.

- `menus`에는 메뉴가 켜져 있고 접근(`ACCESS`)과 조회(`READ`)가 모두 켜진 메뉴만 넣는다(Q-118).
- `first_path`(로그인 뒤 처음 열 화면): 관리자는 켜진 관리자 메뉴 중 첫째 → 대시보드 → 주소가 있는 첫 메뉴. 사용자는 관리자 메뉴를 건너뛰고 대시보드부터. 하나도 없으면 `null`.

### 4.4 GET `/api/auth/csrf`

CSRF 토큰 받기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 |
| CSRF | 필요 없음 |
| 성공 | `200` [CsrfOut](#csrfout) |
| 주요 오류 | 401 `UNAUTHENTICATED` · 500 `INTERNAL_ERROR` |

입력 없음.

- 응답 헤더 `Cache-Control: no-store`. 받은 값을 바꾸는 요청의 `X-CSRF-Token` 헤더에 넣는다.

### 4.5 POST `/api/auth/logout`

로그아웃.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 이 로그인을 끝내고 쿠키를 지운다.

### 4.6 GET `/api/me`

내 정보 보기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 |
| CSRF | 필요 없음 |
| 성공 | `200` [ProfileOut](#profileout) |
| 주요 오류 | 401 `UNAUTHENTICATED` · 500 `INTERNAL_ERROR` |

입력 없음.

### 4.7 PATCH `/api/me`

내 정보 고치기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [ProfileOut](#profileout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID` · 409 `DUPLICATE_EMAIL` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `display_name` | 글자(1~50자) | 예 | 이름 |
| 본문(JSON) | `email` | 글자(이메일, 254자까지) | 예 | 이메일(소문자로 저장) |
| 본문(JSON) | `phone` | 글자 | 예(빈 값 가능) | 전화번호(숫자만. 빈 값이면 없음) |

- `display_name`, `email`, `phone` 세 칸을 모두 보낸다. `phone`이 빈 값이면 지운다.
- `login_id`나 `role` 같은 다른 칸을 보내면 무시하지 않고 400.

### 4.8 PUT `/api/me/password`

내 비밀번호 바꾸기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR`·`CURRENT_PASSWORD_MISMATCH` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `current_password` | 글자(비밀번호) | 예 | 지금 비밀번호 |
| 본문(JSON) | `new_password` | 글자(비밀번호, 12~128자) | 예 | 새 비밀번호 |
| 본문(JSON) | `new_password_confirm` | 글자(비밀번호) | 예 | 새 비밀번호 확인(같아야 함) |

- 이 로그인을 뺀 다른 기기의 로그인을 모두 끝낸다.

## 5. 대시보드, 목록, 상세

설계.md 4.3절.

### 5.1 GET `/api/periods`

반영된 기간 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `DASHBOARD.READ` 또는 `BINS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [PeriodItem](#perioditem) 목록 |
| 주요 오류 | 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

입력 없음.

- 최근 기간부터 준다. 결과가 없으면 빈 목록.

### 5.2 GET `/api/dashboard`

대시보드 숫자(KPI, 상태별 수, 구역별 초과, 수거 권장 5개).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `DASHBOARD.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [DashboardOut](#dashboardout) 또는 [NoResultOut](#noresultout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `period_start` | 시각 글자 | 예 | 기간 시작(`YYYY-MM-DD HH:mm:ss`, `GET /api/periods`의 `start`) |
| 조회 조건 | `zone_id` | 글자 | 아니오 | 구역 ID(없으면 전체) |
| 조회 조건 | `auto` | 글자 | 아니오 | `1`이면 로그인 시간을 늘리지 않음(저절로 하는 새로고침) |

- 그 기간의 결과가 없으면 200 `{"result_state": "NO_RESULT"}`.
- `zone_id`를 주면 `kpi`, `measurement_count`, `over_rate`, `states`, `zones`, `recommended`, `bins`가 모두 그 구역만이다. 수거 순서(`rank`)는 전체에서 정한 뒤 거른다.
- 없는 구역은 400 `INVALID_FILTER`(`field: zone_id`).

### 5.3 GET `/api/dashboard/trend`

수거함 하나의 시간대별 추이(12개).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `DASHBOARD.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [TrendOut](#trendout) 또는 [NoResultOut](#noresultout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `period_start` | 시각 글자 | 예 | 기간 시작(`YYYY-MM-DD HH:mm:ss`, `GET /api/periods`의 `start`) |
| 조회 조건 | `bin_id` | 글자 | 예 | 수거함 ID |
| 조회 조건 | `auto` | 글자 | 아니오 | `1`이면 로그인 시간을 늘리지 않음(저절로 하는 새로고침) |

- `points`는 기간의 12개 시간대. 관측이 0건인 시간대의 `avg_fill_pct`는 `null`.

### 5.4 GET `/api/dashboard/compare`

두 기간의 초과 건수 비교.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `DASHBOARD.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [CompareOut](#compareout) 또는 [NoResultOut](#noresultout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_FILTER`·`SAME_PERIOD` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `period_start` | 시각 글자 | 예 | 기간 시작(`YYYY-MM-DD HH:mm:ss`, `GET /api/periods`의 `start`) |
| 조회 조건 | `compare_start` | 시각 글자 | 예 | 비교할 기간 시작 |
| 조회 조건 | `zone_id` | 글자 | 아니오 | 구역 ID(없으면 전체) |

- `diff.over_count` = 고른 기간(`period_start`) − 비교 기간(`compare_start`). `zone_id`가 없으면 전체 구역.
- 같은 기간이면 결과를 보기 전에 400 `SAME_PERIOD`(`field: compare_start`).
- `has_data`는 그 기간 시간대 결과에 고른 구역 줄이 있는지(전체 구역이면 true). false면 세 값은 `null`이고 기간과 올린 시각은 그대로 줌(Q-152·Q-185·Q-186). 화면은 “고른 기간 데이터 없음”·“비교 기간 데이터 없음”.
- `compare`는 비교 기간에 반영된 결과가 없을 때만 `null`. `diff`는 두 쪽이 모두 있고 둘 다 `has_data`일 때만 주고 아니면 `null`.

### 5.5 GET `/api/zones`

그 기간의 구역 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `DASHBOARD.READ` 또는 `BINS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [ZonesOut](#zonesout) 또는 [NoResultOut](#noresultout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `period_start` | 시각 글자 | 예 | 기간 시작(`YYYY-MM-DD HH:mm:ss`, `GET /api/periods`의 `start`) |

### 5.6 GET `/api/zones/{zone_id}`

구역 상세(초과 건수·비율과 그 구역의 수거함).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `BINS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [ZoneDetailOut](#zonedetailout) 또는 [NoResultOut](#noresultout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `zone_id` | 글자 | 예 | 구역 ID. `all`이면 전체 구역 |
| 조회 조건 | `period_start` | 시각 글자 | 예 | 기간 시작(`YYYY-MM-DD HH:mm:ss`, `GET /api/periods`의 `start`) |

- 없는 구역은 404.

### 5.7 GET `/api/bins`

수거함 목록(찾기, 거르기, 정렬, 쪽 나누기).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `BINS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [BinPageOut](#binpageout) 또는 [NoResultOut](#noresultout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `period_start` | 시각 글자 | 예 | 기간 시작(`YYYY-MM-DD HH:mm:ss`, `GET /api/periods`의 `start`) |
| 조회 조건 | `q` | 글자 | 아니오 | 찾는 글(수거함 ID·이름의 일부, 대소문자 구분 없음, Q-153) |
| 조회 조건 | `zone_id` | 글자 | 아니오 | 구역 ID(없으면 전체) |
| 조회 조건 | `bin_type` | 글자 | 아니오 | 수거함 유형 |
| 조회 조건 | `state` | 글자: `OVER`·`NORMAL`·`UNKNOWN` | 아니오 | 상태 |
| 조회 조건 | `sort` | 글자: `priority`·`bin_id`·`bin_name`·`zone`·`fill_pct`·`over_by`·`measured_at`·`last_collected_at` | 아니오 | 정렬 기준 |
| 조회 조건 | `order` | 글자: `asc`·`desc` | 아니오 | 정렬 방향 |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- `state=OVER`가 수거 권장 목록, `state=UNKNOWN`이 미확인 목록이다.
- `sort` 처음 값은 `priority`(수거 순서), `order` 처음 값은 `asc`. 빈 값은 늘 맨 뒤.
- 없는 구역·유형·상태·정렬은 400 `INVALID_FILTER`와 `field`.
- `queued`는 대기 목록(`QUEUE.READ`)을 볼 수 있는 사람에게만 참·거짓을 주고, 그 밖에는 `null`.

### 5.8 GET `/api/bins/{bin_id}`

수거함 상세(목록의 한 줄 + 시간대 12개 + 내 요청).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `BINS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [BinDetailOut](#bindetailout) 또는 [NoResultOut](#noresultout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `bin_id` | 글자 | 예 | 수거함 ID |
| 조회 조건 | `period_start` | 시각 글자 | 예 | 기간 시작(`YYYY-MM-DD HH:mm:ss`, `GET /api/periods`의 `start`) |

- `my_request`는 그 수거함에 낸 자기 요청 중 가장 나중 것. 없으면 `null`.
- `is_latest_period`가 참일 때만 점검 요청을 낼 수 있다. 없는 수거함은 404.

## 6. 점검 요청과 조치 요청

설계.md 4.4절.

### 6.1 POST `/api/inspections`

점검 요청 내기(사용자).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `INSPECTIONS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `201` [InspectionItemOut](#inspectionitemout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`REASON_REQUIRED`·`INVALID_DATETIME` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `DUPLICATE_REQUEST`·`NEWER_RESULT` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `bin_id` | 글자 | 예 | 수거함 ID |
| 본문(JSON) | `period_start` | 시각 글자 | 예 | 기간 시작 |
| 본문(JSON) | `reason` | 글자(500자까지) | 예(없거나 비면 400 `REASON_REQUIRED`) | 요청 사유(앞뒤 빈칸을 빼고 1~500자) |

- 가장 최근 기간의 수거함에만. 지난 기간이면 409 `NEWER_RESULT`.
- 요청할 때 값(상태, 측정 시각, 적재율, 기준)은 서버가 그 기간의 최신 상태에서 읽어 저장한다.
- 사유가 비면 400 `REASON_REQUIRED`, 500자를 넘으면 400 `VALIDATION_ERROR`.
- 같은 수거함에 접수·검토 중인 자기 요청이 있으면 409 `DUPLICATE_REQUEST`. 없는 수거함은 404.

### 6.2 GET `/api/inspections`

내 점검 요청 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `INSPECTIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [InspectionItemOut](#inspectionitemout) 목록) |
| 주요 오류 | 400 `INVALID_FILTER`·`VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 아니오 | 상태 |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 자기 것만. 최근 것부터 20줄.

### 6.3 GET `/api/inspections/{request_id}`

내 점검 요청 하나.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `INSPECTIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [InspectionItemOut](#inspectionitemout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `request_id` | 정수(1 이상) | 예 | 요청 번호 |

- 남의 요청은 403, 없으면 404.

### 6.4 POST `/api/inspections/{request_id}/cancel`

내 점검 요청 취소.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `INSPECTIONS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [InspectionItemOut](#inspectionitemout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `STATUS_NOT_ALLOWED`·`VERSION_CONFLICT` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `request_id` | 정수(1 이상) | 예 | 요청 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `version` | 정수(1 이상) | 예 | 받은 `version`을 그대로 |

- 접수(`RECEIVED`)일 때만(Q-83). 남의 요청은 403.
- 상태를 먼저 보고(409 `STATUS_NOT_ALLOWED`), 다음에 `version`을 본다(409 `VERSION_CONFLICT`). 둘 다 `current`(지금 상태)를 함께 준다.

### 6.5 GET `/api/admin/inspections`

조치 요청 목록(관리자).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `ACTIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [AdminInspectionItemOut](#admininspectionitemout) 목록) |
| 주요 오류 | 400 `INVALID_FILTER`·`VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `q` | 글자 | 아니오 | 수거함 ID·이름의 일부(대소문자 구분 없음) |
| 조회 조건 | `status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 아니오 | 상태 |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 모든 요청(취소된 것도). 최근 것부터 20줄.

### 6.6 GET `/api/admin/inspections/{request_id}`

조치 요청 하나(관리자).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `ACTIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [AdminInspectionOut](#admininspectionout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `request_id` | 정수(1 이상) | 예 | 요청 번호 |

- 요청할 때 값(`requested`), 지금 값(`current`, 가장 최근 기간), 처리 기록(`logs`).

### 6.7 PATCH `/api/admin/inspections/{request_id}`

조치 요청 처리(상태 바꾸기).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `ACTIONS.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [AdminInspectionOut](#admininspectionout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`REASON_REQUIRED`·`RESULT_REQUIRED`·`RESULT_MISMATCH` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `VERSION_CONFLICT`·`STATUS_NOT_ALLOWED` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `request_id` | 정수(1 이상) | 예 | 요청 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `version` | 정수(1 이상) | 예 | 받은 `version`을 그대로 |
| 본문(JSON) | `status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 예 | 바꿀 상태 |
| 본문(JSON) | `result` | 글자: `NEED_COLLECT`·`NEED_CHECK`·`ON_HOLD` | 아니오 | 처리 결과(완료는 `NEED_COLLECT`·`NEED_CHECK`, 보류는 `ON_HOLD`) |
| 본문(JSON) | `reason` | 글자(500자까지) | 아니오 | 처리 사유(완료·보류에는 꼭 있어야 함) |

- 접수 → 검토 중, 검토 중 → 완료(결과: 수거 필요·현장 확인 필요) 또는 보류(결과: 보류 중).
- 완료·보류는 사유(`reason`)와 결과(`result`)가 있어야 한다. 없으면 400 `REASON_REQUIRED`·`RESULT_REQUIRED`.
- 상태에 맞지 않는 결과(완료에 `ON_HOLD`, 보류에 `NEED_COLLECT`·`NEED_CHECK`, 검토 중에 결과를 보냄)는 400 `RESULT_MISMATCH`.
- `version`을 먼저 보고(409 `VERSION_CONFLICT`), 다음에 상태를 본다(409 `STATUS_NOT_ALLOWED`). 둘 다 `current`를 함께 준다.
- 검토 시작 때 보낸 사유는 처리 기록에만 남고 사용자에게는 보이지 않는다(Q-168).

## 7. 회원과 권한

설계.md 4.5절.

### 7.1 GET `/api/admin/members`

회원 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [MemberItemOut](#memberitemout) 목록) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `q` | 글자 | 아니오 | 아이디·이름의 일부 |
| 조회 조건 | `role` | 글자: `SUPER`·`MIDDLE`·`GENERAL`·`USER` | 아니오 | 역할 |
| 조회 조건 | `status` | 글자: `ACTIVE`·`INACTIVE`·`DELETED` | 아니오 | 상태 |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 자기보다 낮은 역할만 보인다. 최고관리자는 모두. 상태 처음 값은 전체이고 삭제한 회원도 넣는다(Q-157). 최근 가입한 회원부터 20줄.

### 7.2 GET `/api/admin/members/{member_id}`

회원 하나.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [MemberOut](#memberout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `member_id` | 정수(1 이상) | 예 | 회원 번호 |

- 볼 수 없는 역할은 403, 없으면 404.

### 7.3 GET `/api/admin/members/{member_id}/logs`

회원의 작업 기록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [MemberLogOut](#memberlogout) 목록) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `member_id` | 정수(1 이상) | 예 | 회원 번호 |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 무엇을, 누가, 언제 바꿨는지. 최근 것부터 20줄(Q-161). 서버 명령으로 한 것은 작업자가 없다.
- 볼 수 없는 역할은 403, 없으면 404.

### 7.4 POST `/api/admin/members`

회원 새로 등록(관리자).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `201` [MemberOut](#memberout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 409 `DUPLICATE_LOGIN_ID`·`DUPLICATE_EMAIL` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `login_id` | 글자(4~20자) | 예 | 아이디(소문자) |
| 본문(JSON) | `display_name` | 글자(1~50자) | 예 | 이름 |
| 본문(JSON) | `email` | 글자(이메일, 254자까지) | 예 | 이메일(소문자로 저장) |
| 본문(JSON) | `phone` | 글자 | 아니오 | 전화번호(숫자만. 빈 값이면 없음) |
| 본문(JSON) | `password` | 글자(비밀번호, 12~128자) | 예 | 비밀번호 |
| 본문(JSON) | `password_confirm` | 글자(비밀번호) | 예 | 비밀번호 확인(같아야 함) |

- 가입과 같은 칸과 검사. 사용자 역할로만 만든다. 가입 경로는 `ADMIN`.

### 7.5 PATCH `/api/admin/members/{member_id}`

회원 정보 고치기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [MemberOut](#memberout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `DUPLICATE_EMAIL` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `member_id` | 정수(1 이상) | 예 | 회원 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `display_name` | 글자(1~50자) | 예 | 이름 |
| 본문(JSON) | `email` | 글자(이메일, 254자까지) | 예 | 이메일(소문자로 저장) |
| 본문(JSON) | `phone` | 글자 | 예(빈 값 가능) | 전화번호(숫자만. 빈 값이면 없음) |

- `display_name`, `email`, `phone` 세 칸을 모두 보낸다. `phone`이 빈 값이면 지운다.
- 자기보다 낮은 역할만, 최고관리자이거나 그 역할의 `MEMBERS.UPDATE` 위임이 있어야 한다(아니면 403). 지운 회원은 404(Q-107).

### 7.6 POST `/api/admin/members/{member_id}/password`

회원에게 새 비밀번호 주기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `member_id` | 정수(1 이상) | 예 | 회원 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `new_password` | 글자(비밀번호, 12~128자) | 예 | 새 비밀번호 |
| 본문(JSON) | `new_password_confirm` | 글자(비밀번호) | 예 | 새 비밀번호 확인(같아야 함) |

- 그 회원의 로그인을 모두 끝낸다(FR-28). 지운 회원은 404.

### 7.7 POST `/api/admin/members/{member_id}/status`

회원 켜기·끄기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.STATUS` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [MemberOut](#memberout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `LAST_SUPER_ADMIN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `member_id` | 정수(1 이상) | 예 | 회원 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `active` | 참·거짓 | 예 | 참이면 켜고, 거짓이면 끈다 |

- 끄면 그 회원의 로그인을 모두 끝낸다(S-10).
- 대상이 마지막 켜진 최고관리자면 409 `LAST_SUPER_ADMIN`, 그 밖의 최고관리자면 403(Q-162). 지운 회원은 404.

### 7.8 DELETE `/api/admin/members/{member_id}`

회원 삭제.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `MEMBERS.STATUS` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `LAST_SUPER_ADMIN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `member_id` | 정수(1 이상) | 예 | 회원 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- `status=DELETED`, 이름은 '삭제한 회원', 이메일·전화·비밀번호는 비움, 로그인과 위임을 모두 끝낸다. 아이디·역할·가입일은 남는다.
- 마지막 켜진 최고관리자면 409 `LAST_SUPER_ADMIN`. 지운 회원은 404.

### 7.9 PUT `/api/admin/members/{member_id}/role`

회원 역할 바꾸기(최고관리자만).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + 최고관리자(`SUPER`) + `MEMBERS.READ` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [MemberOut](#memberout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `LAST_SUPER_ADMIN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `member_id` | 정수(1 이상) | 예 | 회원 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `role` | 글자: `SUPER`·`MIDDLE`·`GENERAL`·`USER` | 예 | 바꿀 역할(`MIDDLE`·`GENERAL`·`USER`) |

- `MIDDLE`·`GENERAL`·`USER` 사이에서만 바꾼다. `SUPER`를 보내거나 대상이 최고관리자면 403(마지막 켜진 최고관리자를 낮추려 하면 409 `LAST_SUPER_ADMIN`). 역할이 바뀌면 그 회원의 위임을 모두 끈다.
- 최고관리자의 추가·끄기·낮추기는 서버 명령으로만 한다(부록 C).

### 7.10 GET `/api/admin/permissions`

역할 × 메뉴 × 기능 권한 표.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PERMISSIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [PermissionTableOut](#permissiontableout) |
| 주요 오류 | 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

입력 없음.

- `cells[].can_change`는 지금 로그인한 사람이 그 칸을 바꿀 수 있는지. 최고관리자의 권한은 바꿀 수 없다.

### 7.11 PUT `/api/admin/permissions`

역할 권한 켜고 끄기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PERMISSIONS.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [PermissionTableOut](#permissiontableout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `changes` | [PermissionChangeIn](#permissionchangein) 목록 | 예 | 바꿀 칸 목록 |

- 하나라도 바꿀 수 없는 칸이 있으면 모두 저장하지 않고 403. 동시에 고치면 나중에 저장한 값이 남는다(Q-88).

### 7.12 GET `/api/admin/menus`

메뉴 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PERMISSIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [MenuOut](#menuout) 목록 |
| 주요 오류 | 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

입력 없음.

### 7.13 PUT `/api/admin/menus`

메뉴 이름·순서·켜고 끄기(최고관리자만).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + 최고관리자(`SUPER`) + `PERMISSIONS.READ` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [MenuOut](#menuout) 목록 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 409 `MENU_REQUIRED` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (목록) | [MenuIn](#menuin) 목록 | 예 | 바꿀 메뉴마다 한 줄 |

- 보낸 메뉴만 바꾼다. 끌 수 없는 메뉴(권한·메뉴 관리)를 끄면 409 `MENU_REQUIRED`.

### 7.14 GET `/api/admin/delegations`

위임 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PERMISSIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [DelegationPage](#delegationpage) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- `PERMISSIONS.READ`면 모두 보인다(Q-160). `candidates`는 위임을 받을 수 있는 회원(권한 수정권이 없으면 빈 목록).

### 7.15 POST `/api/admin/delegations`

위임하기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PERMISSIONS.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `201` [DelegationOut](#delegationout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `grantee_id` | 정수(1 이상) | 예 | 위임받을 회원 번호 |
| 본문(JSON) | `target_role` | 글자: `SUPER`·`MIDDLE`·`GENERAL`·`USER` | 예 | 위임으로 권한을 바꿀 수 있게 할 역할 |
| 본문(JSON) | `menu` | 글자 | 예 | 메뉴 코드 |
| 본문(JSON) | `action` | 글자: `ACCESS`·`READ`·`CREATE`·`UPDATE`·`DOWNLOAD`·`APPLY`·`STATUS` | 예 | 위임할 기능 |

- 받는 사람은 자기보다 낮은 관리자, 대상 역할은 받는 사람보다 낮아야 한다. 최고관리자가 아니면 자기가 같은 것을 위임받았어야 한다(아니면 403).
- 같은 위임이 켜져 있으면 그대로 성공, 꺼져 있으면 같은 줄을 다시 켜고 기록한다(Q-158). 없는 회원·메뉴는 404.

### 7.16 DELETE `/api/admin/delegations/{delegation_id}`

위임 거두기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PERMISSIONS.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `delegation_id` | 정수(1 이상) | 예 | 위임 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 거두어도 이미 바꾼 권한은 남는다(Q-43).

### 7.17 GET `/api/admin/permission-logs`

권한·위임·메뉴·역할 변경 기록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PERMISSIONS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [PermissionLogOut](#permissionlogout) 목록) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `kind` | 글자: `PERMISSION`·`DELEGATION`·`MENU`·`ROLE` | 아니오 | 기록 종류 |
| 조회 조건 | `role` | 글자: `SUPER`·`MIDDLE`·`GENERAL`·`USER` | 아니오 | 역할 |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

## 8. 전처리 결과와 원본

설계.md 4.6절.

### 8.1 POST `/api/admin/results/bundles`

결과 올리기 묶음 만들기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `201` [BundleCreated](#bundlecreated) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 내 묶음을 새로 만든다. 앞의 열린 묶음은 버린다. 24시간 지난 묶음도 이때 버린다.

### 8.2 POST `/api/admin/results/bundles/{bundle_id}/files`

결과 Excel 하나 올리고 검사.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [UploadOut](#uploadout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`FILE_TYPE`·`FILE_TOO_LARGE`·`ROW_LIMIT`·`FILE_READ`·`PIN_MISMATCH`·`SHEET_MISSING`·`HEADER_MISSING`·`EMPTY_FILE`·`PERIOD_INVALID`·`PERIOD_LENGTH`·`ROW_INVALID`·`UNKNOWN_BIN`·`HOUR_INVALID`·`PERIOD_MISMATCH`·`FILE_CONFLICT` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND`·`BUNDLE_EXPIRED` · 409 `MASTER_EMPTY` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `bundle_id` | 정수 | 예 | 묶음 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(`multipart/form-data`) | `kind` | 글자: `bin_latest`·`bin_hourly` | 예 | 결과 종류 |
| 본문(`multipart/form-data`) | `pin` | 글자: `bin_latest`·`bin_hourly` | 예 | 고른 Pin |
| 본문(`multipart/form-data`) | `file` | 파일 | 예 | 결과 Excel(.xlsx, 10MB 이하) |

- 같은 종류를 다시 올리면 앞 파일을 바꾼다(앞 파일은 `REPLACED`).
- 검사 순서(설계.md 3.3절): `FILE_TYPE` → `FILE_TOO_LARGE` → 읽으면서 `FILE_READ`·`ROW_LIMIT` → `PIN_MISMATCH` → `SHEET_MISSING`·`HEADER_MISSING`·`EMPTY_FILE` → `PERIOD_INVALID`·`PERIOD_LENGTH` → `MASTER_EMPTY` → 줄마다(`ROW_INVALID`·`UNKNOWN_BIN`·`HOUR_INVALID`) → 두 파일이 모이면 `PERIOD_MISMATCH`·`FILE_CONFLICT`.
- 줄 오류의 400에는 `errors`(앞 200개), `error_count`, `file_id`(오류 줄 CSV를 받을 때 씀)를 더한다.
- 10MB가 넘는 파일도 끝까지 받은 뒤 400 `FILE_TOO_LARGE`. 남의 묶음은 403, 없는 묶음은 404, 버려진 묶음은 404 `BUNDLE_EXPIRED`.

### 8.3 GET `/api/admin/results/bundles/{bundle_id}`

묶음 상태와 올린 파일.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [BundleOut](#bundleout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `bundle_id` | 정수 | 예 | 묶음 번호 |

- `files[].error_codes`로 화면이 “오류 줄 CSV 받기”를 보일지 가린다(Q-149). 남의 묶음은 403.

### 8.4 DELETE `/api/admin/results/bundles/{bundle_id}`

묶음 취소(나가기).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `bundle_id` | 정수 | 예 | 묶음 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 묶음을 취소하고 올린 파일을 지운다. 반영이 먼저 끝난 묶음은 결과를 바꾸지 않는다(Q-138).

### 8.5 POST `/api/admin/results/bundles/{bundle_id}/apply`

두 파일을 반영.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.APPLY` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [ApplyOut](#applyout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`FILE_TYPE`·`FILE_TOO_LARGE`·`ROW_LIMIT`·`FILE_READ`·`PIN_MISMATCH`·`SHEET_MISSING`·`HEADER_MISSING`·`EMPTY_FILE`·`PERIOD_INVALID`·`PERIOD_LENGTH`·`ROW_INVALID`·`UNKNOWN_BIN`·`HOUR_INVALID`·`PERIOD_MISMATCH`·`FILE_CONFLICT` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND`·`BUNDLE_EXPIRED` · 409 `MASTER_EMPTY`·`BUNDLE_INCOMPLETE`·`STALE_UPLOAD` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `bundle_id` | 정수 | 예 | 묶음 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 두 파일을 다시 검사한다(걸리면 400. 그사이 원본이 없어졌으면 409 `MASTER_EMPTY`). 두 파일이 다 없으면 409 `BUNDLE_INCOMPLETE`.
- 그 기간에 더 나중에 들어온 파일이 이미 반영돼 있으면 409 `STALE_UPLOAD`.
- 지금 줄과 내용이 모두 같으면 줄을 그대로 두고 `already_applied: true`.

### 8.6 GET `/api/admin/results/current`

기간마다 지금 쓰는 결과 파일.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [CurrentOut](#currentout) |
| 주요 오류 | 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

입력 없음.

- 최근 기간부터.

### 8.7 GET `/api/admin/results/rows/latest`

반영된 최신 상태 줄(`bin_latest_rows`).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: 원문 칸 이름 그대로의 줄) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `period_start` | 시각 글자 | 아니오 | 기간 시작(없으면 모든 기간) |
| 조회 조건 | `zone_id` | 글자 | 아니오 | 구역 ID(없으면 전체) |
| 조회 조건 | `bin_id` | 글자 | 아니오 | 수거함 ID |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 한 줄은 원문 `bin_latest.csv`의 칸 이름 그대로(12칸). 소수는 글자, `is_over_threshold`는 0·1·`null`.

### 8.8 GET `/api/admin/results/rows/hourly`

반영된 시간대 집계 줄(`bin_hourly_rows`).

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: 원문 칸 이름 그대로의 줄) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `period_start` | 시각 글자 | 아니오 | 기간 시작(없으면 모든 기간) |
| 조회 조건 | `zone_id` | 글자 | 아니오 | 구역 ID(없으면 전체) |
| 조회 조건 | `bin_id` | 글자 | 아니오 | 수거함 ID |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 한 줄은 원문 `bin_hourly.csv`의 칸 이름 그대로(10칸).

### 8.9 GET `/api/admin/results/files/{file_id}/errors.csv`

오류 줄 CSV 내려받기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RESULTS.DOWNLOAD` |
| CSRF | 필요 없음 |
| 성공 | `200` `text/csv` 파일 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `file_id` | 정수 | 예 | 결과 파일 번호 |

- `text/csv; charset=utf-8`(UTF-8 BOM), 헤더 `error_no,row,column,reason`, `Content-Disposition: attachment; filename="errors_{file_id}.csv"`.
- 남의 묶음의 파일은 403, 없으면 404.

### 8.10 GET `/api/admin/raw/bins`

원본 `master.csv` 보기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RAW.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [RawBinOut](#rawbinout) 목록) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_PERIOD`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `date_from` | 시각 글자 | 아니오 | 이 시각 이상(`YYYY-MM-DD HH:mm:ss`) |
| 조회 조건 | `date_to` | 시각 글자 | 아니오 | 이 시각 미만. `date_from`이 이보다 늦거나 같으면 400 `INVALID_PERIOD` |
| 조회 조건 | `bin_id` | 글자 | 아니오 | 수거함 ID(똑같은 것) |
| 조회 조건 | `bin_name` | 글자 | 아니오 | 수거함 이름의 일부 |
| 조회 조건 | `zone_id` | 글자 | 아니오 | 구역 ID(똑같은 것) |
| 조회 조건 | `zone_name` | 글자 | 아니오 | 구역 이름의 일부 |
| 조회 조건 | `bin_type` | 글자 | 아니오 | 수거함 유형(똑같은 것) |
| 조회 조건 | `threshold_min` | 소수 글자 | 아니오 | 경보 기준 최소(이상, 0~100) |
| 조회 조건 | `threshold_max` | 소수 글자 | 아니오 | 경보 기준 최대(이하, 0~100) |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 날짜 조건은 적재일(`raw_files.first_loaded_at`)에 건다.
- ID·유형은 대소문자까지 똑같은 것(Q-166), 이름은 일부(대소문자 구분 없음), 숫자는 최소 이상·최대 이하. 0~100 밖이나 최소 > 최대는 400 `INVALID_FILTER`.
- 원본에 없는 값은 오류가 아니라 0건(Q-163). 순서는 파일의 줄 순서.

### 8.11 GET `/api/admin/raw/measurements`

원본 `measurements.csv` 보기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RAW.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [RawMeasurementOut](#rawmeasurementout) 목록) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_PERIOD`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `date_from` | 시각 글자 | 아니오 | 이 시각 이상(`YYYY-MM-DD HH:mm:ss`) |
| 조회 조건 | `date_to` | 시각 글자 | 아니오 | 이 시각 미만. `date_from`이 이보다 늦거나 같으면 400 `INVALID_PERIOD` |
| 조회 조건 | `measurement_id` | 글자 | 아니오 | 측정 ID(똑같은 것) |
| 조회 조건 | `bin_id` | 글자 | 아니오 | 수거함 ID(똑같은 것) |
| 조회 조건 | `fill_min` | 소수 글자 | 아니오 | 적재율 최소(이상, 0~100) |
| 조회 조건 | `fill_max` | 소수 글자 | 아니오 | 적재율 최대(이하, 0~100) |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 날짜 조건은 `measured_at`에 건다. ID는 똑같은 것. 적재율이 0~100 밖이거나 최소 > 최대면 400 `INVALID_FILTER`.
- 원본에 없는 값은 오류가 아니라 0건(Q-163). 순서는 파일의 줄 순서.

### 8.12 GET `/api/admin/raw/collections`

원본 `collections.csv` 보기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `RAW.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [RawCollectionOut](#rawcollectionout) 목록) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_PERIOD`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `date_from` | 시각 글자 | 아니오 | 이 시각 이상(`YYYY-MM-DD HH:mm:ss`) |
| 조회 조건 | `date_to` | 시각 글자 | 아니오 | 이 시각 미만. `date_from`이 이보다 늦거나 같으면 400 `INVALID_PERIOD` |
| 조회 조건 | `collection_id` | 글자 | 아니오 | 수거 ID(똑같은 것) |
| 조회 조건 | `bin_id` | 글자 | 아니오 | 수거함 ID(똑같은 것) |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 날짜 조건은 `collected_at`에 건다. ID는 똑같은 것.
- 원본에 없는 값은 오류가 아니라 0건(Q-163). 순서는 파일의 줄 순서.

## 9. 추가 기능

설계.md 4.7절.

### 9.1 GET `/api/presets`

내 조회 조건 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PRESETS.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [PresetListOut](#presetlistout) |
| 주요 오류 | 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

입력 없음.

- 자기 것만. 저장한 순서대로.

### 9.2 POST `/api/presets`

조회 조건 저장.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PRESETS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `201` [PresetOut](#presetout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 409 `PRESET_LIMIT`·`DUPLICATE_PRESET` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `name` | 글자(1~30자) | 예 | 조회 조건 이름(앞뒤 빈칸을 뺀 1~30자) |
| 본문(JSON) | `q` | 글자(200자까지) | 아니오 | 찾는 글(수거함 ID·이름의 일부) |
| 본문(JSON) | `zone_id` | 글자(50자까지) | 아니오 | 구역 ID(반영된 결과에 있어야 함) |
| 본문(JSON) | `bin_type` | 글자(50자까지) | 아니오 | 수거함 유형(반영된 결과에 있어야 함) |
| 본문(JSON) | `state` | 글자: `OVER`·`NORMAL`·`UNKNOWN` | 아니오 | 상태(`OVER` 초과·`NORMAL` 정상·`UNKNOWN` 미확인) |
| 본문(JSON) | `sort` | 글자: `priority`·`bin_id`·`bin_name`·`zone`·`fill_pct`·`over_by`·`measured_at`·`last_collected_at` | 아니오 | 정렬 기준 |
| 본문(JSON) | `order` | 글자: `asc`·`desc` | 아니오 | 정렬 방향(asc·desc) |

- 같은 이름은 409 `DUPLICATE_PRESET`, 11개째는 409 `PRESET_LIMIT`.
- 상태·정렬·정렬 방향이 정한 값이 아니거나, 반영된 결과에 없는 구역·유형이면 400 `INVALID_FILTER`(`field`).

### 9.3 DELETE `/api/presets/{preset_id}`

조회 조건 지우기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `PRESETS.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `preset_id` | 정수(1 이상) | 예 | 조회 조건 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 남의 것은 403, 없으면 404.

### 9.4 GET `/api/chatbot/questions`

챗봇 질문 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `CHATBOT.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [QuestionsOut](#questionsout) |
| 주요 오류 | 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

입력 없음.

- 질문 11개(뜻 5, 필터 3, 숫자 3).

### 9.5 POST `/api/chatbot/ask`

챗봇에 묻기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `CHATBOT.READ` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [AnswerOut](#answerout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `question_id` | 글자: `MEANING_OVER`·`MEANING_OVER_COUNT`·`MEANING_OVER_RATE`·`MEANING_OVER_BINS`·`MEANING_UNKNOWN`·`FILTER_PERIOD`·`FILTER_CONDITIONS`·`FILTER_COMPARE`·`NUMBER_OVER_BINS`·`NUMBER_OVER_COUNT`·`NUMBER_OVER_RATE` | 아니오 | 질문 ID. `text`와 둘 중 하나 |
| 본문(JSON) | `text` | 글자(200자까지) | 아니오 | 물을 글. `question_id`와 둘 중 하나 |
| 본문(JSON) | `period_start` | 시각 글자 | 아니오 | 숫자 질문의 기간 시작 |
| 본문(JSON) | `zone_id` | 글자 | 아니오 | 숫자 질문의 구역(없으면 전체) |

- `question_id`나 `text` 하나를 보낸다. 숫자 질문은 `DASHBOARD.READ`도 있어야 한다(없으면 403).
- 기간(`period_start`)은 숫자 질문에만 쓴다. 없거나 그 기간의 결과가 없으면 `NO_DATA`(Q-172). 없는 구역은 400 `INVALID_FILTER`.
- 글이 질문 하나로 정해지지 않으면 `UNKNOWN`과 질문 목록(`questions`).

### 9.6 GET `/api/admin/queue`

수거 작업 대기 목록.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `QUEUE.READ` |
| CSRF | 필요 없음 |
| 성공 | `200` [쪽 목록](#쪽-목록)(`items`: [QueueItemOut](#queueitemout) 목록) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_FILTER` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 조회 조건 | `status` | 글자: `WAITING`·`DONE` | 아니오 | 상태 |
| 조회 조건 | `page` | 정수(처음 값 `1`) | 아니오 | 쪽 번호(1부터. 숫자가 아니거나 1보다 작으면 400 `INVALID_FILTER`) |

- 지운 것은 빼고, 예정일이 이른 것부터 20줄. 예정일이 지난 대기는 `overdue: true`.

### 9.7 POST `/api/admin/queue`

대기 목록에 담기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `QUEUE.CREATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `201` [QueueItemOut](#queueitemout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `DUPLICATE_QUEUE`·`NEWER_RESULT` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `bin_id` | 글자 | 예 | 수거함 ID |
| 본문(JSON) | `period_start` | 시각 글자 | 예 | 화면에서 보고 있는 기간 시작(가장 최근 기간이어야 함) |
| 본문(JSON) | `assignee` | 글자(1~50자) | 예 | 담당자 |
| 본문(JSON) | `due_date` | 시각 글자 | 예 | 예정일(`YYYY-MM-DD 00:00:00`, 오늘부터) |

- 가장 최근 기간의 초과(`OVER`) 수거함만. 지난 기간이면 409 `NEWER_RESULT`, 초과가 아니면 400 `VALIDATION_ERROR`(`field: bin_id`, Q-109).
- 이미 대기 중이면 409 `DUPLICATE_QUEUE`.

### 9.8 PATCH `/api/admin/queue/{item_id}`

담당자와 예정일 고치기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `QUEUE.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [QueueItemOut](#queueitemout) |
| 주요 오류 | 400 `VALIDATION_ERROR`·`INVALID_DATETIME` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `STATUS_NOT_ALLOWED` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `item_id` | 정수(1 이상) | 예 | 대기 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | `assignee` | 글자(1~50자) | 예 | 담당자 |
| 본문(JSON) | `due_date` | 시각 글자 | 예 | 예정일(`YYYY-MM-DD 00:00:00`) |

- 대기일 때만(완료면 409 `STATUS_NOT_ALLOWED`와 `current`). 지운 것은 404.
- 예정일을 바꾸지 않았으면 지난 날짜도 받는다(Q-171).

### 9.9 POST `/api/admin/queue/{item_id}/done`

완료로 바꾸기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `QUEUE.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `200` [QueueItemOut](#queueitemout) |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `STATUS_NOT_ALLOWED` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `item_id` | 정수(1 이상) | 예 | 대기 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 되돌릴 수 없다. 대기일 때만(아니면 409 `STATUS_NOT_ALLOWED`).

### 9.10 DELETE `/api/admin/queue/{item_id}`

대기 목록에서 빼기.

| 항목 | 내용 |
|---|---|
| 로그인·권한 | 로그인 + `QUEUE.UPDATE` |
| CSRF | 필요(`X-CSRF-Token`) |
| 성공 | `204` 본문 없음 |
| 주요 오류 | 400 `VALIDATION_ERROR` · 401 `UNAUTHENTICATED` · 403 `CSRF_INVALID`·`FORBIDDEN` · 404 `NOT_FOUND` · 409 `STATUS_NOT_ALLOWED` · 500 `INTERNAL_ERROR` |

| 입력 위치 | 이름 | 자료형 | 필수 | 뜻 |
|---|---|---|---|---|
| 경로 | `item_id` | 정수(1 이상) | 예 | 대기 번호 |
| 헤더 | `X-CSRF-Token` | 글자 | 예 | `GET /api/auth/csrf`로 받은 값 |
| 본문(JSON) | (없음) | 빈 객체 `{}` 또는 본문 없음 | 아니오 | 칸을 보내면 400 |

- 대기일 때만(아니면 409 `STATUS_NOT_ALLOWED`). 기록은 남기고 목록에서 뺀다.

## 부록 A. 입력과 응답의 모양

자료형: 글자 = JSON 문자열, 시각 글자 = `YYYY-MM-DD HH:mm:ss`, 소수 글자 = 십진수를 글자로(예: `"51.815"`), 참·거짓 = JSON boolean.
입력 모양(이름이 `In`으로 끝남)은 “필수”, 응답 모양은 “null 가능”을 적었다. 응답에는 모든 칸이 늘 있다(`ErrorResponse`만 빼고).

### 쪽 목록

목록 주소의 응답. 이름은 `Page_<줄 모양>_`.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `items` | 줄 모양 목록 | 아니오 | 이 쪽의 줄(20줄까지) |
| `total` | 정수 | 아니오 | 조건에 맞는 전체 줄 수 |
| `page` | 정수 | 아니오 | 쪽 번호 |
| `size` | 정수 | 아니오 | 한 쪽의 줄 수(20) |

### AdminInspectionItemOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 요청 번호 |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `period_start` | 시각 글자 | 아니오 | 요청한 기간의 시작 |
| `reason` | 글자 | 아니오 | 요청 사유(사용자가 적음) |
| `status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 아니오 | 요청 상태(`RECEIVED` 접수·`REVIEWING` 검토 중·`DONE` 완료·`HELD` 보류·`CANCELLED` 취소) |
| `result` | 글자: `NEED_COLLECT`·`NEED_CHECK`·`ON_HOLD` | 예 | 처리 결과(`NEED_COLLECT` 수거 필요·`NEED_CHECK` 현장 확인 필요·`ON_HOLD` 보류 중) |
| `handle_reason` | 글자 | 예 | 처리 사유(관리자가 적음) |
| `created_at` | 시각 글자 | 아니오 | 요청한 시각 |
| `handled_at` | 시각 글자 | 예 | 처리한 시각 |
| `version` | 정수 | 아니오 | 고친 횟수 번호. 받은 값을 그대로 보내 동시에 고치는 것을 막음 |
| `requested` | [SnapshotOut](#snapshotout) | 아니오 | 요청할 때 값 |
| `requester` | [PersonOut](#personout) | 아니오 | 요청한 사람 |
| `handler` | [PersonOut](#personout) | 예 | 처리한 관리자 |

### AdminInspectionOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 요청 번호 |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `period_start` | 시각 글자 | 아니오 | 요청한 기간의 시작 |
| `reason` | 글자 | 아니오 | 요청 사유(사용자가 적음) |
| `status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 아니오 | 요청 상태(`RECEIVED` 접수·`REVIEWING` 검토 중·`DONE` 완료·`HELD` 보류·`CANCELLED` 취소) |
| `result` | 글자: `NEED_COLLECT`·`NEED_CHECK`·`ON_HOLD` | 예 | 처리 결과(`NEED_COLLECT` 수거 필요·`NEED_CHECK` 현장 확인 필요·`ON_HOLD` 보류 중) |
| `handle_reason` | 글자 | 예 | 처리 사유(관리자가 적음) |
| `created_at` | 시각 글자 | 아니오 | 요청한 시각 |
| `handled_at` | 시각 글자 | 예 | 처리한 시각 |
| `version` | 정수 | 아니오 | 고친 횟수 번호. 받은 값을 그대로 보내 동시에 고치는 것을 막음 |
| `requested` | [SnapshotOut](#snapshotout) | 아니오 | 요청할 때 값 |
| `requester` | [PersonOut](#personout) | 아니오 | 요청한 사람 |
| `handler` | [PersonOut](#personout) | 예 | 처리한 관리자 |
| `current` | [SnapshotOut](#snapshotout) | 예 | 지금 값(가장 최근 기간의 최신 상태). 그 수거함이 없으면 null |
| `logs` | [InspectionLogOut](#inspectionlogout) 목록 | 아니오 | 처리 기록 |

### AnswerOut

`ANSWER`: 답. `NO_DATA`: 숫자 질문인데 그 기간의 결과가 없거나 기간을 안 보냄(`text`는 “조건에 맞는 데이터가 없습니다”).

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `type` | 글자: `ANSWER`·`NO_DATA`·`UNKNOWN` | 아니오 | 답 종류(`ANSWER` 답·`NO_DATA` 자료 없음·`UNKNOWN` 모르는 질문) |
| `question_id` | 글자 | 예 | 고른 질문 ID(정해지지 않으면 null) |
| `text` | 글자 | 아니오 | 답 글 |
| `value` | 소수 글자 | 예 | 숫자 질문의 값(대시보드와 같은 값, 반올림 전). 계산할 수 없으면 `null` |
| `unit` | 글자 | 예 | 단위(개·건·%) |
| `period` | [PeriodOut](#periodout) | 예 | 숫자 질문의 기간 |
| `questions` | [QuestionOut](#questionout) 목록 | 예 | 답할 수 있는 질문 목록(`UNKNOWN`일 때) |

### ApplyOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `already_applied` | 참·거짓 | 아니오 | 참이면 같은 내용이 이미 반영돼 있어 줄을 바꾸지 않았음 |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |

### AskIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `question_id` | 글자: `MEANING_OVER`·`MEANING_OVER_COUNT`·`MEANING_OVER_RATE`·`MEANING_OVER_BINS`·`MEANING_UNKNOWN`·`FILTER_PERIOD`·`FILTER_CONDITIONS`·`FILTER_COMPARE`·`NUMBER_OVER_BINS`·`NUMBER_OVER_COUNT`·`NUMBER_OVER_RATE` | 아니오 | 질문 ID. `text`와 둘 중 하나 |
| `text` | 글자(200자까지) | 아니오 | 물을 글. `question_id`와 둘 중 하나 |
| `period_start` | 시각 글자 | 아니오 | 숫자 질문의 기간 시작 |
| `zone_id` | 글자 | 아니오 | 숫자 질문의 구역(없으면 전체) |

### BinDetailOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `rank` | 정수 | 아니오 | 수거 순서(1부터) |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `bin_type` | 글자 | 아니오 | 수거함 유형 |
| `fill_pct` | 소수 글자 | 예 | 적재율(%) |
| `threshold_pct` | 소수 글자 | 아니오 | 경보 기준(%) |
| `over_by` | 소수 글자 | 예 | 넘은 폭(적재율 − 경보 기준). 미확인이면 `null` |
| `measured_at` | 시각 글자 | 예 | 측정 시각. 미확인이면 `null` |
| `days_ago` | 정수 | 예 | 지난 날(기간 끝 − 측정 시각의 날 수, 버림). 미확인이면 `null` |
| `last_collected_at` | 시각 글자 | 예 | 기간 끝 전 마지막 수거 시각. 수거 이력이 없으면 `null` |
| `state` | 글자: `OVER`·`NORMAL`·`UNKNOWN` | 아니오 | 상태(`OVER` 초과·`NORMAL` 정상·`UNKNOWN` 미확인) |
| `result_state` | 글자 `OK` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `points` | [HourPointOut](#hourpointout) 목록 | 아니오 | 기간의 시간대 12개 |
| `is_latest_period` | 참·거짓 | 아니오 | 가장 최근 기간인지(점검 요청은 이때만 낼 수 있음) |
| `my_request` | [MyRequestOut](#myrequestout) | 예 | 그 수거함에 낸 내 요청 중 가장 나중 것. 없으면 null |

### BinLineOut

수거함 한 줄.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `rank` | 정수 | 아니오 | 수거 순서(1부터) |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `bin_type` | 글자 | 아니오 | 수거함 유형 |
| `fill_pct` | 소수 글자 | 예 | 적재율(%) |
| `threshold_pct` | 소수 글자 | 아니오 | 경보 기준(%) |
| `over_by` | 소수 글자 | 예 | 넘은 폭(적재율 − 경보 기준). 미확인이면 `null` |
| `measured_at` | 시각 글자 | 예 | 측정 시각. 미확인이면 `null` |
| `days_ago` | 정수 | 예 | 지난 날(기간 끝 − 측정 시각의 날 수, 버림). 미확인이면 `null` |
| `last_collected_at` | 시각 글자 | 예 | 기간 끝 전 마지막 수거 시각. 수거 이력이 없으면 `null` |
| `state` | 글자: `OVER`·`NORMAL`·`UNKNOWN` | 아니오 | 상태(`OVER` 초과·`NORMAL` 정상·`UNKNOWN` 미확인) |

### BinListLineOut

목록의 한 줄. 대기 목록 조회 권한(`QUEUE.READ`)이 있으면 이미 대기 중인지 `queued`로 알려 준다. 없으면 `queued`는 `null`이다.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `rank` | 정수 | 아니오 | 수거 순서(1부터) |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `bin_type` | 글자 | 아니오 | 수거함 유형 |
| `fill_pct` | 소수 글자 | 예 | 적재율(%) |
| `threshold_pct` | 소수 글자 | 아니오 | 경보 기준(%) |
| `over_by` | 소수 글자 | 예 | 넘은 폭(적재율 − 경보 기준). 미확인이면 `null` |
| `measured_at` | 시각 글자 | 예 | 측정 시각. 미확인이면 `null` |
| `days_ago` | 정수 | 예 | 지난 날(기간 끝 − 측정 시각의 날 수, 버림). 미확인이면 `null` |
| `last_collected_at` | 시각 글자 | 예 | 기간 끝 전 마지막 수거 시각. 수거 이력이 없으면 `null` |
| `state` | 글자: `OVER`·`NORMAL`·`UNKNOWN` | 아니오 | 상태(`OVER` 초과·`NORMAL` 정상·`UNKNOWN` 미확인) |
| `queued` | 참·거짓 | 예 | 수거 작업 대기 목록에 있는지(대기 목록을 볼 수 없는 사람에게는 null) |

### BinPageOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `result_state` | 글자 `OK` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `items` | [BinListLineOut](#binlistlineout) 목록 | 아니오 | 목록의 줄 |
| `total` | 정수 | 아니오 | 조건에 맞는 전체 줄 수 |
| `page` | 정수 | 아니오 | 쪽 번호(1부터) |
| `size` | 정수(처음 값 `20`) | 아니오 | 한 쪽의 줄 수(20) |

### BinRef

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |

### BundleCreated

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 묶음 번호 |
| `status` | 글자: `WAITING`·`READY`·`ERROR`·`CANCELLED`·`APPLIED`·`STALE` | 아니오 | 묶음 상태(`WAITING` 기다림·`READY` 반영 가능·`ERROR` 오류·`CANCELLED` 취소·`APPLIED` 반영됨·`STALE` 더 새것이 있어 못 씀) |

### BundleFileOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `file_id` | 정수 | 아니오 | 결과 파일 번호(올린 순서) |
| `kind` | 글자: `bin_latest`·`bin_hourly` | 아니오 | 결과 종류(`bin_latest` 최신 상태·`bin_hourly` 시간대 집계) |
| `pin` | 글자: `bin_latest`·`bin_hourly` | 아니오 | 고른 Pin(`bin_latest`·`bin_hourly`) |
| `original_name` | 글자 | 아니오 | 올린 파일 이름 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `status` | 글자: `CHECKED`·`ERROR`·`APPLIED`·`REPLACED`·`DISCARDED` | 아니오 | 파일 상태(`CHECKED` 검사 통과·`ERROR` 오류·`APPLIED` 반영됨·`REPLACED` 다시 올려 바뀜·`DISCARDED` 버림) |
| `row_count` | 정수 | 예 | 데이터 줄 수 |
| `preview` | 객체 목록 | 예 | 앞 10줄 미리보기(원문 칸 이름 그대로, 반올림하지 않음) |
| `warnings` | [Warnings](#warnings) | 예 | 알림(오류는 아님) |
| `error_count` | 정수 | 아니오 | 그 파일의 오류 줄 수 |
| `error_codes` | 글자 목록 | 아니오 | 그 파일 오류의 코드(겹치지 않게 정렬. 없으면 빈 목록) |

### BundleOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 묶음 번호 |
| `status` | 글자: `WAITING`·`READY`·`ERROR`·`CANCELLED`·`APPLIED`·`STALE` | 아니오 | 묶음 상태(`WAITING` 기다림·`READY` 반영 가능·`ERROR` 오류·`CANCELLED` 취소·`APPLIED` 반영됨·`STALE` 더 새것이 있어 못 씀) |
| `period` | [PeriodOut](#periodout) | 예 | 기간 |
| `files` | [BundleFileOut](#bundlefileout) 목록 | 아니오 | 묶음에 올린 파일 |
| `missing_kinds` | 글자: `bin_latest`·`bin_hourly` 목록 | 아니오 | 아직 올리지 않은 종류 |

### CancelIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `version` | 정수(1 이상) | 예 | 받은 `version`을 그대로 |

### CompareOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `result_state` | 글자 `OK` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `zone` | [ZoneRef](#zoneref) | 예 | 고른 구역(전체면 null) |
| `base` | [CompareSideOut](#comparesideout) | 아니오 | 고른 기간의 값 |
| `compare` | [CompareSideOut](#comparesideout) | 예 | 비교 기간의 값(그 기간에 반영된 결과가 없으면 null) |
| `diff` | [DiffOut](#diffout) | 예 | 차이(고른 기간 − 비교 기간). 두 쪽 중 하나라도 없거나 데이터 없음이면 null |

### CompareSideOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `has_data` | 참·거짓 | 아니오 | 그 기간 시간대 결과에 고른 구역 줄이 있는지(전체 구역이면 true). false면 건수·비율은 null |
| `over_count` | 정수 | 예 | 초과 건수(기준 초과 관측 수). `has_data`가 false면 null |
| `measurement_count` | 정수 | 예 | 유효 관측 건수. `has_data`가 false면 null |
| `over_rate` | 소수 글자 | 예 | 초과 비율(%) = 초과 건수 ÷ 유효 관측 × 100. 유효 관측이 0이거나 `has_data`가 false면 null |

### CsrfOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `csrf_token` | 글자 | 아니오 | CSRF 토큰. 바꾸는 요청의 `X-CSRF-Token` 헤더에 넣음 |

### CurrentItem

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `applied_at` | 시각 글자 | 아니오 | 그 기간을 반영한 시각 |
| `latest` | [FileRef](#fileref) | 아니오 | 최신 상태 파일(`bin_latest`) |
| `hourly` | [FileRef](#fileref) | 아니오 | 시간대 집계 파일(`bin_hourly`) |

### CurrentOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `items` | [CurrentItem](#currentitem) 목록 | 아니오 | 목록의 줄 |

### DashboardOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `result_state` | 글자 `OK` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `kpi` | [KpiOut](#kpiout) | 아니오 | 핵심 숫자 |
| `measurement_count` | 정수 | 아니오 | 유효 관측 건수 |
| `over_rate` | 소수 글자 | 예 | 초과 비율(%) = 초과 건수 ÷ 유효 관측 × 100. 유효 관측이 0이면 null |
| `states` | [StatesOut](#statesout) | 아니오 | 상태별 수거함 수 |
| `zones` | [ZoneCountOut](#zonecountout) 목록 | 아니오 | 구역 목록 |
| `recommended` | [BinLineOut](#binlineout) 목록 | 아니오 | 수거 권장(초과) 수거함 앞 5개 |
| `bins` | [BinRef](#binref) 목록 | 아니오 | 추이 차트에서 고를 수 있는 수거함 |
| `default_bin_id` | 글자 | 예 | 추이 차트에 처음 보일 수거함 ID(수거 순서 첫째) |

### DelegationCandidateOut

위임을 받을 수 있는 사람(자기보다 낮은 역할의 켜진 관리자).

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 회원 번호 |
| `login_id` | 글자 | 아니오 | 아이디(소문자) |
| `display_name` | 글자 | 아니오 | 이름 |
| `role` | 글자 | 아니오 | 역할(`SUPER` 최고관리자·`MIDDLE` 중간관리자·`GENERAL` 일반 관리자·`USER` 사용자) |

### DelegationIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `grantee_id` | 정수(1 이상) | 예 | 위임받을 회원 번호 |
| `target_role` | 글자: `SUPER`·`MIDDLE`·`GENERAL`·`USER` | 예 | 위임으로 권한을 바꿀 수 있게 할 역할 |
| `menu` | 글자 | 예 | 메뉴 코드 |
| `action` | 글자: `ACCESS`·`READ`·`CREATE`·`UPDATE`·`DOWNLOAD`·`APPLY`·`STATUS` | 예 | 위임할 기능 |

### DelegationOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 위임 번호 |
| `grantee_id` | 정수 | 아니오 | 위임받는 회원 번호 |
| `grantee_login_id` | 글자 | 아니오 | 위임받는 회원의 아이디 |
| `grantee_name` | 글자 | 아니오 | 위임받는 회원의 이름 |
| `grantee_role` | 글자 | 아니오 | 위임받는 회원의 역할 |
| `target_role` | 글자 | 아니오 | 위임으로 권한을 바꿀 수 있게 된 역할 |
| `menu` | 글자 | 아니오 | 메뉴 코드 |
| `menu_name` | 글자 | 아니오 | 메뉴 이름 |
| `action` | 글자 | 아니오 | 위임한 기능(`ACCESS`면 메뉴 접근을, 나머지는 그 기능을 바꿀 수 있게 함) |
| `is_active` | 참·거짓 | 아니오 | 켜진 위임인지(거두면 거짓) |
| `granted_by_id` | 정수 | 아니오 | 위임한 사람의 회원 번호 |
| `granted_by_login_id` | 글자 | 아니오 | 위임한 사람의 아이디 |
| `created_at` | 시각 글자 | 아니오 | 위임한 시각 |
| `revoked_by_login_id` | 글자 | 예 | 거둔 사람의 아이디 |
| `revoked_at` | 시각 글자 | 예 | 거둔 시각 |
| `can_revoke` | 참·거짓 | 아니오 | 로그인한 사람이 이 위임을 거둘 수 있는지 |

### DelegationPage

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `items` | [DelegationOut](#delegationout) 목록 | 아니오 | 목록의 줄 |
| `total` | 정수 | 아니오 | 조건에 맞는 전체 줄 수 |
| `page` | 정수 | 아니오 | 쪽 번호(1부터) |
| `size` | 정수(처음 값 `20`) | 아니오 | 한 쪽의 줄 수(20) |
| `candidates` | [DelegationCandidateOut](#delegationcandidateout) 목록 | 아니오 | 위임을 받을 수 있는 회원(권한 수정권이 없으면 빈 목록) |

### DiffOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `over_count` | 정수 | 아니오 | 초과 건수(기준 초과 관측 수) |

### EmptyIn

입력 칸이 없는 저장 주소의 모양. 칸을 하나라도 보내면 400이다.

칸이 없는 객체 `{}`.

### ErrorLine

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `row` | 정수 | 예 | 줄 번호 |
| `field` | 글자 | 예 | 고칠 칸 이름 |
| `message` | 글자 | 아니오 | 사용자에게 보일 문구 |

### ErrorResponse

모든 오류의 모양. 해당하지 않는 칸은 응답에 없다.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `code` | 글자 | 아니오 | 오류 코드(부록 B) |
| `message` | 글자 | 아니오 | 사용자에게 보일 문구 |
| `field` | 글자 | 없으면 칸이 빠짐 | 고칠 칸 이름 |
| `row` | 정수 | 없으면 칸이 빠짐 | 고칠 줄 번호(파일 오류일 때) |
| `trace_id` | 글자 | 없으면 칸이 빠짐 | 추적 ID(500일 때만). 서버 기록에서 찾을 때 씀 |
| `errors` | [ErrorLine](#errorline) 목록 | 없으면 칸이 빠짐 | 틀린 칸이나 줄 모두(앞 200개) |
| `error_count` | 정수 | 없으면 칸이 빠짐 | 전체 오류 줄 수 |
| `current` | 아무 값 | 없으면 칸이 빠짐 | 409에서 지금 상태. 점검 요청은 `id`·`status`·`result`·`handle_reason`·`handled_at`·`version`, 대기는 `id`·`bin_id`·`status`·`assignee`·`due_date`·`done_at` |
| `retry_after_seconds` | 정수 | 없으면 칸이 빠짐 | 잠금이 풀릴 때까지 남은 초(429에서) |
| `file_id` | 정수 | 없으면 칸이 빠짐 | 오류 줄 CSV를 받을 결과 파일 번호 |

### FileRef

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `original_name` | 글자 | 아니오 | 올린 파일 이름 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |

### HandleIn

관리자의 처리. 완료와 보류는 이유와 결과가 함께 있어야 한다. 검토 중은 결과를 고르지 않는다.

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `version` | 정수(1 이상) | 예 | 받은 `version`을 그대로 |
| `status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 예 | 바꿀 상태 |
| `result` | 글자: `NEED_COLLECT`·`NEED_CHECK`·`ON_HOLD` | 아니오 | 처리 결과(완료는 `NEED_COLLECT`·`NEED_CHECK`, 보류는 `ON_HOLD`) |
| `reason` | 글자(500자까지) | 아니오 | 처리 사유(완료·보류에는 꼭 있어야 함) |

### HealthResponse

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `status` | 글자 | 아니오 | 늘 `ok` |

### HourPointOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `hour_start` | 시각 글자 | 아니오 | 시간대 시작 |
| `measurement_count` | 정수 | 아니오 | 유효 관측 건수 |
| `over_count` | 정수 | 아니오 | 초과 건수(기준 초과 관측 수) |
| `avg_fill_pct` | 소수 글자 | 예 | 그 시간대 유효 관측의 평균 적재율(%). 관측 0건이면 `null` |

### InspectionIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `bin_id` | 글자 | 예 | 수거함 ID |
| `period_start` | 시각 글자 | 예 | 기간 시작 |
| `reason` | 글자(500자까지) | 예(없거나 비면 400 `REASON_REQUIRED`) | 요청 사유(앞뒤 빈칸을 빼고 1~500자) |

### InspectionItemOut

내 점검 요청의 한 줄과 상세.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 요청 번호 |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `period_start` | 시각 글자 | 아니오 | 요청한 기간의 시작 |
| `reason` | 글자 | 아니오 | 요청 사유(사용자가 적음) |
| `status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 아니오 | 요청 상태(`RECEIVED` 접수·`REVIEWING` 검토 중·`DONE` 완료·`HELD` 보류·`CANCELLED` 취소) |
| `result` | 글자: `NEED_COLLECT`·`NEED_CHECK`·`ON_HOLD` | 예 | 처리 결과(`NEED_COLLECT` 수거 필요·`NEED_CHECK` 현장 확인 필요·`ON_HOLD` 보류 중) |
| `handle_reason` | 글자 | 예 | 처리 사유(관리자가 적음) |
| `created_at` | 시각 글자 | 아니오 | 요청한 시각 |
| `handled_at` | 시각 글자 | 예 | 처리한 시각 |
| `version` | 정수 | 아니오 | 고친 횟수 번호. 받은 값을 그대로 보내 동시에 고치는 것을 막음 |
| `requested` | [SnapshotOut](#snapshotout) | 아니오 | 요청할 때 값 |

### InspectionLogOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `from_status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 예 | 바뀌기 전 상태 |
| `to_status` | 글자: `RECEIVED`·`REVIEWING`·`DONE`·`HELD`·`CANCELLED` | 아니오 | 바뀐 뒤 상태 |
| `result` | 글자: `NEED_COLLECT`·`NEED_CHECK`·`ON_HOLD` | 예 | 처리 결과(`NEED_COLLECT` 수거 필요·`NEED_CHECK` 현장 확인 필요·`ON_HOLD` 보류 중) |
| `reason` | 글자 | 예 | 그때 적은 사유 |
| `actor` | [PersonOut](#personout) | 아니오 | 처리한 사람 |
| `created_at` | 시각 글자 | 아니오 | 만든 시각 |

### KpiOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `over_bins` | 정수 | 아니오 | 현재 초과 수거함 수 |
| `over_count` | 정수 | 아니오 | 초과 건수(구역을 고르면 그 구역) |

### LoginIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `login_id` | 글자 | 예 | 아이디(소문자) |
| `password` | 글자(비밀번호) | 예 | 비밀번호 |

### MeMenuOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `code` | 글자 | 아니오 | 메뉴 코드 |
| `name` | 글자 | 아니오 | 이름 |
| `path` | 글자 | 예 | 화면 주소(없는 메뉴는 null) |
| `area` | 글자 | 아니오 | 메뉴 구역(`USER` 사용자·`ADMIN` 관리자) |
| `in_nav` | 참·거짓 | 아니오 | 왼쪽 메뉴에 보이는지 |
| `actions` | 글자 목록 | 아니오 | 그 메뉴에서 켜진 기능(`PermissionTableOut`에서는 권한 표의 기능 열 7개 `ACCESS`~`STATUS`) |

### MeOut

로그인 상태.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `user` | [MeUserOut](#meuserout) | 아니오 | 로그인한 회원 |
| `menus` | [MeMenuOut](#memenuout) 목록 | 아니오 | 메뉴 |
| `first_path` | 글자 | 예 | 로그인한 뒤 처음 갈 화면 주소. 없으면 null |

### MeUserOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 회원 번호 |
| `login_id` | 글자 | 아니오 | 아이디(소문자) |
| `display_name` | 글자 | 아니오 | 이름 |
| `role` | 글자 | 아니오 | 역할(`SUPER` 최고관리자·`MIDDLE` 중간관리자·`GENERAL` 일반 관리자·`USER` 사용자) |

### MemberItemOut

목록의 한 줄.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 회원 번호 |
| `login_id` | 글자 | 아니오 | 아이디(소문자) |
| `display_name` | 글자 | 아니오 | 이름 |
| `email` | 글자 | 예 | 이메일(소문자로 저장) |
| `phone` | 글자 | 예 | 전화번호(숫자만. 빈 값이면 없음) |
| `role` | 글자 | 아니오 | 역할(`SUPER` 최고관리자·`MIDDLE` 중간관리자·`GENERAL` 일반 관리자·`USER` 사용자) |
| `status` | 글자 | 아니오 | 계정 상태(`ACTIVE` 켜짐·`INACTIVE` 꺼짐·`DELETED` 삭제) |
| `join_route` | 글자 | 아니오 | 가입 경로(`SELF` 스스로 가입·`ADMIN` 관리자가 등록) |
| `created_at` | 시각 글자 | 아니오 | 가입한 시각 |

### MemberLogOut

회원 작업 기록 한 줄(Q-161). 바꾼 칸 이름만 있고 값은 없다.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 기록 번호 |
| `action` | 글자 | 아니오 | 회원 변경 종류(`CREATE`·`UPDATE`·`ACTIVATE`·`DEACTIVATE`·`DELETE`·`PASSWORD_ISSUE`·`ROLE_CHANGE`) |
| `changed_fields` | 글자 목록 | 아니오 | 바꾼 칸 이름(값은 남기지 않음. 없으면 빈 목록) |
| `actor_login_id` | 글자 | 예 | 바꾼 사람의 아이디(서버 명령이면 `null`) |
| `actor_name` | 글자 | 예 | 바꾼 사람의 이름(서버 명령이면 `null`) |
| `created_at` | 시각 글자 | 아니오 | 바꾼 시각 |

### MemberOut

상세. `can_*`는 지금 이 사람이 할 수 있는 일(화면의 단추)이다. 서버는 저장할 때 다시 본다.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 회원 번호 |
| `login_id` | 글자 | 아니오 | 아이디(소문자) |
| `display_name` | 글자 | 아니오 | 이름 |
| `email` | 글자 | 예 | 이메일(소문자로 저장) |
| `phone` | 글자 | 예 | 전화번호(숫자만. 빈 값이면 없음) |
| `role` | 글자 | 아니오 | 역할(`SUPER` 최고관리자·`MIDDLE` 중간관리자·`GENERAL` 일반 관리자·`USER` 사용자) |
| `status` | 글자 | 아니오 | 계정 상태(`ACTIVE` 켜짐·`INACTIVE` 꺼짐·`DELETED` 삭제) |
| `join_route` | 글자 | 아니오 | 가입 경로(`SELF` 스스로 가입·`ADMIN` 관리자가 등록) |
| `created_at` | 시각 글자 | 아니오 | 가입한 시각 |
| `updated_at` | 시각 글자 | 아니오 | 고친 시각 |
| `deleted_at` | 시각 글자 | 예 | 삭제한 시각 |
| `can_update` | 참·거짓 | 아니오 | 로그인한 사람이 정보 고치기·새 비밀번호를 할 수 있는지 |
| `can_change_status` | 참·거짓 | 아니오 | 로그인한 사람이 켜고 끄기·삭제를 할 수 있는지 |
| `can_change_role` | 참·거짓 | 아니오 | 로그인한 사람이 역할을 바꿀 수 있는지 |

### MenuIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `code` | 글자 | 예 | 바꿀 메뉴 코드 |
| `name` | 글자(1~30자) | 예 | 메뉴 이름(1~30자) |
| `sort_order` | 정수(0~9999) | 예 | 메뉴 순서(작은 것이 앞) |
| `is_active` | 참·거짓 | 예 | 메뉴를 켤지 |

### MenuOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `code` | 글자 | 아니오 | 메뉴 코드 |
| `name` | 글자 | 아니오 | 메뉴 이름 |
| `path` | 글자 | 예 | 화면 주소(없는 메뉴는 null) |
| `area` | 글자 | 아니오 | 메뉴 구역(`USER` 사용자·`ADMIN` 관리자) |
| `sort_order` | 정수 | 아니오 | 메뉴 순서(작은 것이 앞) |
| `is_active` | 참·거짓 | 아니오 | 켜져 있는지 |
| `is_fixed` | 참·거짓 | 아니오 | 끌 수 없는 메뉴인지 |
| `in_nav` | 참·거짓 | 아니오 | 왼쪽 메뉴에 보이는지 |

### MyRequestOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 요청 번호 |
| `status` | 글자 | 아니오 | 요청 상태(`RECEIVED` 접수·`REVIEWING` 검토 중·`DONE` 완료·`HELD` 보류·`CANCELLED` 취소) |
| `result` | 글자 | 예 | 처리 결과(`NEED_COLLECT` 수거 필요·`NEED_CHECK` 현장 확인 필요·`ON_HOLD` 보류 중) |
| `reason` | 글자 | 아니오 | 요청 사유(사용자가 적음) |
| `handle_reason` | 글자 | 예 | 처리 사유(관리자가 적음) |
| `created_at` | 시각 글자 | 아니오 | 요청한 시각 |
| `handled_at` | 시각 글자 | 예 | 처리한 시각 |

### NewPasswordIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `new_password` | 글자(비밀번호, 12~128자) | 예 | 새 비밀번호 |
| `new_password_confirm` | 글자(비밀번호) | 예 | 새 비밀번호 확인(같아야 함) |

### NoResultOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `result_state` | 글자 `NO_RESULT` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |

### PasswordChangeIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `current_password` | 글자(비밀번호) | 예 | 지금 비밀번호 |
| `new_password` | 글자(비밀번호, 12~128자) | 예 | 새 비밀번호 |
| `new_password_confirm` | 글자(비밀번호) | 예 | 새 비밀번호 확인(같아야 함) |

### PeriodItem

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `start` | 시각 글자 | 아니오 | 기간 시작 |
| `end` | 시각 글자 | 아니오 | 기간 끝(이 시각은 넣지 않음) |
| `uploaded_at` | 시각 글자 | 아니오 | 그 기간의 결과를 올린 시각 |

### PeriodOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `start` | 시각 글자 | 아니오 | 기간 시작 |
| `end` | 시각 글자 | 아니오 | 기간 끝(이 시각은 넣지 않음) |

### PermissionCellOut

줄이 있는 칸만 준다. 없는 칸은 그 역할에 줄 수 없는 권한(–)이다.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `role` | 글자 | 아니오 | 역할(`SUPER` 최고관리자·`MIDDLE` 중간관리자·`GENERAL` 일반 관리자·`USER` 사용자) |
| `menu` | 글자 | 아니오 | 메뉴 코드 |
| `action` | 글자 | 아니오 | 기능(`ACCESS` 접근·`READ` 조회·`CREATE` 등록·`UPDATE` 수정·`DOWNLOAD` 다운로드·`APPLY` 파일 반영·`STATUS` 상태 변경) |
| `granted` | 참·거짓 | 아니오 | 켜져 있는지 |
| `can_change` | 참·거짓 | 아니오 | 로그인한 사람이 이 칸을 바꿀 수 있는지 |

### PermissionChangeIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `role` | 글자: `SUPER`·`MIDDLE`·`GENERAL`·`USER` | 예 | 역할(`SUPER` 최고관리자·`MIDDLE` 중간관리자·`GENERAL` 일반 관리자·`USER` 사용자) |
| `menu` | 글자 | 예 | 메뉴 코드 |
| `action` | 글자: `ACCESS`·`READ`·`CREATE`·`UPDATE`·`DOWNLOAD`·`APPLY`·`STATUS` | 예 | 기능(`ACCESS` 접근·`READ` 조회·`CREATE` 등록·`UPDATE` 수정·`DOWNLOAD` 다운로드·`APPLY` 파일 반영·`STATUS` 상태 변경) |
| `granted` | 참·거짓 | 예 | 켤지 |

### PermissionChangesIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `changes` | [PermissionChangeIn](#permissionchangein) 목록 | 예 | 바꿀 칸 목록 |

### PermissionLogOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 기록 번호 |
| `kind` | 글자 | 아니오 | 기록 종류(`PERMISSION` 권한·`DELEGATION` 위임·`MENU` 메뉴·`ROLE` 역할) |
| `target_role` | 글자 | 예 | 대상 역할(권한·위임) |
| `target_user_id` | 정수 | 예 | 대상 회원 번호 |
| `target_login_id` | 글자 | 예 | 대상 회원의 아이디 |
| `menu` | 글자 | 예 | 메뉴 코드 |
| `menu_name` | 글자 | 예 | 메뉴 이름 |
| `action` | 글자 | 예 | 기능(`ACCESS` 접근·`READ` 조회·`CREATE` 등록·`UPDATE` 수정·`DOWNLOAD` 다운로드·`APPLY` 파일 반영·`STATUS` 상태 변경) |
| `change_type` | 글자 | 아니오 | 바꾼 방법(GRANT 켬·REVOKE 끔/거둠·NAME 이름·SORT_ORDER 순서·`ACTIVE` 메뉴 켜고 끄기·CHANGE 역할 바꿈) |
| `before_value` | 글자 | 예 | 바꾸기 전 값 |
| `after_value` | 글자 | 예 | 바꾼 뒤 값 |
| `actor_id` | 정수 | 예 | 바꾼 사람의 회원 번호(서버 명령이면 `null`) |
| `actor_login_id` | 글자 | 예 | 바꾼 사람의 아이디(서버 명령이면 `null`) |
| `created_at` | 시각 글자 | 아니오 | 바꾼 시각 |

### PermissionTableOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `roles` | 글자 목록 | 아니오 | 역할(표의 열 순서) |
| `actions` | 글자 목록 | 아니오 | 그 메뉴에서 켜진 기능(`PermissionTableOut`에서는 권한 표의 기능 열 7개 `ACCESS`~`STATUS`) |
| `menus` | [MenuOut](#menuout) 목록 | 아니오 | 메뉴 |
| `cells` | [PermissionCellOut](#permissioncellout) 목록 | 아니오 | 역할 × 메뉴 × 기능 칸. 줄이 없는 짝은 줄 수 없는 권한 |

### PersonOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 회원 번호 |
| `login_id` | 글자 | 아니오 | 아이디(소문자) |
| `display_name` | 글자 | 아니오 | 이름 |

### PresetIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `name` | 글자(1~30자) | 예 | 조회 조건 이름(앞뒤 빈칸을 뺀 1~30자) |
| `q` | 글자(200자까지) | 아니오 | 찾는 글(수거함 ID·이름의 일부) |
| `zone_id` | 글자(50자까지) | 아니오 | 구역 ID(반영된 결과에 있어야 함) |
| `bin_type` | 글자(50자까지) | 아니오 | 수거함 유형(반영된 결과에 있어야 함) |
| `state` | 글자: `OVER`·`NORMAL`·`UNKNOWN` | 아니오 | 상태(`OVER` 초과·`NORMAL` 정상·`UNKNOWN` 미확인) |
| `sort` | 글자: `priority`·`bin_id`·`bin_name`·`zone`·`fill_pct`·`over_by`·`measured_at`·`last_collected_at` | 아니오 | 정렬 기준 |
| `order` | 글자: `asc`·`desc` | 아니오 | 정렬 방향(asc·desc) |

### PresetListOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `items` | [PresetOut](#presetout) 목록 | 아니오 | 목록의 줄 |

### PresetOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 조회 조건 번호 |
| `name` | 글자 | 아니오 | 조회 조건 이름 |
| `q` | 글자 | 예 | 찾는 글(수거함 ID·이름의 일부) |
| `zone_id` | 글자 | 예 | 구역 ID |
| `bin_type` | 글자 | 예 | 수거함 유형 |
| `state` | 글자 | 예 | 상태(`OVER` 초과·`NORMAL` 정상·`UNKNOWN` 미확인) |
| `sort` | 글자 | 예 | 정렬 기준 |
| `order` | 글자 | 예 | 정렬 방향(asc·desc) |
| `created_at` | 시각 글자 | 아니오 | 저장한 시각 |

### ProfileIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `display_name` | 글자(1~50자) | 예 | 이름 |
| `email` | 글자(이메일, 254자까지) | 예 | 이메일(소문자로 저장) |
| `phone` | 글자 | 예(빈 값 가능) | 전화번호(숫자만. 빈 값이면 없음) |

### ProfileOut

내 정보.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `login_id` | 글자 | 아니오 | 아이디(소문자) |
| `display_name` | 글자 | 아니오 | 이름 |
| `email` | 글자 | 예 | 이메일(소문자로 저장) |
| `phone` | 글자 | 예 | 전화번호(숫자만. 빈 값이면 없음) |
| `role` | 글자 | 아니오 | 역할(`SUPER` 최고관리자·`MIDDLE` 중간관리자·`GENERAL` 일반 관리자·`USER` 사용자) |
| `status` | 글자 | 아니오 | 계정 상태(`ACTIVE` 켜짐·`INACTIVE` 꺼짐·`DELETED` 삭제) |
| `join_route` | 글자 | 아니오 | 가입 경로(`SELF` 스스로 가입·`ADMIN` 관리자가 등록) |
| `created_at` | 시각 글자 | 아니오 | 가입한 시각 |

### QuestionOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 글자 | 아니오 | 질문 ID |
| `kind` | 글자: `MEANING`·`FILTER`·`NUMBER` | 아니오 | 질문 종류(`MEANING` 뜻·`FILTER` 필터·`NUMBER` 숫자) |
| `text` | 글자 | 아니오 | 질문 글 |

### QuestionsOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `questions` | [QuestionOut](#questionout) 목록 | 아니오 | 질문 목록 |

### QueueEditIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `assignee` | 글자(1~50자) | 예 | 담당자 |
| `due_date` | 시각 글자 | 예 | 예정일(`YYYY-MM-DD 00:00:00`) |

### QueueIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `bin_id` | 글자 | 예 | 수거함 ID |
| `period_start` | 시각 글자 | 예 | 화면에서 보고 있는 기간 시작(가장 최근 기간이어야 함) |
| `assignee` | 글자(1~50자) | 예 | 담당자 |
| `due_date` | 시각 글자 | 예 | 예정일(`YYYY-MM-DD 00:00:00`, 오늘부터) |

### QueueItemOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `id` | 정수 | 아니오 | 대기 번호 |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `period_start` | 시각 글자 | 아니오 | 담을 때의 기간 시작 |
| `assignee` | 글자 | 아니오 | 담당자 |
| `due_date` | 시각 글자 | 아니오 | 예정일(`YYYY-MM-DD 00:00:00`) |
| `status` | 글자: `WAITING`·`DONE` | 아니오 | 대기 상태(`WAITING` 대기·`DONE` 완료) |
| `overdue` | 참·거짓 | 아니오 | 예정일이 지난 대기인지 |
| `created_by` | [PersonOut](#personout) | 아니오 | 담은 사람 |
| `created_at` | 시각 글자 | 아니오 | 담은 시각 |
| `updated_by` | [PersonOut](#personout) | 예 | 담은 뒤 고치거나 완료한 사람 |
| `updated_at` | 시각 글자 | 아니오 | 고친 시각 |
| `done_by` | [PersonOut](#personout) | 예 | 완료한 사람 |
| `done_at` | 시각 글자 | 예 | 완료한 시각 |

### RawBinOut

`master.csv` 한 줄. 원문의 칸 이름과 순서 + 파일, 줄 번호, 넣은 시각, 적재일.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `bin_name` | 글자 | 아니오 | 수거함 이름 |
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `bin_type` | 글자 | 아니오 | 수거함 유형 |
| `threshold_pct` | 소수 글자 | 아니오 | 경보 기준(%) |
| `file_id` | 정수 | 아니오 | 원본 파일 번호(`raw_files`) |
| `row_no` | 정수 | 아니오 | 파일의 줄 번호 |
| `loaded_at` | 시각 글자 | 아니오 | 넣은 시각(다시 넣으면 바뀜) |
| `first_loaded_at` | 시각 글자 | 아니오 | 원본 파일을 처음 넣은 시각(적재일) |

### RawCollectionOut

`collections.csv` 한 줄.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `collection_id` | 글자 | 아니오 | 수거 ID |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `collected_at` | 시각 글자 | 아니오 | 수거 완료 시각 |
| `file_id` | 정수 | 아니오 | 원본 파일 번호(`raw_files`) |
| `row_no` | 정수 | 아니오 | 파일의 줄 번호 |
| `loaded_at` | 시각 글자 | 아니오 | 넣은 시각(다시 넣으면 바뀜) |

### RawMeasurementOut

`measurements.csv` 한 줄.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `measurement_id` | 글자 | 아니오 | 측정 ID |
| `bin_id` | 글자 | 아니오 | 수거함 ID |
| `measured_at` | 시각 글자 | 아니오 | 측정 시각 |
| `fill_pct` | 소수 글자 | 아니오 | 적재율(%) |
| `file_id` | 정수 | 아니오 | 원본 파일 번호(`raw_files`) |
| `row_no` | 정수 | 아니오 | 파일의 줄 번호 |
| `loaded_at` | 시각 글자 | 아니오 | 넣은 시각(다시 넣으면 바뀜) |

### RoleIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `role` | 글자: `SUPER`·`MIDDLE`·`GENERAL`·`USER` | 예 | 바꿀 역할(`MIDDLE`·`GENERAL`·`USER`) |

### SignupIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `login_id` | 글자(4~20자) | 예 | 아이디(소문자) |
| `display_name` | 글자(1~50자) | 예 | 이름 |
| `email` | 글자(이메일, 254자까지) | 예 | 이메일(소문자로 저장) |
| `phone` | 글자 | 아니오 | 전화번호(숫자만. 빈 값이면 없음) |
| `password` | 글자(비밀번호, 12~128자) | 예 | 비밀번호 |
| `password_confirm` | 글자(비밀번호) | 예 | 비밀번호 확인(같아야 함) |

### SignupOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `login_id` | 글자 | 아니오 | 아이디(소문자) |

### SnapshotOut

수거함 하나의 최신 상태 값. 요청할 때 값과 지금 값이 같은 모양이다.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `period` | [PeriodOut](#periodout) | 아니오 | 값을 읽은 기간 |
| `state` | 글자: `OVER`·`NORMAL`·`UNKNOWN` | 아니오 | 상태(`OVER` 초과·`NORMAL` 정상·`UNKNOWN` 미확인) |
| `measured_at` | 시각 글자 | 예 | 측정 시각. 미확인이면 `null` |
| `fill_pct` | 소수 글자 | 예 | 적재율(%) |
| `threshold_pct` | 소수 글자 | 아니오 | 경보 기준(%) |

### StatesOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `over` | 정수 | 아니오 | 초과 수거함 수 |
| `normal` | 정수 | 아니오 | 정상 수거함 수 |
| `unknown` | 정수 | 아니오 | 미확인 수거함 수 |
| `total` | 정수 | 아니오 | 전체 수거함 수 |

### StatusIn

| 칸 | 자료형 | 필수 | 뜻 |
|---|---|---|---|
| `active` | 참·거짓 | 예 | 참이면 켜고, 거짓이면 끈다 |

### TrendOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `result_state` | 글자 `OK` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `bin` | [BinRef](#binref) | 아니오 | 고른 수거함 |
| `threshold_pct` | 소수 글자 | 아니오 | 그 수거함의 경보 기준(%) |
| `points` | [HourPointOut](#hourpointout) 목록 | 아니오 | 기간의 시간대 12개 |

### UploadOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `file_id` | 정수 | 아니오 | 결과 파일 번호(올린 순서) |
| `kind` | 글자: `bin_latest`·`bin_hourly` | 아니오 | 결과 종류(`bin_latest` 최신 상태·`bin_hourly` 시간대 집계) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `row_count` | 정수 | 아니오 | 데이터 줄 수 |
| `preview` | 객체 목록 | 아니오 | 앞 10줄 미리보기(원문 칸 이름 그대로, 반올림하지 않음) |
| `warnings` | [Warnings](#warnings) | 아니오 | 알림(오류는 아님) |
| `bundle_status` | 글자: `WAITING`·`READY`·`ERROR`·`CANCELLED`·`APPLIED`·`STALE` | 아니오 | 파일을 올린 뒤의 묶음 상태 |
| `missing_kinds` | 글자: `bin_latest`·`bin_hourly` 목록 | 아니오 | 아직 올리지 않은 종류 |

### Warnings

알리기만 한다(Q-35). 최신 상태 파일은 `missing_bins`, 시간대 파일은 `missing_hour_rows`.

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `missing_bins` | 글자 목록 | 아니오 | 최신 상태 파일에 빠진 수거함 ID(알림만) |
| `missing_hour_rows` | 정수 | 예 | 시간대 파일에 빠진 줄 수(120 × 12 − 줄 수, 알림만) |

### ZoneCountOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |
| `over_count` | 정수 | 아니오 | 초과 건수(기준 초과 관측 수) |
| `measurement_count` | 정수 | 아니오 | 유효 관측 건수 |
| `over_rate` | 소수 글자 | 예 | 초과 비율(%) = 초과 건수 ÷ 유효 관측 × 100. 유효 관측이 0이면 null |

### ZoneDetailOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `over_count` | 정수 | 아니오 | 초과 건수(기준 초과 관측 수) |
| `measurement_count` | 정수 | 아니오 | 유효 관측 건수 |
| `over_rate` | 소수 글자 | 예 | 초과 비율(%) = 초과 건수 ÷ 유효 관측 × 100. 유효 관측이 0이면 null |
| `result_state` | 글자 `OK` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `zone_id` | 글자 | 아니오 | 구역 ID(`all`이면 all) |
| `zone_name` | 글자 | 예 | 구역 이름(`all`이면 null) |
| `bins` | [BinLineOut](#binlineout) 목록 | 아니오 | 그 구역의 수거함(수거 순서대로) |

### ZoneRef

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `zone_id` | 글자 | 아니오 | 구역 ID |
| `zone_name` | 글자 | 아니오 | 구역 이름 |

### ZonesOut

| 칸 | 자료형 | null 가능 | 뜻 |
|---|---|---|---|
| `result_state` | 글자 `OK` | 아니오 | 결과가 있으면 `OK`(`NoResultOut`에서는 늘 `NO_RESULT`) |
| `period` | [PeriodOut](#periodout) | 아니오 | 기간 |
| `uploaded_at` | 시각 글자 | 아니오 | 올린 시각 |
| `zones` | [ZoneRef](#zoneref) 목록 | 아니오 | 구역 목록 |

## 부록 B. 오류 코드

코드: `backend/app/core/error_codes.py`. 문구의 `{이름}`은 상황에 맞게 채운다. 상태가 “명령”인 것은 서버 명령에서만 쓴다.

| 코드 | 상태 | 문구 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 입력한 값을 확인해 주세요 |
| `INVALID_DATETIME` | 400 | YYYY-MM-DD HH:mm:ss 형식으로 입력하세요. |
| `INVALID_PERIOD` | 400 | 시작은 끝보다 빨라야 합니다 |
| `INVALID_FILTER` | 400 | 조회 조건을 확인해 주세요: {item} |
| `NOT_FOUND` | 404 | 대상을 찾을 수 없습니다 |
| `INTERNAL_ERROR` | 500 | 데이터를 불러오지 못했습니다 |
| `DUPLICATE_LOGIN_ID` | 409 | 이미 쓰는 아이디입니다 |
| `DUPLICATE_EMAIL` | 409 | 이미 쓰는 이메일입니다 |
| `LOGIN_FAILED` | 401 | 아이디 또는 비밀번호가 맞지 않습니다 |
| `LOGIN_LOCKED` | 429 | 로그인이 잠겼습니다. {remaining} 뒤 다시 시도하세요 |
| `UNAUTHENTICATED` | 401 | 다시 로그인해 주세요 |
| `CSRF_INVALID` | 403 | 요청을 확인할 수 없습니다. 새로고침 후 다시 시도하세요 |
| `ORIGIN_NOT_ALLOWED` | 403 | 허용되지 않은 접속입니다 |
| `FORBIDDEN` | 403 | 권한이 없습니다 |
| `CURRENT_PASSWORD_MISMATCH` | 400 | 현재 비밀번호가 맞지 않습니다 |
| `LAST_SUPER_ADMIN` | 409 | 최고관리자는 한 명 이상 있어야 합니다 |
| `MENU_REQUIRED` | 409 | 이 메뉴는 끌 수 없습니다 |
| `FILE_TYPE` | 400 | xlsx 파일만 올릴 수 있습니다 |
| `FILE_READ` | 400 | 파일을 읽을 수 없습니다 |
| `FILE_TOO_LARGE` | 400 | 10MB 이하 파일만 올릴 수 있습니다 |
| `ROW_LIMIT` | 400 | 데이터 행은 10,000줄까지입니다 |
| `PIN_MISMATCH` | 400 | 고른 Pin과 파일의 종류가 다릅니다 |
| `SHEET_MISSING` | 400 | result 시트가 없습니다 |
| `HEADER_MISSING` | 400 | 필요한 열이 없습니다: {columns} |
| `EMPTY_FILE` | 400 | 데이터 행이 없습니다 |
| `ROW_INVALID` | 400 | {row}행 {column}: {reason} |
| `UNKNOWN_BIN` | 400 | {row}행 {column}: 등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요 |
| `HOUR_INVALID` | 400 | {row}행: 시간대가 올바르지 않습니다 |
| `PERIOD_INVALID` | 400 | {row}행: 기간이 올바르지 않습니다 |
| `PERIOD_LENGTH` | 400 | 기간은 12시간이어야 합니다 |
| `PERIOD_MISMATCH` | 400 | 두 파일의 기간이 다릅니다 |
| `FILE_CONFLICT` | 400 | 두 파일의 내용이 다릅니다: {detail} |
| `MASTER_EMPTY` | 409 | 원본을 먼저 넣어 주세요 |
| `BUNDLE_INCOMPLETE` | 409 | 두 파일이 모두 필요합니다 |
| `BUNDLE_EXPIRED` | 404 | 올리던 파일이 없어졌습니다. 다시 올려 주세요 |
| `STALE_UPLOAD` | 409 | 더 최신 파일이 이미 반영되었습니다 |
| `SAME_PERIOD` | 400 | 서로 다른 기간을 골라 주세요 |
| `REASON_REQUIRED` | 400 | 사유를 입력하세요 |
| `RESULT_REQUIRED` | 400 | 처리 결과를 골라 주세요 |
| `RESULT_MISMATCH` | 400 | 이 상태에서는 고를 수 없는 처리 결과입니다 |
| `VERSION_CONFLICT` | 409 | 다른 사람이 먼저 바꿨습니다 |
| `STATUS_NOT_ALLOWED` | 409 | 지금 상태에서는 바꿀 수 없습니다 |
| `DUPLICATE_REQUEST` | 409 | 이미 처리 중인 요청이 있습니다 |
| `DUPLICATE_QUEUE` | 409 | 이미 대기 목록에 있습니다 |
| `NEWER_RESULT` | 409 | 더 새로운 결과가 있습니다. 다시 확인해 주세요 |
| `PRESET_LIMIT` | 409 | 10개까지 저장할 수 있습니다 |
| `DUPLICATE_PRESET` | 409 | 이미 있는 이름입니다 |
| `IMPORT_INVALID` | 명령 | {file} {row}행: {reason} |
| `ALREADY_IMPORTED` | 명령 | 이미 넣었습니다: {file} {first_loaded_at} |
| `IMPORT_CHANGED` | 명령 | 처음 넣은 것과 내용이 다릅니다: {file}. 아무것도 바꾸지 않았습니다. |

`PERIOD_MISMATCH`는 위 문구 끝에 어느 줄인지를 붙여 준다: `두 파일의 기간이 다릅니다 (다른 파일 이름 {row}행 {column})`(`backend/app/services/result_excel.py`).

화면만 쓰는 `NETWORK`(서버에 연결할 수 없음)와 `RESULT_UNKNOWN`은 서버가 주지 않으므로 여기에 없다.

### 상황별 문구

같은 코드라도 상황에 따라 위 표와 다른 문구를 준다. 이름은 `error_codes.py`의 상수 이름이다. 문구의 `{n}`·`{row}`·`{column}`은 채울 자리다.

| 이름 | 코드 | 상태 | 언제 | 문구 |
|---|---|---|---|---|
| `MSG_NOT_FOUND_RELOAD` | `NOT_FOUND` | 404 | 회원 관리, 권한 위임(받을 회원·위임), 점검 요청 처리(관리자), 대기 목록에서 고른 대상이 없을 때(지운 것 포함) | 대상을 찾을 수 없습니다. 목록을 다시 불러옵니다 |
| `MSG_SAVE_FAILED` | `INTERNAL_ERROR` | 500 | 저장 요청(`GET`·`HEAD`가 아닌 요청)이 서버 오류로 실패했을 때. 로그인·로그아웃은 빼고 | 저장하지 못했습니다. 잠시 후 다시 시도하세요 |
| `MSG_LOGIN_SERVER_ERROR` | `INTERNAL_ERROR` | 500 | `POST /api/auth/login`이 서버 오류로 실패했을 때(Q-116) | 로그인하지 못했습니다. 잠시 후 다시 시도하세요 |
| `MSG_LOGOUT_SERVER_ERROR` | `INTERNAL_ERROR` | 500 | `POST /api/auth/logout`이 서버 오류로 실패했을 때(Q-116) | 로그아웃하지 못했습니다. 잠시 후 다시 시도하세요 |
| `MSG_MISSING` | `VALIDATION_ERROR` | 400 | 필수 칸이 없거나 비었을 때(Q-113) | 필수 항목입니다 |
| `MSG_NOT_ALLOWED_FIELD` | `VALIDATION_ERROR` | 400 | 정하지 않은 칸을 보냈을 때(Q-114). 챗봇에 `question_id`와 `text`를 함께 보냈을 때 | 보낼 수 없는 항목입니다 |
| `MSG_TOO_SHORT` | `VALIDATION_ERROR` | 400 | 글자가 정한 길이보다 짧을 때. `{n}`은 가장 짧은 길이 | {n}자 이상 입력하세요 |
| `MSG_TOO_LONG` | `VALIDATION_ERROR` | 400 | 글자가 정한 길이보다 길 때. `{n}`은 가장 긴 길이 | {n}자까지 쓸 수 있습니다 |
| `MSG_CANCEL_NOT_ALLOWED` | `STATUS_NOT_ALLOWED` | 409 | 사용자가 점검 요청을 취소하는데 상태가 접수(`RECEIVED`)가 아닐 때 | 지금 상태에서는 취소할 수 없습니다 |
| `MSG_HANDLE_REASON_REQUIRED` | `REASON_REQUIRED` | 400 | 관리자가 점검 요청을 완료·보류로 바꾸는데 사유가 없거나 비었을 때 | 완료나 보류로 바꾸려면 사유를 입력하세요 |
| `MSG_VALUES_MISMATCH` | `ROW_INVALID` | 400 | 결과 파일 줄의 값끼리 맞지 않을 때(`ROW_INVALID` 문구에 이유 `MSG_MISMATCH`를 넣은 것) | {row}행 {column}: 값이 서로 맞지 않습니다 |
| `MSG_AVG_MISMATCH` | `ROW_INVALID` | 400 | 결과 파일 줄의 `avg_fill_pct`가 측정 건수와 맞지 않을 때(`ROW_INVALID` 문구에 이유 `MSG_AVG`를 넣은 것) | {row}행 avg_fill_pct: 측정 건수와 맞지 않습니다 |
| `MSG_ID_NOT_TEXT` | `ROW_INVALID` | 400 | 결과 파일 줄의 ID 칸이 글자가 아닐 때(`ROW_INVALID` 문구에 이유 `MSG_ID_REASON`을 넣은 것) | {row}행 {column}: ID는 텍스트로 다시 가져오세요 |
| `MSG_MENU_INVALID` | `VALIDATION_ERROR` | 400 | 메뉴 이름이 비었거나 메뉴 순서가 정한 범위의 정수가 아닐 때 | 메뉴 이름과 순서를 확인해 주세요 |
| `MSG_REASON_TOO_LONG` | `VALIDATION_ERROR` | 400 | 점검 요청·처리의 사유가 500자를 넘을 때 | 사유는 500자까지 쓸 수 있습니다 |
| `MSG_PRESET_NAME` | `VALIDATION_ERROR` | 400 | 저장한 조회 조건의 이름이 앞뒤 빈칸을 빼고 1~30자가 아닐 때 | 이름은 1~30자로 쓰세요 |
| `MSG_QUEUE_ONLY_OVER` | `VALIDATION_ERROR` | 400 | 대기 목록에 담으려는 수거함이 초과(`OVER`)가 아닐 때(Q-109) | 초과 상태인 수거함만 담을 수 있습니다 |
| `MSG_PASSWORD_LENGTH` | `VALIDATION_ERROR` | 400 | 비밀번호가 12~128자가 아닐 때. 서버 명령은 `비밀번호: ` 뒤에 이 문구 | 비밀번호는 12~128자로 입력하세요 |
| `MSG_PASSWORD_CONFIRM` | `VALIDATION_ERROR` | 400 | 비밀번호 확인 칸이 비밀번호와 다를 때. 서버 명령은 `비밀번호 확인: ` 뒤에 이 문구 | 확인값이 다릅니다 |
| `MSG_DUE_DATE` | `VALIDATION_ERROR` | 400 | 대기 줄의 예정일이 오늘(한국시간)보다 앞일 때. 고칠 때는 예정일을 바꿀 때만 본다(Q-171) | 예정일은 오늘부터 고를 수 있습니다 |

### 결과 파일 줄 오류의 이유

`ROW_INVALID`의 문구 `{row}행 {column}: {reason}`에서 `{reason}`에 들어가는 글이다(`backend/app/services/result_excel.py`). 오류 줄 CSV(`GET /api/admin/results/files/{file_id}/errors.csv`)의 `reason` 칸에도 같은 글이 들어간다. `UNKNOWN_BIN`·`HOUR_INVALID`·`PERIOD_INVALID`는 이유가 위 표의 문구 끝과 같다.

| 이름 | 이유 |
|---|---|
| `MSG_REQUIRED` | 필수값이 비었습니다 |
| `MSG_NOT_TEXT` | 글자여야 합니다 |
| `MSG_SPACES` | 앞뒤에 빈칸이 있습니다 |
| `MSG_NOT_NUMBER` | 숫자가 아닙니다 |
| `MSG_RANGE` | 0~100이 아닙니다 |
| `MSG_PLACES` | 소수 여덟 자리를 넘습니다 |
| `MSG_NOT_COUNT` | 0 이상의 정수가 아닙니다 |
| `MSG_NOT_FLAG` | 0이나 1이 아닙니다 |
| `MSG_NOT_TIME` | YYYY-MM-DD HH:mm:ss 형식이 아닙니다 |
| `MSG_DUPLICATE_KEY` | 결과 키가 겹칩니다 |
| `MSG_MISMATCH` | 값이 서로 맞지 않습니다 |
| `MSG_AVG` | 측정 건수와 맞지 않습니다 |
| `MSG_TIME_ORDER` | 측정 시각은 최근 수거 뒤, 기간 끝 전이어야 합니다 |
| `MSG_ID_REASON` | ID는 텍스트로 다시 가져오세요 |

## 부록 C. 서버 명령

웹 주소가 아니라 서버 컴퓨터에서 실행하는 명령이다(설계.md 4.8절). `backend` 폴더에서 `.venv/bin/python -m app.cli <명령>`.
환경 변수를 주지 않으면 명령이 물어본다(비밀번호는 화면에 보이지 않음). 이 값들은 `.env`에서 읽지 않는다.
“하는 일”은 명령 도움말(`--help`)의 글 그대로다.

| 명령 | 받는 것 | 환경 변수 | 하는 일 |
|---|---|---|---|
| `init-superadmin` | – | `SUPERADMIN_LOGIN_ID`, `SUPERADMIN_PASSWORD` | 첫 최고관리자를 만듭니다. 이미 있으면 아무것도 하지 않습니다. |
| `add-superadmin` | – | `SUPERADMIN_LOGIN_ID`, `SUPERADMIN_PASSWORD` | 최고관리자 계정을 새로 더합니다. 아이디와 비밀번호는 환경 변수나 입력으로 받습니다. |
| `disable-superadmin` | `<아이디>` | – | 최고관리자를 끕니다. 마지막 한 명은 끌 수 없습니다. |
| `enable-superadmin` | `<아이디>` | – | 꺼진 최고관리자를 다시 켭니다. 지운 회원은 되돌리지 않습니다. |
| `demote-superadmin` | `<아이디>`, `<역할>`(`MIDDLE`·`GENERAL`·`USER`) | – | 최고관리자의 역할을 낮춥니다. 마지막 한 명은 낮출 수 없습니다. |
| `set-superadmin-password` | `<아이디>` | `SUPERADMIN_PASSWORD` | 최고관리자의 비밀번호를 정하고 그 로그인을 모두 끝냅니다. |
| `create-test-accounts` | – | `TEST_ACCOUNT_PASSWORD` | 네 역할의 시험 계정을 만듭니다. 이미 있으면 그대로 둡니다. |
| `load-raw` | `<폴더>`(CSV 3개) | – | 원본 CSV 3개를 넣습니다. 이미 있으면 아무것도 하지 않습니다. |
| `reload-raw` | `<폴더>`(CSV 3개) | – | 원본을 지우고 다시 넣습니다. 처음 넣은 날은 그대로입니다. |
| `cleanup` | – | – | 24시간 지난 결과 묶음과 못 지운 Excel을 지웁니다. |

- 순서: `init-superadmin`을 먼저, `create-test-accounts`를 나중에 실행한다. 거꾸로 하면 시험 최고관리자가 있어 첫 최고관리자가 만들어지지 않는다.
- `load-raw`: 파일 모양이 잘못되면 `IMPORT_INVALID`로 멈추고 아무것도 넣지 않는다(Q-133). 잘못된 줄은 `raw_load_errors`에 남기고 나머지를 넣는다(Q-130~132). 이미 넣었으면 `ALREADY_IMPORTED`.
- `reload-raw`: 내용이 처음과 다르면(SHA-256) `IMPORT_CHANGED`로 멈춘다(Q-134). 넣은 원본이 없으면 멈춘다(Q-135).
- 실패하면 `코드: 문구`를 오류 출력에 쓰고 1로 끝난다. 그 밖의 오류는 `backend/logs/app.log`에 남긴다.
