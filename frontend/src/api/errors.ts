import { MESSAGES } from './messages.ts'

/** 오류 목록의 하나. 파일의 줄이면 row가 있고, 입력 칸이면 없다 (설계 4.1절). */
export interface ErrorItem {
  row?: number
  field?: string
  message: string
  /** FILE_CONFLICT의 줄만: 수거함과 두 파일의 값(설계 3.3절 검사 8, 2026-12-09 Q-208). 행은 없다. */
  bin_id?: string
  latest_value?: string
  hourly_value?: string
}

/** 파일의 줄 오류인지(입력 칸이 아님). 행이 있거나, 행이 없는 FILE_CONFLICT 줄(수거함이 있음)이다(Q-208). */
export function isRowItem(item: ErrorItem): boolean {
  return item.row !== undefined || item.bin_id !== undefined
}

/** 서버가 주는 오류 모양 (설계 4.1절) */
interface ErrorBody {
  code?: string
  message?: string
  field?: string
  row?: number
  trace_id?: string
  errors?: ErrorItem[]
  error_count?: number
  current?: unknown
  retry_after_seconds?: number
  /** 줄 오류면 오류 줄 CSV를 받을 파일 (설계 4.6절) */
  file_id?: number
}

/**
 * 서버 부르기가 실패하면 늘 이 오류 하나로 온다.
 * 서버의 답을 받지 못했으면 status가 0이고 code는 NETWORK나 RESULT_UNKNOWN이다.
 */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly field?: string
  readonly row?: number
  readonly traceId?: string
  readonly errors?: ErrorItem[]
  readonly errorCount?: number
  readonly current?: unknown
  readonly retryAfterSeconds?: number
  readonly fileId?: number

  constructor(status: number, code: string, body: ErrorBody & { message: string }) {
    super(body.message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.field = body.field
    this.row = body.row
    this.traceId = body.trace_id
    this.errors = body.errors
    this.errorCount = body.error_count
    this.current = body.current
    this.retryAfterSeconds = body.retry_after_seconds
    this.fileId = body.file_id
  }
}

/** 서버의 답을 받지 못함. 저장을 요청했다면 저장됐는지 알 수 없다. */
export function noAnswerError(saves: boolean): ApiError {
  return saves
    ? new ApiError(0, 'RESULT_UNKNOWN', { message: MESSAGES.RESULT_UNKNOWN })
    : new ApiError(0, 'NETWORK', { message: MESSAGES.NETWORK })
}

/** 서버가 준 오류 답. 정한 모양이 아니면 서버 오류로 다룬다. */
export function errorFromResponse(status: number, body: unknown, saves: boolean): ApiError {
  const data: ErrorBody = typeof body === 'object' && body !== null ? body : {}
  if (status < 500 && data.code && data.message) {
    return new ApiError(status, data.code, { ...data, message: data.message })
  }
  if (status === 401) {
    return new ApiError(401, 'UNAUTHENTICATED', { message: MESSAGES.LOGIN_AGAIN })
  }
  return new ApiError(status, data.code ?? 'INTERNAL_ERROR', {
    ...data,
    message: data.message ?? (saves ? MESSAGES.SAVE_FAILED : MESSAGES.LOAD_FAILED),
  })
}

/** 화면 코드가 던진 다른 오류도 공통 조각이 다룰 수 있게 바꾼다. */
export function toApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError(500, 'INTERNAL_ERROR', { message: MESSAGES.LOAD_FAILED })
}

/** 로그인이 끝났거나 안 한 401. 로그인 실패(LOGIN_FAILED)는 로그인 화면에 머문다. */
export function isLoginRequired(error: ApiError): boolean {
  return error.status === 401 && error.code !== 'LOGIN_FAILED'
}

/** 서버나 연결이 잘못됐는지. 앞에서 받은 값은 그대로 보일 수 있다. */
export function isServerTrouble(error: ApiError): boolean {
  return error.status === 0 || error.status >= 500
}

/** 서버 오류(500번대)면 문구만 바꾼다. 추적 ID는 남긴다. 다른 오류는 그대로 던진다. */
export async function withServerErrorMessage<T>(work: Promise<T>, message: string): Promise<T> {
  try {
    return await work
  } catch (error) {
    if (!(error instanceof ApiError) || error.status < 500) throw error
    throw new ApiError(error.status, error.code, { message, trace_id: error.traceId })
  }
}

/**
 * 저장을 보냈는데 답을 못 받았으면(RESULT_UNKNOWN) 문구만 바꾼다. 다른 오류는 그대로 던진다.
 * 다시 불러올 상태가 없는 가입·비밀번호 변경이 쓴다(Q-203). 토큰을 받지 못해 보내지 않은 것(NETWORK)은 그대로 둔다.
 */
