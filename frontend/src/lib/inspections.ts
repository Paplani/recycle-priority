// 점검 요청과 조치 요청 화면의 규칙 (설계 3.5·4.4·5.3절, 요구사항 FR-13·14, 6절)
import type { BinState } from '../api/dashboard.ts'
import type { ApiError } from '../api/errors.ts'
import type {
  ActionsQuery,
  AdminInspectionDetail,
  BinSnapshot,
  HandleBody,
  InspectionLog,
  Person,
  RequestResult,
  RequestsQuery,
  RequestStatus,
} from '../api/inspections.ts'
import { REQUEST_RESULT_NAMES, REQUEST_STATUS_NAMES } from './bins.ts'
import { percentText, thresholdText } from './dashboard.ts'

export { REQUEST_RESULT_NAMES, REQUEST_STATUS_NAMES }

/** 거르기에 보이는 순서 */
export const REQUEST_STATUS_OPTIONS: RequestStatus[] = ['RECEIVED', 'REVIEWING', 'DONE', 'HELD', 'CANCELLED']

/** 점검 사유와 처리 사유의 길이(Q-23) */
export const REASON_MAX = 500

export function statusText(status: string): string {
  return REQUEST_STATUS_NAMES[status as RequestStatus] ?? status
}

export function resultText(result: string | null | undefined): string {
  if (result === null || result === undefined || result === '') return '–'
  return REQUEST_RESULT_NAMES[result as RequestResult] ?? result
}

/** 접수·검토 중이면 처리 중이다. 같은 사람이 같은 수거함에 또 요청할 수 없다(Q-28). */
export function isOpen(status: string): boolean {
  return status === 'RECEIVED' || status === 'REVIEWING'
}

/** 취소 단추는 접수일 때만(Q-83, 설계 3.5절) */
/** 내 점검 요청 화면 맨 위 안내(Q-199) */
export const REQUEST_GUIDE = '점검 요청은 수거함 상세 화면에서 할 수 있습니다'

export function canCancel(status: string): boolean {
  return status === 'RECEIVED'
}

// ── 조건은 주소에 남긴다(설계 5.2절) ──

/** 내 점검 요청의 조건 */
export interface RequestFilter {
  status: string
  page: string
}

/** 조치 요청 관리의 조건 */
export interface ActionFilter extends RequestFilter {
  q: string
}

export const REQUESTS_PATH = '/requests'
export const ACTIONS_PATH = '/admin/inspections'

function withParams(path: string, values: [string, string][]): string {
  const params = new URLSearchParams()
  for (const [name, value] of values) {
    if (value === '' || (name === 'page' && value === '1')) continue
    params.set(name, value)
  }
  const text = params.toString()
  return text ? `${path}?${text}` : path
}

export function readRequestFilter(params: URLSearchParams): RequestFilter {
  return { status: params.get('status') ?? '', page: params.get('page') ?? '' }
}

export function readActionFilter(params: URLSearchParams): ActionFilter {
  return { q: params.get('q') ?? '', ...readRequestFilter(params) }
}

/** 빈 값과 1쪽은 적지 않는다. */
export function requestsPath(filter: RequestFilter): string {
  return withParams(REQUESTS_PATH, [
    ['status', filter.status],
    ['page', filter.page],
  ])
}

export function actionsPath(filter: ActionFilter): string {
  return withParams(ACTIONS_PATH, [
    ['q', filter.q],
    ['status', filter.status],
    ['page', filter.page],
  ])
}

/** 서버에 보낼 조건(설계 4.4절의 이름). 주소에 적힌 값을 고치지 않고 보낸다. 틀리면 서버가 400을 준다. */
export function requestsQuery(filter: RequestFilter): RequestsQuery {
  const query: RequestsQuery = {}
  if (filter.status !== '') query.status = filter.status
  if (filter.page !== '') query.page = filter.page
  return query
}

export function actionsQuery(filter: ActionFilter): ActionsQuery {
  const query: ActionsQuery = requestsQuery(filter)
  if (filter.q !== '') query.q = filter.q
  return query
}

/** 조회 단추. 조건이 바뀌면 처음 쪽부터 본다. */
export function firstPage<T extends RequestFilter>(draft: T): T {
  return { ...draft, page: '' }
}

export function actionPath(id: number | string): string {
  return `${ACTIONS_PATH}/${encodeURIComponent(String(id))}`
}

/** 목록에서 연 상세인지와 돌아갈 목록 주소 */
export interface ActionFromList {
  fromList: true
  list: string
}

