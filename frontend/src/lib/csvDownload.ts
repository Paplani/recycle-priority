// 목록·대기 목록 CSV 받기의 규칙 (설계 5.2절 “CSV 받기 공통”, FR-33, Q-248~252·290·292·294)
import type { Download } from '../api/client.ts'
import { ApiError, isLoginRequired, isServerTrouble, withServerErrorMessage } from '../api/errors.ts'
import { MESSAGES, oldPeriodQuestion } from '../api/messages.ts'

/** 받은 것: 파일이거나, 받을 줄이 0줄(서버가 파일 대신 `{"row_count": 0}`을 줌) */
export type CsvAnswer = { kind: 'file'; blob: Blob; name: string } | { kind: 'empty' }

/**
 * `Content-Disposition`의 `filename*=UTF-8''…`를 풀어 그대로 쓴다. 화면이 이름을 만들지 않는다(설계 4.9절).
 * 읽을 수 없으면 빈 글자(브라우저가 이름을 정한다).
 */
export function csvFileName(disposition: string | null): string {
  const raw = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '')?.[1]
  if (raw === undefined) return ''
  try {
    return decodeURIComponent(raw.trim())
  } catch {
    return ''
  }
}

/** 200이어도 파일과 JSON을 `Content-Type`으로 가른다. 정한 모양이 아니면 파일을 만들지 못한 것으로 본다. */
async function readAnswer({ blob, contentType, disposition }: Download): Promise<CsvAnswer> {
  const type = contentType.split(';')[0]!.trim().toLowerCase()
  if (type === 'text/csv') return { kind: 'file', blob, name: csvFileName(disposition) }
  if (type === 'application/json') {
    const data = JSON.parse(await blob.text()) as { row_count?: unknown } | null
    if (data?.row_count === 0) return { kind: 'empty' }
  }
  throw new Error('CSV도 0줄도 아닌 답')
}

/** 서버 오류(500)면 “파일을 만들지 못했습니다. …”로 바꾼다. 문의 번호는 남긴다. 다른 오류는 서버 문구 그대로 */
export async function receiveCsv(work: Promise<Download>): Promise<CsvAnswer> {
  const answer = await withServerErrorMessage(work, MESSAGES.CSV_FAILED)
  try {
    return await readAnswer(answer)
  } catch {
    throw new ApiError(500, 'INTERNAL_ERROR', { message: MESSAGES.CSV_FAILED })
  }
}

/** 본 뒤 같은 기간이 다른 내용으로 다시 반영됨. 목록을 다시 불러온다(Q-250). */
export function isResultChanged(error: ApiError): boolean {
  return error.code === 'RESULT_CHANGED'
}

interface NoteInput {
  /** 그 메뉴의 다운로드 권한이 지금 있는지 */
  allowed: boolean
  /** 받을 줄이 0줄인지(보이는 목록이 0줄이거나 서버가 0줄이라고 함) */
  empty: boolean
  error: ApiError | null
}

export interface CsvNotes {
  /** 단추 옆에 보일 오류. 없으면 null */
  error: ApiError | null
  /** 오류 아래의 “받을 줄이 없습니다” */
  noRows: boolean
  /** “다시 시도” 단추(500·연결 끊김) */
  canRetry: boolean
}

/**
 * 단추 옆에 무엇을 보일지. 한 줄이고, 409 뒤 다시 불러온 목록이 0줄일 때만 두 줄이다(Q-294).
 * 단추가 숨으면(권한 없음) “받을 줄이 없습니다”는 보이지 않는다. 401은 로그인 화면으로 가는 중이라 문구가 없다.
 */
export function csvNotes({ allowed, empty, error }: NoteInput): CsvNotes {
  const noRows = allowed && empty
  const shown = error && !isLoginRequired(error) && (!noRows || isResultChanged(error)) ? error : null
  return { error: shown, noRows, canRetry: shown !== null && allowed && isServerTrouble(shown) }
}

/** 고른 기간이 가장 최근 기간이 아닐 때의 확인창 글(Q-273). 물을 것이 없으면 null */
export function oldPeriodText(period: string, latest: { start: string; end: string }): string | null {
  return period === latest.start ? null : oldPeriodQuestion(`${latest.start} ~ ${latest.end}`)
}
