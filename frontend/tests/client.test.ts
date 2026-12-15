import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { login, logout } from '../src/api/auth.ts'
import { clearCsrfToken, request, setLoginRequiredHandler } from '../src/api/client.ts'
import { ApiError, fieldMessage, otherMessages } from '../src/api/errors.ts'

interface Call {
  url: string
  init: RequestInit
}
let calls: Call[] = []
let sentToLogin = 0
const realFetch = globalThis.fetch

type Answer = { status: number; body?: unknown; text?: string } | 'cut'

function serve(answers: Record<string, Answer>) {
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(input), init })
    const answer = answers[new URL(String(input)).pathname]
    if (answer === undefined || answer === 'cut') throw new TypeError('Failed to fetch')
    const text = answer.text ?? (answer.body === undefined ? null : JSON.stringify(answer.body))
    return new Response(text, { status: answer.status })
  }) as typeof fetch
}

async function fails(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof ApiError)
    return error
  }
  throw new assert.AssertionError({ message: '실패해야 하는데 성공함' })
}

const csrf: Answer = { status: 200, body: { csrf_token: 't1' } }

beforeEach(() => {
  calls = []
  sentToLogin = 0
  clearCsrfToken()
  setLoginRequiredHandler(() => {
    sentToLogin += 1
  })
})
afterEach(() => {
  globalThis.fetch = realFetch
})

test('서버가 꺼지면 NETWORK, 서버 오류면 INTERNAL_ERROR로 나눈다', async () => {
  serve({ '/api/a': 'cut', '/api/b': { status: 500, body: { code: 'INTERNAL_ERROR', message: '데이터를 불러오지 못했습니다', trace_id: 'abc' } } })
  const off = await fails(request('/api/a'))
  assert.deepEqual([off.status, off.code, off.message], [0, 'NETWORK', '서버에 연결할 수 없습니다'])
  const broken = await fails(request('/api/b'))
  assert.deepEqual([broken.status, broken.code, broken.traceId], [500, 'INTERNAL_ERROR', 'abc'])
})

test('정한 모양이 아닌 답은 서버 오류로 다룬다', async () => {
  serve({ '/api/a': { status: 502, text: '<html>' }, '/api/b': { status: 200, text: '<html>' }, '/api/c': { status: 200, text: '<html>' }, '/api/auth/csrf': csrf })
  assert.equal((await fails(request('/api/a'))).message, '데이터를 불러오지 못했습니다')
  assert.equal((await fails(request('/api/b'))).code, 'INTERNAL_ERROR')
  assert.equal((await fails(request('/api/c', { method: 'POST' }))).code, 'RESULT_UNKNOWN')
})

test('저장 요청의 답을 못 받으면 RESULT_UNKNOWN이고 다시 보내지 않는다', async () => {
  serve({ '/api/auth/csrf': csrf, '/api/x': 'cut' })
  assert.equal((await fails(request('/api/x', { method: 'POST', body: {} }))).code, 'RESULT_UNKNOWN')
  assert.equal(calls.filter((c) => c.url.endsWith('/api/x')).length, 1)
})

test('토큰을 못 받았거나 저장이 아닌 요청이면 NETWORK', async () => {
  serve({ '/api/x': 'cut' })
  assert.equal((await fails(request('/api/x', { method: 'PUT' }))).code, 'NETWORK')
  assert.equal(calls.some((c) => c.url.endsWith('/api/x')), false)
  assert.equal((await fails(request('/api/x', { method: 'POST', csrf: false, saves: false }))).code, 'NETWORK')
})

test('CSRF 토큰은 한 번 받아 쓰고, 쿠키를 함께 보낸다', async () => {
  serve({ '/api/auth/csrf': csrf, '/api/x': { status: 204 } })
  assert.equal(await request('/api/x', { method: 'DELETE' }), undefined)
  await request('/api/x', { method: 'DELETE' })
  assert.equal(calls.length, 3)
  const last = calls[2]!.init
  assert.equal((last.headers as Record<string, string>)['X-CSRF-Token'], 't1')
  assert.equal(last.credentials, 'include')
})

test('CSRF가 틀리면 저절로 다시 하지 않는다', async () => {
  serve({ '/api/auth/csrf': csrf, '/api/x': { status: 403, body: { code: 'CSRF_INVALID', message: 'm' } } })
  assert.equal((await fails(request('/api/x', { method: 'POST' }))).code, 'CSRF_INVALID')
  assert.equal(calls.length, 2)
  assert.equal(sentToLogin, 0)
})