/** 목록 화면에 보일 알림(상세에서 404로 돌아왔을 때) */
export interface ActionsNotice {
  notice: string
}

/** 상세가 돌아갈 목록 주소. 목록에서 왔으면 그 조건 그대로 */
export function listToReturn(state: unknown): string {
  const from = state as Partial<ActionFromList> | null
  return from?.fromList === true && typeof from.list === 'string' && from.list.startsWith(ACTIONS_PATH)
    ? from.list
    : ACTIONS_PATH
}

// ── 관리자의 상태 바꾸기(설계 3.5절 표) ──

/** 관리자가 지금 상태에서 할 수 있는 일. 끝난 요청(완료·보류·취소)은 다시 열 수 없다(Q-27). */
export type HandleStep = 'START' | 'FINISH' | 'NONE'

export function handleStep(status: string): HandleStep {
  if (status === 'RECEIVED') return 'START'
  if (status === 'REVIEWING') return 'FINISH'
  return 'NONE'
}

/** 완료 = 수거 필요·현장 확인 필요, 보류 = 보류 중(Q-26) */
export const RESULTS_OF_STATUS: Record<'DONE' | 'HELD', RequestResult[]> = {
  DONE: ['NEED_COLLECT', 'NEED_CHECK'],
  HELD: ['ON_HOLD'],
}

/** 검토 중에서 고를 수 있는 처리 상태 */
export const FINISH_STATUSES: ('DONE' | 'HELD')[] = ['DONE', 'HELD']

export function resultChoices(status: string): RequestResult[] {
  return status === 'DONE' || status === 'HELD' ? RESULTS_OF_STATUS[status] : []
}

/** 완료나 보류로 바꿀 때 쓰는 것. 저장하지 못해도 화면이 들고 있는다. */
export interface FinishDraft {
  status: '' | 'DONE' | 'HELD'
  result: string
  reason: string
}

export const EMPTY_FINISH: FinishDraft = { status: '', result: '', reason: '' }

/**
 * 처리 상태를 바꾸면 짝이 맞지 않는 결과는 지운다. 고를 것이 하나뿐이면(보류 = 보류 중) 그것을 고른다.
 * 쓴 사유는 그대로 둔다.
 */
export function chooseFinishStatus(draft: FinishDraft, status: FinishDraft['status']): FinishDraft {
  const choices = resultChoices(status)
  const keeps = choices.some((choice) => choice === draft.result)
  const result = keeps ? draft.result : choices.length === 1 ? choices[0]! : ''
  return { ...draft, status, result }
}

/**
 * 검토 시작. 결과는 보내지 않는다. 이유는 비워도 되고(Q-170), 쓰면 `reason`으로 보낸다.
 * 빈칸뿐인 이유는 쓰지 않은 것으로 보고 보내지 않는다. 쓴 이유는 처리 기록에만 남고
 * 요청한 사용자에게는 보이지 않는다(Q-168).
 */
export function startBody(version: number, reason = ''): HandleBody {
  const body: HandleBody = { version, status: 'REVIEWING' }
  if (reason.trim() !== '') body.reason = reason
  return body
}

/** 검토 시작의 이유 칸 옆에 적는 글(Q-170) */
export const START_REASON_NOTE = '요청한 사용자에게는 보이지 않습니다'

/** 검토 시작을 저장했으면 이유 칸을 비운다. 실패(400, 409, 답을 받지 못함)면 쓴 것을 남긴다. */
export function startReasonAfterSave(reason: string, sent: HandleBody, saved: boolean): string {
  return saved && sent.status === 'REVIEWING' ? '' : reason
}

/**
 * 완료·보류. 사유는 쓴 그대로 보내고, 빈 사유와 고르지 않은 결과는 서버가 400으로 알린다
 * (REASON_REQUIRED·RESULT_REQUIRED). 고르지 않은 결과는 보내지 않는다.
 */
export function finishBody(version: number, draft: FinishDraft): HandleBody | null {
  if (draft.status === '') return null
  const body: HandleBody = { version, status: draft.status, reason: draft.reason }
  if (draft.result !== '') body.result = draft.result
  return body
}

// ── 409의 지금 상태 ──

/**
 * 409의 current를 글자로 바꾼다. 서버는 `{status, result, ...}`로 준다고 보고(서버와 맞출 것),
 * 상태 코드 글자만 와도 읽는다. 읽을 수 없으면 undefined
 */
