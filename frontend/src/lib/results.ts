// 전처리 결과 화면의 규칙 (요구사항 6절, 설계 3.3절). 파일의 내용은 서버가 검사한다.
import { ApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { RESULT_KINDS, type Bundle, type Period, type ResultKind, type ResultRow, type ResultWarnings } from '../api/results.ts'

/** 원문 2절의 칸과 순서 */
export const RESULT_COLUMNS: Record<ResultKind, string[]> = {
  bin_latest: [
    'period_start',
    'period_end',
    'zone_id',
    'zone_name',
    'bin_id',
    'bin_name',
    'bin_type',
    'measured_at',
    'last_collected_at',
    'fill_pct',
    'threshold_pct',
    'is_over_threshold',
  ],
  bin_hourly: [
    'period_start',
    'period_end',
    'zone_id',
    'zone_name',
    'bin_id',
    'bin_name',
    'hour_start',
    'measurement_count',
    'over_count',
    'avg_fill_pct',
  ],
}
const DECIMALS = ['fill_pct', 'threshold_pct', 'avg_fill_pct']

/**
 * 칸 하나의 글자. 빈 값은 –, 0은 0으로 보인다.
 * 소수는 반올림하지 않고 값 그대로 보인다(Q-139). 뒤에 붙은 0만 뺀다(75.00400000 → 75.004, 75.000 → 75).
 */
export function cellText(column: string, value: ResultRow[string] | undefined): string {
  if (value === null || value === undefined || value === '') return '–'
  const text = String(value)
  if (!DECIMALS.includes(column) || !/^[+-]?\d+\.\d+$/.test(text)) return text
  return text.replace(/0+$/, '').replace(/\.$/, '')
}

/** 올릴 칸 하나 */
export interface Slot {
  kind: ResultKind | ''
  pin: string
  file: File | null
  error: ApiError | null
  /** 바꾸면 파일 고르는 칸이 비워진다. */
  inputKey: number
  /**
   * 이 칸의 오류(error)로 서버가 버린 앞의 통과 파일의 종류(Q-137). 있으면 오류 문구 위에 버렸다는 글을 보인다(2026-12-10 Q-228).
   * error가 있을 때만 보인다.
   */
  dropped?: ResultKind | null
}

/** 같은 종류를 다시 올려 오류가 나서 앞의 통과 파일도 버렸다는 글(2026-12-10 Q-228) */
export function droppedMessage(kind: ResultKind): string {
  return kind === 'bin_latest' ? MESSAGES.DROPPED_LATEST : MESSAGES.DROPPED_HOURLY
}

/** 검사를 통과한 파일이 있는지. 없으면 빈 “미리보기” 패널을 숨긴다(재D1-3). 검사 요약과 같은 기준(ERROR가 아님) */
export function hasPassed(bundle: Bundle | null): boolean {
  return bundle?.files.some((file) => file.status !== 'ERROR') ?? false
}

/**
 * 올리기의 답을 못 받은(RESULT_UNKNOWN) 칸에서 “지금 상태 확인”을 누른 뒤의 결론(2026-12-10 Q-215).
 * 다시 불러온 묶음에 그 종류의 파일이 새로 있으면(번호가 앞과 다름) 올라간 것이다.
 */
export function uploadLanded(before: Bundle | null, next: Bundle, kind: ResultKind | ''): boolean {
  const fileId = (from: Bundle | null) => shownBundle(from, [])?.files.find((file) => file.kind === kind)?.file_id
  const now = fileId(next)
  return now !== undefined && now !== fileId(before)
}

/**
 * 올리기의 답을 못 받은 칸에서 “지금 상태 확인”으로 보니, 같은 종류를 다시 올린 것이 오류여서 앞의 통과 파일도 버려졌는지(Q-137, 2026-12-10 Q-228).
 * 버려졌으면 그 종류를 준다. “올라갔습니다” 아래에 버렸다는 글을 보인다(설계 5.2절 결과 반영 화면, 요구사항 6절).
 * 근거는 셋이다: 답을 못 받기 전(before)에 그 종류의 통과 파일(CHECKED)이 있었음, 새 파일이 들어갔고(uploadLanded) 검사 오류(ERROR)임,
 * 앞의 통과 파일이 지금 묶음에 남아 있지 않음. before는 이미 버린 줄 아는 파일을 뺀 묶음을 준다.
 */
export function uploadDropped(before: Bundle | null, next: Bundle, kind: ResultKind | ''): ResultKind | null {
  if (kind === '') return null
  const passed = shownBundle(before, [])?.files.find((file) => file.kind === kind && file.status === 'CHECKED')
  if (passed === undefined || !uploadLanded(before, next, kind)) return null
  const files = shownBundle(next, [])?.files ?? []
  const now = files.find((file) => file.kind === kind)
  if (now?.status !== 'ERROR') return null
  return files.some((file) => file.file_id === passed.file_id) ? null : kind
}

export function uploadCheckText(landed: boolean): string {
  return landed ? MESSAGES.CHECK_UPLOADED : MESSAGES.CHECK_NOT_UPLOADED
}

export const EMPTY_SLOT: Slot = { kind: '', pin: '', file: null, error: null, inputKey: 0 }

export function slotReady(slot: Slot): slot is Slot & { kind: ResultKind; file: File } {
  return slot.kind !== '' && slot.pin !== '' && slot.file !== null
}

/** 고른 파일마다 종류와 Pin이 있으면 올릴 수 있다. 두 개를 함께 올려도 되고 하나씩 올려도 된다. */
export function canUpload(slots: Slot[]): boolean {
  const chosen = slots.filter((slot) => slot.file !== null)
  return chosen.length > 0 && chosen.every(slotReady)
}

/** 다른 칸에서 고른 종류는 고를 수 없다. 한 묶음에는 종류마다 파일이 하나다. */
export function kindTaken(slots: Slot[], index: number, kind: ResultKind): boolean {
  return slots.some((slot, at) => at !== index && slot.kind === kind)
}

/**
 * 없어진 묶음이면 처음부터 다시 올린다. 404는 모두 같다:
 * BUNDLE_EXPIRED, 다른 창에서 결과 화면을 열어 버려진 묶음의 BUNDLE_REPLACED(2026-12-09 Q-207)도 칸을 비우고 새로 올린다.
 */
export function bundleGone(error: ApiError): boolean {
  return error.status === 404
}

/** 없어진 묶음의 알림. 서버가 그 까닭을 주면(BUNDLE_EXPIRED·BUNDLE_REPLACED) 서버 문구, 아니면 BUNDLE_EXPIRED 문구 */
export function goneMessage(error: ApiError): string {
  return error.code === 'BUNDLE_EXPIRED' || error.code === 'BUNDLE_REPLACED' ? error.message : MESSAGES.BUNDLE_EXPIRED
}

/**
 * 결과 반영(apply) 중 서버 오류(500번대)면 저장 실패 문구 뒤에 “지금 반영된 결과는 그대로입니다.”를 붙인다(2026-12-09 Q-202).
 * 앞 문구 끝에 마침표가 없으면 마침표를 넣고 빈칸 하나로 잇는다(메인 결정:
 * “저장하지 못했습니다. 잠시 후 다시 시도하세요. 지금 반영된 결과는 그대로입니다.”).
 * 문의 번호(trace_id)는 그대로 두어 그 아래 줄에 보인다. 다른 오류는 그대로 준다.
 */
export function applyFailure(error: ApiError): ApiError {
  if (error.status < 500) return error
  const before = /[.!?。]$/.test(error.message) ? error.message : `${error.message}.`
  return new ApiError(error.status, error.code, {
    message: `${before} ${MESSAGES.APPLY_KEPT}`,
    trace_id: error.traceId,
  })
}

/** 올리지 못한 파일을 다시 골라야 하는지. Pin을 잘못 고른 것과 파일 탓이 아닌 것은 남긴다. */
export function mustChooseAgain(error: ApiError): boolean {
  return error.status === 400 && error.code !== 'PIN_MISMATCH' && error.code !== 'VALIDATION_ERROR'
}

/** 이 파일만의 잘못이면 다음 파일도 올린다. */
export function goesOnAfter(error: ApiError): boolean {
  return error.status === 400
}

/** 서버가 검사해서 거절했는지. 묶음의 상태가 바뀌었을 수 있다. */
export function rejected(error: ApiError): boolean {
  return error.status === 400 || error.status === 409
}

/** 여러 줄이 나올 수 있는 검사 오류(Q-149). 이것이 있으면 “오류 n건”과 오류 줄 CSV 단추를 보인다. */
export const MANY_ROW_CODES = [
  'ROW_INVALID',
  'UNKNOWN_BIN',
  'HOUR_INVALID',
  'PERIOD_INVALID',
  'PERIOD_MISMATCH',
  'FILE_CONFLICT',
] as const

/** 파일 하나로 끝나는 검사 오류(Q-149). 이것만 있으면 그 오류의 문구만 보인다. */
export const ONE_FILE_CODES = [
  'FILE_TYPE',
  'FILE_READ',
  'FILE_TOO_LARGE',
  // 데이터 줄이 10,000줄을 넘음(Q-177). 파일 하나로 끝난다.
  'ROW_LIMIT',
  'SHEET_MISSING',
  'HEADER_MISSING',
  'EMPTY_FILE',
  'PERIOD_LENGTH',
  'PIN_MISMATCH',
  'MASTER_EMPTY',
  // 고른 결과 종류와 다른 종류의 파일(2026-12-09 Q-208). 문구는 서버가 준다.
  'KIND_MISMATCH',
] as const

const CHECK_CODES: readonly string[] = [...MANY_ROW_CODES, ...ONE_FILE_CODES]

/** 파일 검사에 걸린 오류면 그 코드. 다른 오류(권한, 연결, 묶음 없음 등)면 undefined */
export function checkCode(error: ApiError | null | undefined): string | undefined {
  return error && CHECK_CODES.includes(error.code) ? error.code : undefined
}

/**
 * “오류 n건”과 “오류 줄 CSV 받기”를 보일지(Q-149). 서버는 한 파일의 오류 가운데 첫째의 코드를 준다.
 * 파일 하나로 끝나는 오류는 늘 혼자 오므로 그 코드로 가린다. 코드를 모르면 지금처럼 보인다.
 */
export function showsErrorRows(code: string | undefined): boolean {
  return code === undefined || !(ONE_FILE_CODES as readonly string[]).includes(code)
}

/**
 * 묶음 GET의 error_codes가 있으면 그것으로 먼저 가린다(Q-149, 설계 4.6절). 여러 줄 오류 코드가 하나라도 있으면 보이고, 없으면 숨긴다.
 * error_codes가 없을 때(옛 서버)만 올린 때의 답으로 기억한 코드로 가리고, 그것도 모르면 보인다.
 */
export function errorRowsShown(errorCodes: readonly string[] | null | undefined, code: string | undefined): boolean {
  if (Array.isArray(errorCodes)) return errorCodes.some((item) => (MANY_ROW_CODES as readonly string[]).includes(item))
  return showsErrorRows(code)
}

/** 검사에 걸린 답 하나. 올리기면 그 칸의 종류가 있고, 반영이면 없다. */
export interface Rejection {
  kind?: ResultKind
  error: ApiError
}

/**
 * 오류 파일마다 검사 오류의 코드를 기억한다(Q-149). 묶음을 다시 불러오면 오류 파일의 코드는 오지 않는다.
 * 답에 파일 번호가 있으면 그것으로, 없으면(파일 하나로 끝나는 오류) 다시 불러온 묶음에서 그 종류의 오류 파일로 맞춘다.
 * 반영에서 걸렸는데 파일 번호가 없으면, 아직 코드를 모르는 오류 파일이 하나일 때만 맞춘다.
 */
export function rememberCodes(
  codes: Record<number, string>,
  bundle: Bundle | null,
  rejections: Rejection[],
): Record<number, string> {
  const next = { ...codes }
  for (const { kind, error } of rejections) {
    const code = checkCode(error)
    if (code === undefined) continue
    if (error.fileId !== undefined) {
      next[error.fileId] = code
      continue
    }
    const unknown = (shownBundle(bundle, [])?.files ?? []).filter(
      (file) => file.status === 'ERROR' && next[file.file_id] === undefined && (kind === undefined || file.kind === kind),
    )
    if (unknown.length === 1) next[unknown[0]!.file_id] = code
  }
  return next
}

/** 반영에 실패한 뒤, 다시 올리거나 지금 상태를 확인하기 전까지 반영 단추를 끌지 */
export function blocksApply(error: ApiError | null): boolean {
  return error !== null && (rejected(error) || error.code === 'RESULT_UNKNOWN')
}

/** 묶음이 이미 끝났으면 사용자에게 보일 글. 아직 열려 있으면 null */
export function closedMessage(bundle: Bundle): string | null {
  if (bundle.status === 'CANCELLED') return MESSAGES.BUNDLE_EXPIRED
  if (bundle.status === 'STALE') return MESSAGES.STALE_UPLOAD
  // 다른 창에서 결과 화면을 열어 서버가 버린 묶음(2026-12-09 Q-207)
  if (bundle.status === 'REPLACED') return MESSAGES.BUNDLE_REPLACED
  return null
}

/**
 * 반영 단추를 누를 수 없는 이유. 누를 수 있으면 null.
 * 반영의 답을 받지 못했으면(RESULT_UNKNOWN) 빈 글자: 단추만 끄고 줄은 붙이지 않는다.
 * 고칠 오류가 없고, 아래 “저장됐는지 알 수 없습니다 …”가 할 일을 알린다(오류점검 R-42, 요구사항 6절 518행).
 */
export function applyBlockReason(options: {
  canApply: boolean
  bundle: Bundle | null
  slots: Slot[]
  applyError: ApiError | null
}): string | null {
  const { canApply, bundle, slots, applyError } = options
  if (!canApply) return '파일 반영 권한이 없습니다'
  if (slots.some((slot) => slot.error !== null)) return '위의 오류를 먼저 해결해 주세요'
  if (slots.some((slot) => slot.file !== null)) return '고른 파일을 먼저 올려 주세요'
  if (bundle === null || bundle.files.length === 0) return 'Excel 2개를 올리면 반영할 수 있습니다'
  if (blocksApply(applyError)) return applyError?.code === 'RESULT_UNKNOWN' ? '' : '아래의 오류를 먼저 해결해 주세요'
  if (bundle.status === 'ERROR') return '오류가 있는 파일을 고쳐서 다시 올려 주세요'
  const waiting = waitingMessage(bundle)
  if (waiting) return waiting
  if (bundle.status !== 'READY') return 'Excel 2개를 올리면 반영할 수 있습니다'
  // 같은 종류를 다시 올려 오류가 나면 앞 파일도 버려진다(Q-137). 두 종류 모두 통과한 파일이 있어야 한다.
  const passed = (kind: ResultKind) => bundle.files.some((file) => file.kind === kind && file.status === 'CHECKED')
  return RESULT_KINDS.every(passed) ? null : '오류가 있는 파일을 고쳐서 다시 올려 주세요'
}

/**
 * 같은 종류를 다시 올렸는데 서버가 400으로 거절하면 앞 파일도 버려진다(Q-137).
 * 버려진 파일의 번호를 준다. 그 종류에 통과한 파일이 없었으면 null.
 */
export function droppedFileId(bundle: Bundle | null, kind: ResultKind, error: ApiError): number | null {
  if (error.status !== 400) return null
  const before = bundle?.files.find((file) => file.kind === kind && file.status === 'CHECKED')
  return before?.file_id ?? null
}

/**
 * 화면에 보일 묶음. 바뀌었거나 버려진 파일(REPLACED·DISCARDED)과,
 * 서버가 버렸는데 아직 다시 불러오지 못한 파일(dropped)은 쓸 수 있는 것처럼 보이지 않게 뺀다.
 */
export function shownBundle(bundle: Bundle | null, dropped: number[]): Bundle | null {
  if (bundle === null) return null
  const files = bundle.files.filter(
    (file) => file.status !== 'REPLACED' && file.status !== 'DISCARDED' && !dropped.includes(file.file_id),
  )
  return files.length === bundle.files.length ? bundle : { ...bundle, files }
}

export function waitingMessage(bundle: Bundle): string | null {
  if (bundle.status !== 'WAITING' || bundle.missing_kinds.length === 0) return null
  if (bundle.missing_kinds.length === RESULT_KINDS.length) return null
  return `상대 파일 대기: ${bundle.missing_kinds.map((kind) => `${kind}.xlsx`).join(', ')}`
}

/**
 * 빠진 것. 알리기만 하고 반영은 할 수 있다(Q-35).
 * 빠진 수거함 알림 뒤에는 “빠진 수거함은 대시보드와 목록에 보이지 않습니다.”를 붙인다(2026-12-09 Q-208).
 */
export function warningMessages(warnings: ResultWarnings | null): string[] {
  const messages: string[] = []
  if (warnings?.missing_bins?.length)
    messages.push(`빠진 수거함: ${warnings.missing_bins.join(', ')} ${MESSAGES.MISSING_BINS_HIDDEN}`)
  if (warnings?.missing_hour_rows) messages.push(`빠진 시간대 줄: ${warnings.missing_hour_rows}`)
  return messages
}

/** 고른 뒤에 파일이 바뀌거나 지워졌으면 보내기 전에 알린다. 내용은 보지 않는다. */
export async function assertReadable(file: File): Promise<void> {
  try {
    await file.slice(0, 1).arrayBuffer()
  } catch {
    throw new ApiError(400, 'FILE_READ', { message: MESSAGES.FILE_READ, field: 'file' })
  }
}

/** 화면을 떠나기 전에 묻는 창의 글. 반영을 누르고 답을 기다리는 중이면 다르게 묻는다(Q-138). 아니면 Q-151 */
export function leaveDialogText(applying: boolean): { title: string; text: string; leaveText: string } {
  return applying
    ? {
        title: '반영하는 중입니다',
        text: '반영이 끝났을 수 있습니다. 떠나면 끝나지 않은 반영만 버려집니다.',
        leaveText: '나가기',
      }
    : {
        title: '반영하지 않은 파일을 버릴까요?',
        text: '이 화면을 떠나면 반영하지 않은 파일이 지워집니다. 지금 반영된 결과는 그대로입니다.',
        leaveText: '버리고 나가기',
      }
}

/** 이미 반영된 기간을 바꾸는 묶음인지(Q-192). 열린 묶음(반영 전)에만 본다. 반영한 뒤의 true는 쓰지 않는다. */
export function replacesApplied(bundle: Bundle | null): boolean {
  if (bundle === null || bundle.period === null || bundle.period_applied !== true) return false
  return bundle.status === 'WAITING' || bundle.status === 'READY' || bundle.status === 'ERROR'
}

export const REPLACE_NOTICE = '이미 반영된 기간을 바꿉니다'

/** 이미 반영된 기간을 바꾸기 전에 묻는 창(요구사항 6절, Q-192). 단추는 “반영”·“취소” */
export function replaceDialogText(period: Period): { title: string; text: string } {
  return {
    title: REPLACE_NOTICE,
    text: `${period.start} ~ ${period.end} 결과를 올린 파일로 바꿉니다. 되돌리려면 앞의 파일을 다시 올려 반영하세요.`,
  }
}
