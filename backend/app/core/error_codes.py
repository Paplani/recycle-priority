"""오류 코드, HTTP 상태, 사용자 문구. `요구사항.md` 6절과 같아야 한다(시험이 견준다).

문구의 {이름}은 쓸 때 채운다. 화면만 쓰는 NETWORK와 RESULT_UNKNOWN은 여기에 없다.
문구 끝의 “(현재 상태)”, “(문의 번호)”는 응답의 `current`, `trace_id`로 따로 준다.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class ErrorSpec:
    status: int | None  # 서버 명령에서만 쓰는 것은 None
    message: str


ERRORS: dict[str, ErrorSpec] = {
    # 공통
    "VALIDATION_ERROR": ErrorSpec(400, "입력한 값을 확인해 주세요"),
    "INVALID_DATETIME": ErrorSpec(400, "YYYY-MM-DD HH:mm:ss 형식으로 입력하세요."),
    "INVALID_PERIOD": ErrorSpec(400, "시작은 끝보다 빨라야 합니다"),
    "INVALID_FILTER": ErrorSpec(400, "조회 조건을 확인해 주세요: {item}"),
    "NOT_FOUND": ErrorSpec(404, "대상을 찾을 수 없습니다"),
    "INTERNAL_ERROR": ErrorSpec(500, "데이터를 불러오지 못했습니다"),
    # 로그인과 회원
    "DUPLICATE_LOGIN_ID": ErrorSpec(409, "이미 쓰는 아이디입니다"),
    "DUPLICATE_EMAIL": ErrorSpec(409, "이미 쓰는 이메일입니다"),
    "LOGIN_FAILED": ErrorSpec(401, "아이디 또는 비밀번호가 맞지 않습니다"),
    "LOGIN_LOCKED": ErrorSpec(429, "로그인이 잠겼습니다. {remaining} 뒤 다시 시도하세요"),
    "UNAUTHENTICATED": ErrorSpec(401, "다시 로그인해 주세요"),
    "CSRF_INVALID": ErrorSpec(
        403,
        "보안 확인이 끝나 저장하지 못했습니다. 새로고침한 뒤 다시 저장해 주세요. 새로고침하면 쓴 내용은 지워집니다.",
    ),  # Q-204, 끝 문장 Q-218
    "ORIGIN_NOT_ALLOWED": ErrorSpec(403, "허용되지 않은 접속입니다"),
    "FORBIDDEN": ErrorSpec(403, "권한이 없습니다"),
    "CURRENT_PASSWORD_MISMATCH": ErrorSpec(400, "현재 비밀번호가 맞지 않습니다"),
    "LAST_SUPER_ADMIN": ErrorSpec(409, "최고관리자는 한 명 이상 있어야 합니다"),
    "MENU_REQUIRED": ErrorSpec(409, "이 메뉴는 끌 수 없습니다"),
    # 결과 올리기
    "FILE_TYPE": ErrorSpec(400, "xlsx 파일만 올릴 수 있습니다"),
    "FILE_READ": ErrorSpec(400, "파일을 읽을 수 없습니다. Excel이나 Numbers에서 xlsx로 다시 저장해 올려 주세요"),  # Q-229
    "FILE_TOO_LARGE": ErrorSpec(400, "10MB 이하 파일만 올릴 수 있습니다"),
    "ROW_LIMIT": ErrorSpec(400, "데이터 행은 10,000줄까지입니다"),  # Q-177
    "PIN_MISMATCH": ErrorSpec(400, "고른 결과 종류와 Pin이 맞지 않습니다"),  # Q-208
    "KIND_MISMATCH": ErrorSpec(400, "고른 결과 종류와 다른 파일입니다({kind} 파일로 보입니다)"),  # Q-208
    "SHEET_MISSING": ErrorSpec(400, "result 시트가 없습니다"),
    "HEADER_MISSING": ErrorSpec(400, "필요한 열이 없습니다: {columns}"),
    "EMPTY_FILE": ErrorSpec(400, "데이터 행이 없습니다"),
    "ROW_INVALID": ErrorSpec(400, "{row}행 {column}: {reason}"),
    "UNKNOWN_BIN": ErrorSpec(400, "{row}행 {column}: 등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요"),  # Q-183
    # 기간 밖. 정시가 아닌 것은 MSG_HOUR_NOT_ON_HOUR. 둘 다 어기면 이 문구 하나(Q-229)
    "HOUR_INVALID": ErrorSpec(400, "{row}행: 시간대가 기간 밖입니다"),
    "PERIOD_INVALID": ErrorSpec(400, "{row}행: 기간이 올바르지 않습니다"),
    "PERIOD_LENGTH": ErrorSpec(400, "기간은 12시간이어야 합니다"),
    "PERIOD_MISMATCH": ErrorSpec(400, "두 파일의 기간이 다릅니다"),
    "FILE_CONFLICT": ErrorSpec(400, "두 파일의 내용이 다릅니다: {detail}"),
    "MASTER_EMPTY": ErrorSpec(409, "원본을 먼저 넣어 주세요"),
    "BUNDLE_INCOMPLETE": ErrorSpec(409, "두 파일이 모두 필요합니다"),
    "BUNDLE_EXPIRED": ErrorSpec(404, "올리던 파일이 없어졌습니다. 다시 올려 주세요"),
    "BUNDLE_REPLACED": ErrorSpec(
        404, "다른 창에서 결과 화면을 열어 이 창의 파일이 버려졌습니다. 다시 올려 주세요"
    ),  # Q-207
    "STALE_UPLOAD": ErrorSpec(409, "다른 관리자가 이 기간을 먼저 반영해, 올린 파일은 버렸습니다."),  # Q-207
    # 조회
    "SAME_PERIOD": ErrorSpec(400, "서로 다른 기간을 골라 주세요"),
    # CSV 받기. 목록을 본 뒤 같은 기간이 다른 내용으로 다시 반영됨(Q-250, Q-252)
    "RESULT_CHANGED": ErrorSpec(409, "결과가 다시 반영되었습니다. 목록을 다시 불러온 뒤 받아 주세요"),
    # 점검, 대기, 조회 조건
    "REASON_REQUIRED": ErrorSpec(400, "사유를 입력하세요"),
    "RESULT_REQUIRED": ErrorSpec(400, "처리 결과를 골라 주세요"),
    "RESULT_MISMATCH": ErrorSpec(400, "이 상태에서는 고를 수 없는 처리 결과입니다"),
    "VERSION_CONFLICT": ErrorSpec(409, "다른 사람이 먼저 바꿨습니다"),  # Q-169
    "STATUS_NOT_ALLOWED": ErrorSpec(409, "지금 상태에서는 바꿀 수 없습니다"),
    "DUPLICATE_REQUEST": ErrorSpec(409, "이미 처리 중인 요청이 있습니다"),
    "DUPLICATE_QUEUE": ErrorSpec(409, "이미 대기 목록에 있습니다"),
    "NEWER_RESULT": ErrorSpec(409, "더 새로운 결과가 있습니다. 다시 확인해 주세요"),
    "PRESET_LIMIT": ErrorSpec(409, "10개까지 저장할 수 있습니다"),
    "DUPLICATE_PRESET": ErrorSpec(409, "이미 있는 이름입니다"),
    # 서버 명령
    "IMPORT_INVALID": ErrorSpec(None, "{file} {row}행: {reason}"),
    "ALREADY_IMPORTED": ErrorSpec(None, "이미 넣었습니다: {file} {first_loaded_at}"),
    "IMPORT_CHANGED": ErrorSpec(None, "처음 넣은 것과 내용이 다릅니다: {file}. 아무것도 바꾸지 않았습니다."),
}

# 같은 코드인데 상황에 따라 다른 문구
MSG_NOT_FOUND_RELOAD = "대상을 찾을 수 없습니다. 목록을 다시 불러옵니다"
MSG_MEMBER_DELETED = "삭제된 회원입니다. 목록을 다시 불러옵니다."  # Q-205. status=DELETED인 회원만
# 로그인을 이어서 4번 틀림(다음 한 번이면 잠김, Q-204). 1~3번째는 LOGIN_FAILED의 문구
MSG_LOGIN_FAILED_LAST = "아이디 또는 비밀번호가 맞지 않습니다. 한 번 더 틀리면 10분 동안 잠깁니다."
MSG_SAVE_FAILED = "저장하지 못했습니다. 잠시 후 다시 시도하세요"
MSG_LOGIN_SERVER_ERROR = "로그인하지 못했습니다. 잠시 후 다시 시도하세요"
MSG_LOGOUT_SERVER_ERROR = "로그아웃하지 못했습니다. 잠시 후 다시 시도하세요"
# 칸마다 정한 문구가 없을 때(Q-113). 나머지 하나는 VALIDATION_ERROR의 문구다.
MSG_MISSING = "필수 항목입니다"
MSG_NOT_ALLOWED_FIELD = "보낼 수 없는 항목입니다"
MSG_TOO_SHORT = "{n}자 이상 입력하세요"
MSG_TOO_LONG = "{n}자까지 쓸 수 있습니다"
MSG_CANCEL_NOT_ALLOWED = "지금 상태에서는 취소할 수 없습니다"
MSG_HANDLE_REASON_REQUIRED = "완료나 보류로 바꾸려면 사유를 입력하세요"
MSG_VALUES_MISMATCH = "{row}행 {column}: 값이 서로 맞지 않습니다"
# 최신 상태 줄에서 세 칸 가운데 일부만 빔(Q-227). 열은 첫 빈 칸
MSG_TOGETHER = "{row}행 {column}: 측정 시각·적재율·초과 여부는 함께 채우거나 함께 비워야 합니다"
# 결과 키가 겹침(Q-229). {first}는 같은 키가 처음 나온 줄
MSG_DUPLICATE_KEY = "{row}행 {column}: 결과 키가 겹칩니다({first}행과 같음)"
MSG_HOUR_NOT_ON_HOUR = "{row}행: 시간대는 정시여야 합니다"  # Q-229
MSG_AVG_MISMATCH = "{row}행 avg_fill_pct: 측정 건수와 맞지 않습니다"
MSG_ID_NOT_TEXT = "{row}행 {column}: ID는 텍스트로 다시 가져오세요"
# 메뉴 탭의 칸별 문구(Q-210)
MSG_MENU_NAME = "이름을 쓰세요"
MSG_MENU_ORDER_NUMBER = "순서는 숫자로 쓰세요"
MSG_MENU_ORDER_RANGE = "순서는 0~9999 사이로 쓰세요"
MSG_REASON_TOO_LONG = "사유는 500자까지 쓸 수 있습니다"
MSG_PRESET_NAME = "이름은 1~30자로 쓰세요"
MSG_QUEUE_ONLY_OVER = "초과 상태인 수거함만 담을 수 있습니다"
MSG_PASSWORD_LENGTH = "비밀번호는 12~128자로 입력하세요"
MSG_PASSWORD_CONFIRM = "확인값이 다릅니다"
MSG_EMAIL_FORMAT = "이메일 형식이 올바르지 않습니다"  # Q-190
MSG_PHONE_FORMAT = "숫자 10~11자리로 입력하세요"  # Q-190. 짧음·김·숫자 아님 모두
MSG_DUE_DATE = "예정일은 오늘부터 고를 수 있습니다"
# PERIOD_INVALID의 줄 문구(Q-208). 그 밖은 PERIOD_INVALID의 문구
MSG_PERIOD_EMPTY = "{row}행: 기간이 비었습니다"
MSG_PERIOD_DIFFERENT = "{row}행: 다른 줄과 기간이 다릅니다"
