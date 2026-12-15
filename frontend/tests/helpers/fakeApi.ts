// 흉내 서버. 열쇠는 `방법 주소`(물음표 뒤까지). CSRF 토큰은 늘 준다. 'cut'은 답을 받지 못한 것이다.
import assert from 'node:assert/strict'
import { afterEach, beforeEach } from 'node:test'
import { clearCsrfToken, setLoginRequiredHandler } from '../../src/api/client.ts'
import { ApiError } from '../../src/api/errors.ts'

export type Answer = { status: number; body?: unknown } | 'cut'

export interface Call {
  method: string
  path: string
  body: unknown
  csrf: string | null
}

export const calls: Call[] = []
const realFetch = globalThis.fetch

export function serve(answers: Record<string, Answer>) {
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const path = decodeURIComponent(url.pathname + url.search).replaceAll('+', ' ')
    const method = init.method ?? 'GET'
    if (url.pathname === '/api/auth/csrf') return new Response(JSON.stringify({ csrf_token: 't1' }), { status: 200 })
    const headers = new Headers(init.headers)
    calls.push({
      method,
      path,
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
      csrf: headers.get('X-CSRF-Token'),
    })
    const answer = answers[`${method} ${path}`] ?? 'cut'
    if (answer === 'cut') throw new TypeError('Failed to fetch')
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status })
  }) as typeof fetch
}

export async function fails(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => assert.fail('실패해야 하는데 성공함'),
    (cause: unknown) => cause,
  )
  assert.ok(error instanceof ApiError)
  return error
}

/** 시험마다 부른 기록과 CSRF 토큰을 비우고, 끝나면 진짜 fetch로 되돌린다. */
export function useFakeApi() {
  beforeEach(() => {
    calls.length = 0
    clearCsrfToken()
    setLoginRequiredHandler(() => {})
  })
  afterEach(() => {
    globalThis.fetch = realFetch
  })
}