export async function withUnknownResultMessage<T>(work: Promise<T>, message: string): Promise<T> {
  try {
    return await work
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'RESULT_UNKNOWN') throw error
    throw new ApiError(error.status, error.code, { message })
  }
}

/** 같은 오류에서 문구만 바꾼다. 그 칸의 errors 항목에 같은 문구가 있으면 그것도 바꾼다. */
function withMessage(error: ApiError, message: string): ApiError {
  const field = error.field ?? FIELD_OF_CODE[error.code]
  return new ApiError(error.status, error.code, {
    message,
    field: error.field,
    row: error.row,
    trace_id: error.traceId,
    errors: error.errors?.map((item) =>
      !isRowItem(item) && item.field === field && item.message === error.message ? { ...item, message } : item,
    ),
    error_count: error.errorCount,
    current: error.current,
    retry_after_seconds: error.retryAfterSeconds,
    file_id: error.fileId,
  })
}

/**
 * 가입·비밀번호 변경의 답을 못 받은(RESULT_UNKNOWN) 뒤 같은 화면에서 다시 보냈는데 code로 실패하면
 * 서버 문구 뒤에 덧붙인 문구(message)로 바꾼다(2026-12-10 Q-216). 답을 못 받은 일이 없었으면 그대로 던진다.
 * seen은 그 화면이 들고 있는 “답을 못 받은 일이 있었는지”. 답을 못 받으면 여기서 true로 둔다.
 * 토큰을 받지 못해 보내지 않은 것(NETWORK)은 답을 못 받은 일로 세지 않는다.
 */
export async function withAfterUnknownMessage<T>(
  work: Promise<T>,
  seen: { current: boolean },
  code: string,
  message: string,
): Promise<T> {
  try {
    return await work
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    if (error.code === 'RESULT_UNKNOWN') seen.current = true
    else if (seen.current && error.code === code) throw withMessage(error, message)
    throw error
  }
}

// 답에 field가 없어도 어느 칸인지 정해진 코드 (요구사항 6절)
const FIELD_OF_CODE: Record<string, string | undefined> = {
  DUPLICATE_LOGIN_ID: 'login_id',
  DUPLICATE_EMAIL: 'email',
  CURRENT_PASSWORD_MISMATCH: 'current_password',
  FILE_TYPE: 'file',
  FILE_READ: 'file',
  FILE_TOO_LARGE: 'file',
  // 데이터 줄이 10,000줄을 넘음(Q-177, 요구사항 6절: 파일 다시 고르기)
  ROW_LIMIT: 'file',
  SHEET_MISSING: 'file',
  HEADER_MISSING: 'file',
  EMPTY_FILE: 'file',
  PIN_MISMATCH: 'pin',
  // 고른 결과 종류와 다른 파일(2026-12-09 Q-208). 파일 하나로 끝나는 다른 파일 오류(HEADER_MISSING 등)처럼 파일 칸에
  KIND_MISMATCH: 'file',
  // 같은 기간끼리 비교(Q-80). 비교 기간 칸에 보인다.
  SAME_PERIOD: 'compare_start',
  // 점검 요청과 처리(요구사항 6절: 칸에 표시)
  REASON_REQUIRED: 'reason',
  RESULT_REQUIRED: 'result',
  RESULT_MISMATCH: 'result',
  // 조회 조건의 이름이 겹침(Q-104: 이름 칸에 표시)
  DUPLICATE_PRESET: 'name',
}

/** 400과 409에서 틀린 입력 칸 모두. 한 칸이면 field, 여러 칸이면 errors로 온다(Q-112). */
function fieldErrors(error: ApiError): ErrorItem[] {
  if (error.status !== 400 && error.status !== 409) return []
  const items = error.errors?.filter((item) => !isRowItem(item)) ?? []
  const field = error.field ?? FIELD_OF_CODE[error.code]
  if (field === undefined || items.some((item) => item.field === field)) return items
  return [{ field, message: error.message }, ...items]
}

/** 그 칸 아래에 보일 문구. 없으면 undefined. */
export function fieldMessage(error: ApiError | null | undefined, field: string): string | undefined {
  return error ? fieldErrors(error).find((item) => item.field === field)?.message : undefined
}

/** 화면에 있는 칸(fields) 아래에 보이지 못해 따로 보일 문구. 같은 문구는 한 번만. */
export function otherMessages(error: ApiError, fields: string[]): string[] {
  const items = fieldErrors(error)
  if (items.length === 0) return [error.message]
  const rest = items.filter((item) => item.field === undefined || !fields.includes(item.field))
  return [...new Set(rest.map((item) => item.message))]
}