export function currentStatusText(current: unknown): string | undefined {
  if (typeof current === 'string') return statusText(current)
  if (typeof current !== 'object' || current === null) return undefined
  const { status, result } = current as { status?: unknown; result?: unknown }
  if (typeof status !== 'string') return undefined
  const resultPart = typeof result === 'string' && result !== '' ? ` (${resultText(result)})` : ''
  return statusText(status) + resultPart
}

/** 다른 사람이 먼저 바꿈. 쓴 글을 두고 지금 상태를 보인다(요구사항 6절). */
export function isConflict(error: ApiError | null): boolean {
  return error?.status === 409 && (error.code === 'VERSION_CONFLICT' || error.code === 'STATUS_NOT_ALLOWED')
}

/** 지난 기간에서 요청함. 쓴 글을 두고 새 결과로 가는 단추를 보인다(Q-105). */
export function isNewerResult(error: ApiError | null): boolean {
  return error?.status === 409 && error.code === 'NEWER_RESULT'
}

// ── 조치 요청 상세의 표 ──

const STATE_TEXT: Record<BinState, string> = { OVER: '▲ 초과', NORMAL: '● 정상', UNKNOWN: '? 미확인' }

export function binStateText(state: BinState | null | undefined): string {
  return state ? (STATE_TEXT[state] ?? state) : '–'
}

/** 요청할 때 값과 지금 값을 나란히(Q-29). [칸 이름, 요청할 때, 지금]. 지금 값이 없으면 지금 칸은 “–” */
export function valueRows(detail: Pick<AdminInspectionDetail, 'requested' | 'current'>): [string, string, string][] {
  const cells = (snapshot: BinSnapshot | null): string[] =>
    snapshot === null
      ? ['–', '–', '–', '–', '–']
      : [
          snapshot.period.start,
          binStateText(snapshot.state),
          percentText(snapshot.fill_pct ?? null),
          thresholdText(snapshot.threshold_pct ?? null),
          snapshot.measured_at ?? '–',
        ]
  const then = cells(detail.requested)
  const now = cells(detail.current)
  return ['기간 시작', '센서 상태', '적재율', '경보 기준', '측정 시각'].map((label, at) => [label, then[at]!, now[at]!])
}

/** 처리 기록의 바뀐 상태. 처음 접수한 줄은 앞 상태가 없다. */
export function logChangeText(log: Pick<InspectionLog, 'from_status' | 'to_status'>): string {
  return log.from_status ? `${statusText(log.from_status)} → ${statusText(log.to_status)}` : statusText(log.to_status)
}

/** 누가. 이름과 아이디. 없으면 “–” */
export function personText(person: Pick<Person, 'login_id' | 'display_name'> | null | undefined): string {
  if (!person) return '–'
  const text = [person.display_name, person.login_id].filter((part) => part !== '').join(' ')
  return text === '' ? '–' : text
}

/** 사유 칸 아래 글자 수 */
export function reasonCount(reason: string): string {
  return `${[...reason].length} / ${REASON_MAX}자`
}

/** 사유가 500자를 넘었는지. 넘으면 세는 글자만 경고색으로 보인다(디자인점검 D-14, 설계 384행 “기준을 넘은 값”). */
export function reasonOver(reason: string): boolean {
  return [...reason].length > REASON_MAX
}

/** 수거함 상세의 점검 요청 칸(사용자만, 가장 최근 기간만. FR-13, Q-41·95) */
export type RequestFormState = 'FORM' | 'OPEN' | 'NOT_LATEST' | 'HIDDEN'

export function requestFormState(input: {
  isUser: boolean
  canCreate: boolean
  isLatestPeriod: boolean
  myStatus: string | null
}): RequestFormState {
  if (!input.isUser || !input.canCreate) return 'HIDDEN'
  if (!input.isLatestPeriod) return 'NOT_LATEST'
  if (input.myStatus !== null && isOpen(input.myStatus)) return 'OPEN'
  return 'FORM'
}

/**
 * 수거함 상세에 “내 점검 요청” 칸을 보일지(Q-179). 사용자이고 점검 요청 메뉴를 쓸 수 있을 때만.
 * 쓸 수 있는 메뉴는 접근과 조회가 모두 켜진 것이다(Q-118). 서버도 그때만 `my_request`를 주고, 아니면 null이라
 * 칸을 보이면 실제 요청이 있어도 “없음”으로 보인다.
 */
export function showsRequestCard(input: { isUser: boolean; canAccess: boolean; canRead: boolean }): boolean {
  return input.isUser && input.canAccess && input.canRead
}

/** 새 결과로 갈 때 쓴 사유를 넘긴다(Q-105: 쓴 글은 남김). */
export interface RequestDraftState {
  requestDraft: string
}