test('401은 로그인 화면으로 보내지만 로그인 실패는 머문다', async () => {
  const unauth: Answer = { status: 401, body: { code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요' } }
  serve({ '/api/a': unauth, '/api/login': { status: 401, body: { code: 'LOGIN_FAILED', message: 'm' } } })
  await fails(request('/api/a'))
  assert.equal(sentToLogin, 1)
  await fails(request('/api/a', { keepOn401: true }))
  await fails(request('/api/login', { method: 'POST', csrf: false, saves: false }))
  assert.equal(sentToLogin, 1)
})

test('조건과 auto=1을 주소에 붙이고 빈 값은 뺀다', async () => {
  serve({ '/api/a': { status: 200, body: { ok: 1 } } })
  await request('/api/a', { auto: true, query: { period_start: '2026-11-28 00:00:00', zone: '', page: 1 } })
  const params = new URL(calls[0]!.url).searchParams
  assert.deepEqual([...params.keys()], ['period_start', 'page', 'auto'])
  assert.equal(params.get('auto'), '1')
})

test('400의 문구는 그 칸에만 붙는다', async () => {
  serve({ '/api/a': { status: 400, body: { code: 'VALIDATION_ERROR', message: '칸 문구', field: 'email' } } })
  const error = await fails(request('/api/a'))
  assert.equal(fieldMessage(error, 'email'), '칸 문구')
  assert.equal(fieldMessage(error, 'phone'), undefined)
})

test('여러 칸이 틀리면 칸마다 문구가 붙고, 화면에 없는 칸의 문구만 따로 남는다', async () => {
  const errors = [
    { field: 'email', message: '이메일 문구' },
    { field: 'phone', message: '전화 문구' },
    { field: 'extra', message: '남은 문구' },
  ]
  serve({ '/api/a': { status: 400, body: { code: 'VALIDATION_ERROR', message: '이메일 문구', field: 'email', errors } } })
  const error = await fails(request('/api/a'))
  assert.equal(fieldMessage(error, 'email'), '이메일 문구')
  assert.equal(fieldMessage(error, 'phone'), '전화 문구')
  assert.equal(fieldMessage(error, 'name'), undefined)
  assert.deepEqual(otherMessages(error, ['email', 'phone']), ['남은 문구'])
  assert.deepEqual(otherMessages(error, ['email', 'phone', 'extra']), [])
})

test('칸이 없는 400과 파일의 줄 오류는 칸에 붙지 않는다', async () => {
  const errors = [{ row: 3, field: 'email', message: '3행 문구' }]
  serve({
    '/api/a': { status: 400, body: { code: 'VALIDATION_ERROR', message: '전체 문구' } },
    '/api/b': { status: 400, body: { code: 'ROW_INVALID', message: '줄 문구', errors, error_count: 1 } },
  })
  const plain = await fails(request('/api/a'))
  assert.deepEqual(otherMessages(plain, ['email']), ['전체 문구'])
  const rows = await fails(request('/api/b'))
  assert.equal(fieldMessage(rows, 'email'), undefined)
  assert.deepEqual(otherMessages(rows, ['email']), ['줄 문구'])
})

test('로그인과 로그아웃의 500은 정한 문구와 추적 ID로 바뀐다', async () => {
  const broken: Answer = { status: 500, body: { code: 'INTERNAL_ERROR', message: '저장하지 못했습니다. 잠시 후 다시 시도하세요', trace_id: 'abc' } }
  serve({ '/api/auth/csrf': csrf, '/api/auth/login': broken, '/api/auth/logout': broken })
  const onLogin = await fails(login('a', 'b'))
  assert.deepEqual([onLogin.message, onLogin.traceId], ['로그인하지 못했습니다. 잠시 후 다시 시도하세요', 'abc'])
  const onLogout = await fails(logout())
  assert.deepEqual([onLogout.message, onLogout.traceId], ['로그아웃하지 못했습니다. 잠시 후 다시 시도하세요', 'abc'])
})

test('로그아웃하려고 토큰을 받다가 난 500도 로그아웃 문구다', async () => {
  serve({ '/api/auth/csrf': { status: 500, body: { code: 'INTERNAL_ERROR', message: '데이터를 불러오지 못했습니다', trace_id: 'x' } } })
  assert.equal((await fails(logout())).message, '로그아웃하지 못했습니다. 잠시 후 다시 시도하세요')
})

test('로그인 실패, 잠김, 연결 안 됨의 문구는 바꾸지 않는다', async () => {
  serve({ '/api/auth/login': { status: 401, body: { code: 'LOGIN_FAILED', message: '실패 문구' } } })
  assert.equal((await fails(login('a', 'b'))).message, '실패 문구')
  serve({ '/api/auth/login': { status: 429, body: { code: 'LOGIN_LOCKED', message: '잠김 문구', retry_after_seconds: 60 } } })
  assert.equal((await fails(login('a', 'b'))).retryAfterSeconds, 60)
  serve({ '/api/auth/login': 'cut' })
  assert.equal((await fails(login('a', 'b'))).code, 'NETWORK')
})
