import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { fetchMe, login, signup } from '../src/api/auth.ts'
import { clearCsrfToken, prepareCsrfToken, request, setLoginRequiredHandler } from '../src/api/client.ts'
import { ApiError, fieldMessage, noAnswerError, otherMessages } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { changePassword, saveProfile } from '../src/api/profile.ts'
import { clearsPassword, passwordLengthMessage } from '../src/lib/password.ts'

type Answer = { status: number; body?: unknown } | 'cut'
let calls: { path: string; init: RequestInit }[] = []
let sentToLogin = 0
const realFetch = globalThis.fetch

function serve(answers: Record<string, Answer>) {
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname
    calls.push({ path, init })
    const answer = answers[path] ?? 'cut'
    if (answer === 'cut') throw new TypeError('Failed to fetch')
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status })
  }) as typeof fetch
}

async function fails(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => assert.fail('실패해야 하는데 성공함'),
    (cause: unknown) => cause,
  )
  assert.ok(error instanceof ApiError)
  return error
}

const sentBody = (path: string) => JSON.parse(String(calls.find((call) => call.path === path)?.init.body))
const countOf = (path: string) => calls.filter((call) => call.path === path).length
const csrf: Answer = { status: 200, body: { csrf_token: 't1' } }
const unauth: Answer = { status: 401, body: { code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요' } }
const form = {
  login_id: 'user_1',
  display_name: '이름',
  email: 'a@b.co',
  phone: ' ',
  password: ' 빈칸도 남는 비밀번호 ',
  password_confirm: ' 빈칸도 남는 비밀번호 ',
}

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

test('로그인·가입 화면의 확인은 401이어도 로그인 화면으로 보내지 않는다', async () => {
  serve({ '/api/auth/me': unauth })
  await fails(fetchMe({ keepOn401: true }))
  assert.equal(sentToLogin, 0)
  await fails(fetchMe())
  assert.equal(sentToLogin, 1)
})

test('가입은 토큰 없이 보내고, 빈 휴대전화는 빼고, 비밀번호는 그대로 보낸다', async () => {
  serve({ '/api/auth/signup': { status: 201, body: { login_id: 'user_1' } } })
  await signup(form)
  assert.equal(calls.length, 1)
  assert.deepEqual(sentBody('/api/auth/signup'), {
    login_id: 'user_1',
    display_name: '이름',
    email: 'a@b.co',
    password: form.password,
    password_confirm: form.password,
  })
  calls = []
  await signup({ ...form, phone: '010-1234-5678' })
  assert.equal(sentBody('/api/auth/signup').phone, '010-1234-5678')
})

test('가입의 답을 못 받으면 저장됐는지 알 수 없다고 알린다', async () => {
  serve({ '/api/auth/signup': 'cut' })
  assert.equal((await fails(signup(form))).code, 'RESULT_UNKNOWN')
  assert.equal(calls.length, 1)
})

test('내 정보는 세 칸을 모두 보낸다. 빈 휴대전화도 보낸다', async () => {
  serve({ '/api/auth/csrf': csrf, '/api/me': { status: 200, body: {} } })
  await saveProfile({ display_name: '이름', email: 'a@b.co', phone: '' })
  assert.deepEqual(sentBody('/api/me'), { display_name: '이름', email: 'a@b.co', phone: '' })
})

test('아이디·이메일 중복과 현재 비밀번호 다름은 field가 없어도 그 칸에 붙는다', async () => {
  const cases: [string, number, string][] = [
    ['DUPLICATE_LOGIN_ID', 409, 'login_id'],
    ['DUPLICATE_EMAIL', 409, 'email'],
    ['CURRENT_PASSWORD_MISMATCH', 400, 'current_password'],
  ]
  for (const [code, status, field] of cases) {
    const error = new ApiError(status, code, { message: '칸 문구' })
    assert.equal(fieldMessage(error, field), '칸 문구')
    assert.deepEqual(otherMessages(error, [field]), [])
    assert.deepEqual(otherMessages(error, ['other']), ['칸 문구'])
  }
  const withField = new ApiError(409, 'DUPLICATE_EMAIL', { message: '칸 문구', field: 'email' })
  assert.equal(fieldMessage(withField, 'email'), '칸 문구')
})

test('칸이 없는 409는 폼의 알림에 보인다', () => {
  const error = new ApiError(409, 'VERSION_CONFLICT', { message: '먼저 처리함' })
  assert.deepEqual(otherMessages(error, ['email']), ['먼저 처리함'])
})

test('받아 둔 토큰을 쓰고, 받는 중이면 함께 기다린다', async () => {
  serve({ '/api/auth/csrf': csrf, '/api/me/password': { status: 204 } })
  prepareCsrfToken()
  const body = { current_password: 'a', new_password: 'b', new_password_confirm: 'b' }
  await Promise.all([changePassword(body), changePassword(body)])
  assert.equal(countOf('/api/auth/csrf'), 1)
  assert.equal((calls.at(-1)?.init.headers as Record<string, string>)['X-CSRF-Token'], 't1')
})

test('미리 받다가 실패해도 조용하고, 저장할 때 다시 받는다', async () => {
  serve({ '/api/auth/csrf': unauth })
  prepareCsrfToken()
  await new Promise((resolve) => setTimeout(resolve))
  assert.equal(sentToLogin, 0)
  serve({ '/api/auth/csrf': csrf, '/api/x': { status: 204 } })
  await request('/api/x', { method: 'POST' })
  assert.equal(countOf('/api/x'), 1)
})

test('다시 로그인하면 앞의 토큰은 쓰지 않는다', async () => {
  serve({ '/api/auth/csrf': csrf, '/api/x': { status: 204 } })
  prepareCsrfToken()
  serve({ '/api/auth/csrf': { status: 200, body: { csrf_token: 't2' } }, '/api/x': { status: 204 } })
  prepareCsrfToken()
  await request('/api/x', { method: 'POST' })
  assert.equal((calls.at(-1)?.init.headers as Record<string, string>)['X-CSRF-Token'], 't2')
})

test('저장하려고 토큰을 받다가 난 오류: 401은 로그인 화면, 500은 저장 문구', async () => {
  serve({ '/api/auth/csrf': unauth })
  await fails(request('/api/x', { method: 'POST' }))
  assert.equal(sentToLogin, 1)
  serve({ '/api/auth/csrf': { status: 500, body: { code: 'INTERNAL_ERROR', message: '데이터를 불러오지 못했습니다', trace_id: 'x' } } })
  const error = await fails(request('/api/x', { method: 'POST' }))
  assert.deepEqual([error.message, error.traceId], ['저장하지 못했습니다. 잠시 후 다시 시도하세요', 'x'])
  assert.equal(countOf('/api/x'), 0)
})

test('비밀번호 길이는 12~128자. 빈칸도 이모지도 한 글자다', () => {
  const wrong = '비밀번호는 12~128자로 입력하세요'
  assert.equal(passwordLengthMessage(''), undefined)
  assert.equal(passwordLengthMessage('a'.repeat(11)), wrong)
  assert.equal(passwordLengthMessage('a'.repeat(12)), undefined)
  assert.equal(passwordLengthMessage(' '.repeat(12)), undefined)
  assert.equal(passwordLengthMessage('😀'.repeat(11)), wrong)
  assert.equal(passwordLengthMessage('😀'.repeat(128)), undefined)
  assert.equal(passwordLengthMessage('a'.repeat(129)), wrong)
})

test('비밀번호 칸을 비우는 때 (요구사항 6절)', () => {
  const error = (status: number) => new ApiError(status, 'X', { message: 'm' })
  const cleared = (rule: (cause: ApiError) => boolean) => [400, 401, 403, 409, 429, 500].filter((s) => rule(error(s)))
  assert.deepEqual(cleared(clearsPassword.login), [500])
  // 403(권한 없음 등)은 쓴 비밀번호를 남긴다(설계 5.2절 “그 밖의 403”, 재점검 E2-11)
  assert.deepEqual(cleared(clearsPassword.signup), [400, 401, 409, 429, 500])
  assert.deepEqual(cleared(clearsPassword.change), [400, 500])
  assert.deepEqual(cleared(clearsPassword.issue), [400, 401, 409, 429, 500])
  for (const rule of Object.values(clearsPassword)) {
    assert.equal(rule(noAnswerError(true)), false)
    assert.equal(rule(noAnswerError(false)), false)
  }
})

test('Q-125: 로그인 빈칸의 400은 그 칸에 “필수 항목입니다”를 보이고 비밀번호 칸을 비우지 않는다', async () => {
  const required = '필수 항목입니다'
  serve({
    '/api/auth/login': {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: required,
        field: 'login_id',
        errors: [
          { field: 'login_id', message: required },
          { field: 'password', message: required },
        ],
      },
    },
  })
  const both = await fails(login('', ''))
  assert.equal(both.status, 400)
  assert.equal(fieldMessage(both, 'login_id'), required)
  assert.equal(fieldMessage(both, 'password'), required)
  // 칸 아래에 보였으므로 폼 아래에 또 보이지 않는다.
  assert.deepEqual(otherMessages(both, ['login_id', 'password']), [])
  assert.equal(clearsPassword.login(both), false)

  serve({
    '/api/auth/login': { status: 400, body: { code: 'VALIDATION_ERROR', message: required, field: 'login_id' } },
  })
  const idOnly = await fails(login('', '쓴 비밀번호'))
  assert.equal(fieldMessage(idOnly, 'login_id'), required)
  assert.equal(fieldMessage(idOnly, 'password'), undefined)
  assert.equal(clearsPassword.login(idOnly), false)
  // 빈칸도 화면에서 막지 않고 서버에 보낸다(틀린 횟수는 서버가 세지 않음).
  assert.deepEqual(JSON.parse(String(calls.at(-1)?.init.body)), { login_id: '', password: '쓴 비밀번호' })
})

test('Q-123: 로그인 401·429는 비밀번호 칸을 비우지 않는다', async () => {
  serve({ '/api/auth/login': { status: 401, body: { code: 'LOGIN_FAILED', message: '아이디 또는 비밀번호가 다릅니다' } } })
  assert.equal(clearsPassword.login(await fails(login('user_1', 'x'))), false)
  serve({
    '/api/auth/login': { status: 429, body: { code: 'LOGIN_LOCKED', message: '잠김', retry_after_seconds: 60 } },
  })
  assert.equal(clearsPassword.login(await fails(login('user_1', 'x'))), false)
})

test('Q-121·122: 가입과 비밀번호 변경의 답이 없으면 6절의 문구만 보이고 비밀번호까지 남긴다', async () => {
  const text = '저장됐는지 알 수 없습니다. 지금 상태를 확인해 주세요'
  assert.equal(MESSAGES.RESULT_UNKNOWN, text)
  serve({ '/api/auth/signup': 'cut' })
  const joined = await fails(signup(form))
  assert.equal(joined.message, text)
  assert.equal(clearsPassword.signup(joined), false)
  serve({ '/api/auth/csrf': csrf, '/api/me/password': 'cut' })
  const changed = await fails(
    changePassword({ current_password: 'a'.repeat(12), new_password: 'b'.repeat(12), new_password_confirm: 'b'.repeat(12) }),
  )
  assert.equal(changed.code, 'RESULT_UNKNOWN')
  assert.equal(changed.message, text)
  assert.equal(clearsPassword.change(changed), false)
  assert.equal(countOf('/api/me/password'), 1)
})