export function draftFromState(state: unknown): string {
  const draft = (state as Partial<RequestDraftState> | null)?.requestDraft
  return typeof draft === 'string' ? draft : ''
}

/** 취소가 409로 막히면(이미 검토를 시작함 등) 지금 상태를 다시 보인다(요구사항 6절, Q-83). */
export function reloadsAfterCancel(error: ApiError): boolean {
  return error.status === 409
}

/**
 * 저장한 뒤의 완료·보류 쓰기. 완료나 보류를 저장했을 때만 비운다.
 * 실패(400, 409, 답을 받지 못함)면 쓴 것을 그대로 둔다(요구사항 6절: 쓴 사유는 유지).
 */
export function finishAfterSave(draft: FinishDraft, sent: HandleBody, saved: boolean): FinishDraft {
  return saved && sent.status !== 'REVIEWING' ? EMPTY_FINISH : draft
}

// ── 재점검 고침 C2(2026-12-10) ──

/**
 * 점검 요청을 보냈는데 답을 못 받은 뒤 “지금 상태 확인”(재E4-1, Q-203): 다시 받은 상세의 내 요청이
 * 보내기 전의 요청과 다른 새 요청이고, 사유가 보낸 글(서버처럼 앞뒤 빈칸을 뺌)과 같으면 들어간 것이다.
 * `before`는 보낼 때 화면에 있던 내 요청 번호(없으면 null).
 */
export function requestLanded(
  before: number | null,
  sentReason: string,
  now: { id: number; reason: string } | null | undefined,
): boolean {
  if (!now || now.id === before) return false
  return now.reason === sentReason.trim()
}

/**
 * 상태 바꾸기를 보냈는데 답을 못 받은 뒤 “지금 상태 확인”(Q-203): 다시 받은 처리 기록에 보낸 상태·결과·사유
 * (서버처럼 앞뒤 빈칸을 뺌)와 같은 줄이 있고 내가 한 것이면 들어간 것이다(SAVED). 검토 시작의 이유는 처리 기록에만 남는다(Q-170).
 * 그런 줄이 없으면 지금 상태에서 같은 처리를 할 수 있는지로 가른다(Q-309): 할 수 있으면 NOT_SAVED,
 * 남이 먼저 바꿔 할 수 없으면 값이 같든 다르든 CHANGED_FIRST(409 때와 같은 문구).
 */
export function handleLanded(
  sent: HandleBody,
  myId: number | undefined,
  now: Pick<AdminInspectionDetail, 'status' | 'logs'>,
): 'SAVED' | 'NOT_SAVED' | 'CHANGED_FIRST' {
  const mine = now.logs.some(
    (log) =>
      log.actor.id === myId &&
      log.to_status === sent.status &&
      (log.result ?? '') === (sent.result ?? '') &&
      (log.reason ?? '') === (sent.reason ?? '').trim(),
  )
  if (mine) return 'SAVED'
  return handleStep(now.status) === stepOfBody(sent) ? 'NOT_SAVED' : 'CHANGED_FIRST'
}

/** 보낸 처리(검토 시작이면 START, 완료·보류면 FINISH) */
export function stepOfBody(body: HandleBody): Exclude<HandleStep, 'NONE'> {
  return body.status === 'REVIEWING' ? 'START' : 'FINISH'
}

/**
 * 처리 충돌(409, isConflict) 뒤 쓴 사유를 어디에 둘지(2026-12-10 Q-225).
 * 지금 상태에서 같은 처리를 할 수 있으면 입력 칸(INPUT), 할 수 없으면 읽기 글(READ, “(저장되지 않음)”을 붙임).
 * 쓴 것이 없으면 NONE.
 */
export function keptReasonPlace(sentStep: Exclude<HandleStep, 'NONE'>, nowStatus: string, written: string): 'INPUT' | 'READ' | 'NONE' {
  if (written === '') return 'NONE'
  return handleStep(nowStatus) === sentStep ? 'INPUT' : 'READ'
}

/** 읽기 글로 둔 쓴 사유의 제목(Q-225). 충돌로 저장되지 않은 것이면 “(저장되지 않음)”을 붙인다. */
export const UNSAVED_MARK = ' (저장되지 않음)'
export function keptReasonTitle(kind: 'START' | 'FINISH', unsaved: boolean): string {
  const title = kind === 'START' ? '앞에서 쓴 검토 시작 이유' : '앞에서 쓴 처리 사유'
  return unsaved ? title + UNSAVED_MARK : title
}
