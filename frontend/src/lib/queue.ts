// 수거 작업 대기 목록의 규칙 (설계 4.7·5.3절, FR-27, Q-103·109, 요구사항 6절)
import { ApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { fetchQueue, type QueueAddBody, type QueueEditBody, type QueueItem, type QueueQuery, type QueueStatus } from '../api/queue.ts'
import type { BinRow } from '../api/dashboard.ts'
import { formatKst } from './format.ts'
import { lastPage } from './paging.ts'

export const QUEUE_PATH = '/admin/queue'

/** 담당자는 50자까지(FR-27) */
export const ASSIGNEE_MAX = 50

export const QUEUE_STATUS_NAMES: Record<QueueStatus, string> = { WAITING: '대기', DONE: '완료' }
export const QUEUE_STATUS_OPTIONS: QueueStatus[] = ['WAITING', 'DONE']

/** 예정일이 지난 대기에 보이는 글(Q-103: 보이기만 함) */
export const OVERDUE_TEXT = '예정일 지남'

export function queueStatusText(status: string): string {
  return QUEUE_STATUS_NAMES[status as QueueStatus] ?? status
}

/** 409의 current를 글자로. 서버는 `{status, …}`나 상태 글자로 준다고 본다(서버와 맞출 것). */
export function queueCurrentText(current: unknown): string | undefined {
  if (typeof current === 'string') return queueStatusText(current)
  const status = (current as { status?: unknown } | null)?.status
  return typeof status === 'string' ? queueStatusText(status) : undefined
}

/** 대기일 때만 고치고 완료하고 지운다. 완료는 되돌릴 수 없다(Q-103). */
export function canChange(status: string): boolean {
  return status === 'WAITING'
}

// ── 조건은 주소에 남긴다(설계 5.2절) ──

export interface QueueFilter {
  status: string
  page: string
}

export function readQueueFilter(params: URLSearchParams): QueueFilter {
  return { status: params.get('status') ?? '', page: params.get('page') ?? '' }
}

/** 빈 값과 1쪽은 적지 않는다. */
export function queuePath(filter: QueueFilter): string {
  const params = new URLSearchParams()
  if (filter.status !== '') params.set('status', filter.status)
  if (filter.page !== '' && filter.page !== '1') params.set('page', filter.page)
  const text = params.toString()
  return text ? `${QUEUE_PATH}?${text}` : QUEUE_PATH
}

/** 서버에 보낼 조건. 주소에 적힌 값을 고치지 않고 보낸다. 틀리면 서버가 400을 준다. */
export function queueQuery(filter: QueueFilter): QueueQuery {
  const query: QueueQuery = {}
  if (filter.status !== '') query.status = filter.status
  if (filter.page !== '') query.page = filter.page
  return query
}

/** CSV를 받을 조건: 목록에 보낸 조건에서 쪽만 뺀다(설계 5.2절 “CSV 받기 공통”). */
export function queueExportQuery(filter: QueueFilter): Omit<QueueQuery, 'page'> {
  return queueQuery({ ...filter, page: '' })
}

// ── 예정일(KST) ──

/** 오늘(한국시간) `YYYY-MM-DD`. 예정일은 오늘부터 고른다(Q-103). */
export function todayKst(now: number = Date.now()): string {
  return formatKst(now).slice(0, 10)
}

/** 날짜 칸의 값을 서버 모양으로. 날짜만 뜻하는 값은 `00:00:00`을 붙인다(설계 4.1절). 빈칸은 그대로 보내 서버가 칸에 알린다. */
export function dueDateValue(date: string): string {
  return date === '' ? '' : `${date} 00:00:00`
}

/** 서버의 예정일을 날짜 칸과 화면에 보일 `YYYY-MM-DD`로 */
export function dueDateText(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : ''
}

/** 담거나 고칠 때 쓰는 것. 저장하지 못해도 화면이 들고 있는다(요구사항 6절: 쓴 내용 유지). */
export interface QueueDraft {
  assignee: string
  due: string
}

export const EMPTY_QUEUE_DRAFT: QueueDraft = { assignee: '', due: '' }

/**
 * 담당자는 쓴 그대로 보낸다. 빈칸·50자 넘음·지난 날짜는 서버가 400으로 칸에 알린다.
 * 고칠 때 예정일을 바꾸지 않았으면 지난 날짜여도 그대로 보낸다. 서버가 받는다(Q-171).
 */
export function editBody(draft: QueueDraft): QueueEditBody {
  return { assignee: draft.assignee, due_date: dueDateValue(draft.due) }
}

export function addBody(binId: string, periodStart: string, draft: QueueDraft): QueueAddBody {
  return { bin_id: binId, period_start: periodStart, ...editBody(draft) }
}

/** 고치기를 열 때 지금 값을 채운다. 예정일이 지났어도 그대로 채운다(Q-171). */
export function draftOf(item: Pick<QueueItem, 'assignee' | 'due_date'>): QueueDraft {
  return { assignee: item.assignee, due: dueDateText(item.due_date) }
}

/** 고치기의 예정일 칸 이름. 새로 고를 때만 오늘부터다(Q-103·171). */
export const EDIT_DUE_LABEL = '예정일 (한국시간)'

/**
 * 고치기의 예정일 칸 아래 안내(Q-171). 지금 예정일이 지났고 바꾸지 않았으면 그대로 저장된다고 알린다.
 * 날짜 칸의 최솟값은 오늘이지만, 지난 값은 칸에 그대로 보이고 화면이 막지 않는다.
 */
export function editDueHint(item: Pick<QueueItem, 'due_date'>, draft: QueueDraft, today: string): string {
  const before = dueDateText(item.due_date)
  if (before !== '' && before < today && draft.due === before) {
    return `지난 예정일입니다. 바꾸지 않으면 그대로 저장되고 “${OVERDUE_TEXT}” 표시는 남습니다. 바꿀 때는 오늘부터 고릅니다`
  }
  return '바꿀 때는 오늘부터 고릅니다'
}

/** 담당자 칸 아래 글자 수 */
export function assigneeCount(assignee: string): string {
  return `${[...assignee].length} / ${ASSIGNEE_MAX}자`
}

// ── 목록 화면의 “대기 목록에 담기” (설계 5.3절) ──

/**
 * 담기 단추를 어떻게 보일지. 권한(QUEUE 등록)이 있는 관리자에게, “수거 권장”(상태 = 초과) 목록에서만.
 * 가장 최근 기간이 아니면 단추 대신 안내와 가장 최근 기간으로 가는 링크(FR-27).
 */
export type QueueAddState = 'HIDDEN' | 'NOT_LATEST' | 'SHOW'

export function queueAddState(input: { canCreate: boolean; state: string; period: string; latest: string | undefined }): QueueAddState {
  if (!input.canCreate || input.state !== 'OVER') return 'HIDDEN'
  if (input.latest === undefined) return 'HIDDEN' // 기간 목록을 아직 받지 못함
  return input.period === input.latest ? 'SHOW' : 'NOT_LATEST'
}

/** 초과인 줄만 담을 수 있다(Q-109). 다른 줄은 단추를 보이지 않는다. 서버도 400으로 막는다. */
export function canAddRow(row: Pick<BinRow, 'state'>): boolean {
  return row.state === 'OVER'
}

/** 담기를 하는 동안 더 새로운 기간이 반영됨(Q-103·105). 쓴 것을 두고 새 결과로 가는 단추를 보인다. */
export function isNewerResult(error: ApiError | null): boolean {
  return error?.status === 409 && error.code === 'NEWER_RESULT'
}

/** 완료한 대기를 고치거나 지우려 함(STATUS_NOT_ALLOWED), 남이 지움(404). 목록을 다시 보인다(요구사항 6절). */
export function reloadsQueue(error: ApiError): boolean {
  return (error.status === 409 && error.code === 'STATUS_NOT_ALLOWED') || error.status === 404
}

/** 대기 담기 409: 같은 수거함이 이미 대기 중(DUPLICATE_QUEUE). 그 줄의 대기 중 표시만 다시 불러오고 쓴 글은 둔다(2026-12-09 Q-207 R-40). */
export function isDuplicateQueue(error: ApiError | null): boolean {
  return error?.status === 409 && error.code === 'DUPLICATE_QUEUE'
}

// ── 예정일 칸의 잘못된 날짜(2026-12-09 Q-209 R-17) ──

const DUE_FIELD = 'due_date'
/** 서버의 예정일 칸 문구 가운데 그대로 보이는 것: 빈칸, 지난 날짜 */
const DUE_KEPT = new Set(['필수 항목입니다', '예정일은 오늘부터 고를 수 있습니다'])

/**
 * 예정일 칸에 빈칸이 아닌 잘못된 날짜(400 `INVALID_DATETIME`)면 그 칸 아래 문구를 “날짜를 다시 골라 주세요”로 바꾼다.
 * 한 칸만 틀리면 code가 INVALID_DATETIME이고 field가 due_date다. 여러 칸이 틀리면 code는 VALIDATION_ERROR이고 줄마다 코드가 없으므로,
 * 예정일 줄 가운데 빈칸(“필수 항목입니다”)·지난 날짜(“예정일은 오늘부터 고를 수 있습니다”)가 아닌 것을 바꾼다. 다른 칸과 다른 오류는 그대로.
 */
export function withDueDateAgain(error: ApiError | null): ApiError | null {
  if (error === null || error.status !== 400) return error
  const isBad = (field: string | undefined, message: string) => field === DUE_FIELD && !DUE_KEPT.has(message)
  const single = error.code === 'INVALID_DATETIME' && error.field === DUE_FIELD
  const many = error.code === 'VALIDATION_ERROR' && (error.errors ?? []).some((item) => isBad(item.field, item.message))
  if (!single && !many) return error
  return new ApiError(error.status, error.code, {
    message: single || isBad(error.field, error.message) ? MESSAGES.DATE_AGAIN : error.message,
    field: error.field,
    errors: error.errors?.map((item) => (isBad(item.field, item.message) ? { ...item, message: MESSAGES.DATE_AGAIN } : item)),
    trace_id: error.traceId,
  })
}

// ── 저장 결과 모름 뒤 “지금 상태 확인”(2026-12-09 Q-203, 설계 5.2절 오류 표) ──

/** 보냈는데 답을 받지 못한 일. 고치기는 보낸 값을 함께 든다. */
export type SentJob = { kind: 'edit'; item: Pick<QueueItem, 'id'>; draft: QueueDraft } | { kind: 'done' | 'delete'; item: Pick<QueueItem, 'id'> }

/**
 * 지금 상태에서 보낸 값이 들어갔는지. found는 그 id의 지금 대기(지웠으면 undefined).
 * 고치기: 담당자(서버처럼 앞뒤 빈칸을 뺌)와 예정일이 보낸 값과 같음. 완료: 상태가 완료. 지우기: 목록에 없음.
 */
export function sentLanded(job: SentJob, found: QueueItem | undefined): boolean {
  if (job.kind !== 'edit') return job.kind === 'delete' ? found === undefined : found?.status === 'DONE'
  if (found === undefined) return false
  return found.assignee === job.draft.assignee.trim() && dueDateText(found.due_date) === job.draft.due
}

/** “지금 상태 확인”을 누른 뒤 보이는 글: “저장됐습니다” 또는 “저장되지 않았습니다. 다시 저장해 주세요” */
export function checkMessage(landed: boolean): string {
  return landed ? MESSAGES.CHECK_SAVED : MESSAGES.CHECK_NOT_SAVED
}

/** 다 넘겨 보아도 이 쪽 수에서 멈춘다(끝없이 부르지 않게). */
const CHECK_PAGE_LIMIT = 500

/**
 * 그 id의 지금 대기를 찾는다. 대기 목록은 예정일 순이라 고치면 쪽이 바뀔 수 있어, 상태 조건 없이 1쪽부터 마지막 쪽까지 찾는다.
 * 지운 것은 서버가 주지 않으므로 undefined다. 부르기가 실패하면 그 오류를 던진다.
 */
export async function findQueueItem(id: number): Promise<QueueItem | undefined> {
  let page = 1
  let last = 1
  do {
    const answer = await fetchQueue(page === 1 ? {} : { page: String(page) })
    const found = answer.items.find((item) => item.id === id)
    if (found) return found
    last = Math.min(lastPage(answer), CHECK_PAGE_LIMIT)
    page += 1
  } while (page <= last)
  return undefined
}
