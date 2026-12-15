// 챗봇 (설계 4.7절, FR-26). 외부 AI 없이 정해진 질문 11개에 서버가 답한다.
import { request } from './client.ts'
import { withServerErrorMessage } from './errors.ts'
import { MESSAGES } from './messages.ts'

/** 질문 하나. kind는 뜻(MEANING)·필터(FILTER)·숫자(NUMBER). 서버가 주지 않으면 나누지 않고 보인다. */
export interface ChatQuestion {
  id: string | number
  text: string
  kind?: string
}

export type ChatAnswerType = 'ANSWER' | 'NO_DATA' | 'UNKNOWN'

/** 답. 숫자 답은 값·단위·기간을 함께 준다. 모르는 질문이면 질문 목록을 준다. */
export interface ChatAnswer {
  type: ChatAnswerType
  text: string
  /** 숫자. 소수는 글자로 온다(설계 4.1절). */
  value?: string | number | null
  unit?: string | null
  period?: { start: string; end: string } | null
  questions?: ChatQuestion[] | null
}

/**
 * 질문 목록을 누르면 question_id, 글로 물으면 text. 기간·구역은 지금 화면의 조건.
 * 기간(period_start)은 선택이다. 숫자 질문에만 쓰고, 없으면 숫자 질문은 NO_DATA다(설계 4.7절, Q-172).
 */
export interface AskBody {
  question_id?: string | number
  text?: string
  period_start?: string
  zone_id?: string
}

/** 목록이 그대로 오든 `{items}`·`{questions}`로 오든 읽는다(서버와 맞출 것). */
export function questionItems(answer: unknown): ChatQuestion[] {
  if (Array.isArray(answer)) return answer as ChatQuestion[]
  const data = answer as { items?: unknown; questions?: unknown } | null
  const items = data?.items ?? data?.questions
  return Array.isArray(items) ? (items as ChatQuestion[]) : []
}

interface Options {
  signal?: AbortSignal
}

export async function fetchQuestions(options: Options = {}): Promise<ChatQuestion[]> {
  return questionItems(await request<unknown>('/api/chatbot/questions', options))
}

/**
 * 묻기. 저장하는 요청이 아니므로 답을 받지 못하면 “서버에 연결할 수 없습니다”(다시 시도할 수 있음).
 * 서버 오류면 요구사항 6절의 “데이터를 불러오지 못했습니다”를 보인다. 추적 ID는 남긴다.
 */
export function askChatbot(body: AskBody, options: Options = {}): Promise<ChatAnswer> {
  return withServerErrorMessage(
    request<ChatAnswer>('/api/chatbot/ask', { ...options, method: 'POST', body, saves: false }),
    MESSAGES.LOAD_FAILED,
  )
}
