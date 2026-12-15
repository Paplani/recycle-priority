// 챗봇의 규칙 (설계 4.7절, FR-26, 요구사항 6절). 대화는 저장하지 않는다. 창을 닫으면 사라진다.
import type { AskBody, ChatAnswer, ChatQuestion } from '../api/chatbot.ts'
import { ApiError, toApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { roundDecimal } from './format.ts'

/** 질문 쓰기 칸의 글자 수 한도. 서버도 200자까지 받는다(설계 4.7절, Q-193). 칸은 200자에서 더 써지지 않는다. */
export const QUESTION_MAX = 200

/** 지금 화면의 조건. 숫자 답은 이 기간·구역으로 묻는다(원문 433행: 화면과 같은 조건). 없으면 빈 글자 */
export interface ScreenCondition {
  period: string
  zone: string
}

/**
 * 주소에서 지금 화면의 기간과 구역을 읽는다. 대시보드·목록·기간 비교·상세는 `?period=…&zone=…`이고,
 * 구역 상세(`/zones/:id`)는 주소의 구역이다(`all`은 전체 구역).
 */
export function screenCondition(pathname: string, search: string): ScreenCondition {
  const params = new URLSearchParams(search)
  let zone = params.get('zone') ?? ''
  const zonePage = /^\/zones\/([^/]+)\/?$/.exec(pathname)
  if (zonePage) {
    const id = decodeURIComponent(zonePage[1]!)
    zone = id === 'all' ? '' : id
  }
  return { period: params.get('period') ?? '', zone }
}

/**
 * 화면에 기간이 없을 때(내 정보 등) 쓸 가장 최근 기간. 화면에 기간이 있거나,
 * 기간 목록이 비었거나(반영된 결과 없음) 받지 못했으면 빈 글자다(Q-172).
 * 받지 못한 까닭이 403인지 서버 오류·연결 끊김인지는 chatPeriods가 가른다(Q-173).
 */
export function chatLatestPeriod(screenPeriod: string, periods: readonly { start: string }[] | undefined): string {
  if (screenPeriod !== '') return ''
  return periods?.[0]?.start ?? ''
}

/**
 * 챗봇이 쓰는 기간 (Q-172, Q-173).
 * - screen: 화면에 기간이 있다. 기간 목록은 쓰지 않는다
 * - loading: 기간 목록을 받는 중이다
 * - latest: 가장 최근 기간으로 묻는다
 * - none: 기간 목록을 받았는데 비었거나(반영된 결과 없음) 볼 권한이 없다(403). 기간 없이 묻는다(Q-172)
 * - failed: 기간 목록을 서버 오류나 연결 끊김 등으로 받지 못했다. 숫자 질문은 묻지 않는다(Q-173)
 */
export type ChatPeriods =
  | { status: 'screen' }
  | { status: 'loading' }
  | { status: 'latest'; start: string }
  | { status: 'none' }
  | { status: 'failed'; error: ApiError }

/**
 * 기간 목록 조회의 결과로 챗봇의 기간을 정한다. 받은 목록이 있으면 그것을 쓴다(뒤의 다시 받기가 실패해도).
 * 목록이 없고 오류면 403만 “기간 없음”이고, 그 밖은 받지 못한 것이다(Q-173).
 */
export function chatPeriods(
  screenPeriod: string,
  periods: readonly { start: string }[] | undefined,
  error: unknown,
): ChatPeriods {
  if (screenPeriod !== '') return { status: 'screen' }
  if (periods !== undefined) {
    const start = chatLatestPeriod(screenPeriod, periods)
    return start === '' ? { status: 'none' } : { status: 'latest', start }
  }
  if (error === null || error === undefined) return { status: 'loading' }
  const apiError = toApiError(error)
  if (apiError.status === 403) return { status: 'none' }
  return { status: 'failed', error: apiError }
}

/** 챗봇의 기간에서 묻는 데 쓸 가장 최근 기간. 없으면 빈 글자 */
export function chatPeriodStart(periods: ChatPeriods): string {
  return periods.status === 'latest' ? periods.start : ''
}

/**
 * 기간 목록을 받지 못했을 때 보일 오류. 문구는 “데이터를 불러오지 못했습니다”(요구사항 6절 “챗봇의 숫자 질문: 조회 실패”),
 * 추적 ID는 기간 목록 조회의 것을 남긴다.
 */
export function periodsFailedError(error: ApiError): ApiError {
  return new ApiError(error.status, error.code, { message: MESSAGES.LOAD_FAILED, trace_id: error.traceId })
}

/** 묻는 것. 질문 목록을 누른 것은 질문의 종류(kind)를 함께 둔다. */
export type ChatAsk = { questionId: string | number; kind?: string } | { text: string }

/**
 * 한 번 묻기의 결과. periodsFailed는 숫자 질문인데 기간 목록을 받지 못한 것이다.
 * 이때는 숫자나 “조건에 맞는 데이터가 없습니다”를 보이지 않고 실패 문구와 다시 시도를 보인다(Q-173).
 */
export type ChatOutcome = { kind: 'answer'; answer: ChatAnswer } | { kind: 'periodsFailed'; error: ApiError }

/**
 * 챗봇에 한 번 묻는다(Q-172, Q-173).
 * - 기간 목록을 받지 못했고 숫자 질문을 눌렀으면 서버에 묻지 않는다
 * - 뜻·필터 질문과 글 질문은 기간 없이 묻는다. 글 질문은 서버가 고르므로, 서버가 숫자 질문으로 골라
 *   기간 없는 결과 없음(NO_DATA, period 없음)이 오면 그것도 받지 못한 것으로 보인다
 * - 단, 그 결과 없음이 “반영된 결과가 없습니다…”(Q-224)이면 받지 못한 것이 아니라 서버의 그 글을 보인다
 *   (설계 4.7절, 요구사항 6절 591행)
 * - 그 밖은 받은 답 그대로. 묻기의 오류는 그대로 던진다
 */
export async function chatAsk(
  ask: ChatAsk,
  condition: ScreenCondition,
  periods: ChatPeriods,
  send: (body: AskBody) => Promise<ChatAnswer>,
): Promise<ChatOutcome> {
  if (periods.status === 'failed' && 'questionId' in ask && ask.kind === 'NUMBER') {
    return { kind: 'periodsFailed', error: periodsFailedError(periods.error) }
  }
  const target = 'questionId' in ask ? { questionId: ask.questionId } : { text: ask.text }
  const answer = await send(askBody(target, condition, chatPeriodStart(periods)))
  if (periods.status === 'failed' && answer.type === 'NO_DATA' && !answer.period && !isNoResultAnswer(answer)) {
    return { kind: 'periodsFailed', error: periodsFailedError(periods.error) }
  }
  return { kind: 'answer', answer }
}

/**
 * 묻는 것. 질문 목록을 누르면 question_id, 글로 물으면 text.
 * 화면에 기간이 없으면(내 정보 등) 가장 최근 기간으로 묻는다(FR-26: 최신 결과).
 * 그것도 없으면 period_start 없이 묻는다. 기간은 선택이다. 뜻·필터 질문은 그대로 답이 오고,
 * 숫자 질문은 NO_DATA “조건에 맞는 데이터가 없습니다”가 온다(설계 4.7절, Q-172).
 */
export function askBody(
  ask: { questionId: string | number } | { text: string },
  condition: ScreenCondition,
  latestPeriod: string,
): AskBody {
  const body: AskBody = 'questionId' in ask ? { question_id: ask.questionId } : { text: ask.text }
  const period = condition.period || latestPeriod
  if (period !== '') body.period_start = period
  if (condition.zone !== '') body.zone_id = condition.zone
  return body
}

/** 반영된 결과가 하나도 없을 때 숫자 질문의 답(서버 문구, 2026-12-10 Q-224). 대시보드·목록·기간 비교와 같은 글 */
export const NO_RESULT_ANSWER = `${MESSAGES.NO_RESULT}. ${MESSAGES.NO_RESULT_WAIT}`

/**
 * 결과 없음 답 옆에 “지금 조건: …” 줄을 보일지(요구사항 6절).
 * 반영된 결과가 하나도 없다는 답(Q-224)은 서버가 type을 NO_DATA 그대로 두고 text만 바꾸므로 글로 가려 숨긴다.
 * 옛 NO_DATA(“조건에 맞는 데이터가 없습니다”)는 그대로 보인다.
 */
export function showsCondition(answer: ChatAnswer): boolean {
  return answer.type === 'NO_DATA' && !isNoResultAnswer(answer)
}

/** 반영된 결과가 하나도 없다는 서버 답(Q-224)인지. type NO_DATA이고 text가 그 글이다(앞뒤 빈칸 무시) */
export function isNoResultAnswer(answer: ChatAnswer): boolean {
  return answer.type === 'NO_DATA' && answer.text.trim() === NO_RESULT_ANSWER
}

/**
 * 창 위와 “결과 없음” 답 옆에 보이는 지금 조건. 기간 없이 물었으면 “기간 없음”(Q-172).
 * 기간 목록을 받지 못했으면(periodsFailed) “기간 없음”이라고 하지 않는다(Q-173).
 */
export function conditionText(condition: ScreenCondition, latestPeriod: string, periodsFailed = false): string {
  const period = condition.period || latestPeriod
  const periodPart =
    period !== ''
      ? condition.period
        ? `기간 ${period}`
        : `기간 ${period} (가장 최근)`
      : periodsFailed
        ? '기간을 불러오지 못함'
        : '기간 없음'
  return `${periodPart} · ${condition.zone === '' ? '전체 구역' : `구역 ${condition.zone}`}`
}

/**
 * 숫자 답의 값과 단위. 비율(%)은 대시보드처럼 소수 둘째 자리로 반올림한다(화면과 같은 값, 더-08).
 * 값이 없으면 undefined
 */
export function answerValueText(answer: Pick<ChatAnswer, 'value' | 'unit'>): string | undefined {
  const { value, unit } = answer
  if (value === undefined || value === null || value === '') return undefined
  let text = String(value)
  if (unit === '%' && /^[+-]?\d+(\.\d+)?$/.test(text)) text = roundDecimal(text)
  // 대시보드처럼 단위를 붙여 쓴다(17.36%, 21건).
  return unit ? `${text}${unit}` : text
}

/** 숫자 답의 기간 */
export function answerPeriodText(answer: Pick<ChatAnswer, 'period'>): string | undefined {
  const period = answer.period
  return period ? `기간 ${period.start} ~ ${period.end} (끝 시각은 빼고 셈)` : undefined
}

/** 글로 묻는 칸. 빈칸뿐이면 묻지 않는다. */
export function askText(text: string): string | undefined {
  const trimmed = text.trim()
  return trimmed === '' ? undefined : trimmed
}

const KIND_NAMES: Record<string, string> = { MEANING: '뜻', FILTER: '필터', NUMBER: '숫자' }
const KIND_ORDER = ['MEANING', 'FILTER', 'NUMBER']

/** 질문 목록을 뜻·필터·숫자로 나눈다. 서버가 kind를 주지 않으면 한 묶음(이름 없음)이다. */
export function groupQuestions(questions: ChatQuestion[]): { name: string; questions: ChatQuestion[] }[] {
  if (!questions.some((question) => question.kind)) return questions.length ? [{ name: '', questions }] : []
  const kinds = [...new Set(questions.map((question) => question.kind ?? ''))].sort(
    (a, b) => rank(a) - rank(b),
  )
  return kinds.map((kind) => ({
    name: KIND_NAMES[kind] ?? kind,
    questions: questions.filter((question) => (question.kind ?? '') === kind),
  }))
}

function rank(kind: string): number {
  const at = KIND_ORDER.indexOf(kind)
  return at === -1 ? KIND_ORDER.length : at
}

/** 챗봇 창 안에서 Esc를 누르면 닫는다(NFR-08). 한글을 조합하는 중의 Esc는 조합만 끝내게 둔다. */
export function closesOnKey(key: string, composing: boolean): boolean {
  return key === 'Escape' && !composing
}
