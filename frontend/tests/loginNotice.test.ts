// 401을 받아 로그인 화면으로 갈 때 붙이는 글(설계 5.2절 오류 표의 401 세 줄, 요구사항 6절, Q-190·Q-191, 사용자 입장 QA P-8).
// main.tsx와 같이 setLoginRequiredHandler에 leaveAfter401을 잇고, 흉내 fetch로 401을 받아 로그인 화면으로 옮긴 횟수와 글을 본다.
// 챗봇 묻기의 401에 붙일 글은 아직 정하지 않아(사용자에게 묻는 중) 여기서 보지 않는다.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { fetchMe, login } from '../src/api/auth.ts'
import { clearCsrfToken, request, setLoginRequiredHandler } from '../src/api/client.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { isSignedInHere, markSignedOut } from '../src/auth/loginNotice.ts'
import { leaveAfter401, logoutHere } from '../src/auth/session.ts'

type Answer = { status: number; body?: unknown }
const realFetch = globalThis.fetch
const me = { user: { id: 1, login_id: 'user_1', display_name: '이름', role: 'USER' }, menus: [], first_path: '/dashboard' }
const unauth: Answer = { status: 401, body: { code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요' } }
const csrf: Answer = { status: 200, body: { csrf_token: 't1' } }

/** 로그인 화면으로 옮긴 것(붙인 글, 없으면 undefined) */
let moves: (string | undefined)[] = []
/** 지금 화면의 주소. 로그인 화면으로 옮기면 /login이 된다. */
let path = '/dashboard'
/** 옮기기를 늦출 때 쓴다(함께 온 401을 보려고). */
let hold: Promise<void> | null = null

function serve(answers: Record<string, Answer>) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const answer = answers[new URL(String(input)).pathname]
    if (answer === undefined) throw new TypeError('Failed to fetch')
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status })
  }) as typeof fetch
}

/** 실패를 삼키고, 로그인 화면으로 옮기는 일이 끝날 때까지 기다린다. */
async function settle(promise: Promise<unknown>): Promise<void> {
  await promise.catch(() => {})
  for (let turn = 0; turn < 20; turn += 1) await new Promise((done) => setTimeout(done, 0))
}

beforeEach(() => {
  moves = []
  path = '/dashboard'
  hold = null
  markSignedOut()
  clearCsrfToken()
  // main.tsx와 같은 연결
  setLoginRequiredHandler(({ saves }) => {
    void leaveAfter401(saves, path, async (notice) => {
      if (hold) await hold
      moves.push(notice)
      path = '/login'
    })
  })
})
afterEach(() => {
  globalThis.fetch = realFetch
})

test('Q-190: 새로 연 창(이 창에서 로그인 정보를 받기 전)의 401은 문구 없이 로그인 화면으로 간다', async () => {
  serve({ '/api/auth/me': unauth })
  await settle(fetchMe())
  assert.deepEqual(moves, [undefined])
  assert.equal(isSignedInHere(), false)
})

test('Q-190: 로그인 정보를 받은 뒤 조회(GET)의 401은 “다시 로그인해 주세요”', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/bins': unauth })
  await fetchMe()
  assert.equal(isSignedInHere(), true)
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [MESSAGES.LOGIN_AGAIN])
  // 로그인 화면으로 가면 표시가 지워진다.
  assert.equal(isSignedInHere(), false)
})

test('Q-191: 로그인 정보를 받은 뒤 저장·보내기(POST)의 401은 “로그인이 끝나 보내지 못했습니다”', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/auth/csrf': csrf, '/api/presets': unauth })
  await fetchMe()
  await settle(request('/api/presets', { method: 'POST', body: { name: '조건' } }))
  assert.deepEqual(moves, [MESSAGES.LOGIN_ENDED_UNSENT])
})

test('Q-191: 저장하려고 토큰을 받다가 401이어도 “로그인이 끝나 보내지 못했습니다”', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/auth/csrf': unauth })
  await fetchMe()
  await settle(request('/api/presets', { method: 'POST', body: { name: '조건' } }))
  assert.deepEqual(moves, [MESSAGES.LOGIN_ENDED_UNSENT])
})

test('Q-190: 로그인한 답을 받은 뒤의 조회 401도 “다시 로그인해 주세요”', async () => {
  serve({ '/api/auth/login': { status: 200, body: me }, '/api/bins': unauth })
  await login('user_1', '비밀번호는 시험용')
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [MESSAGES.LOGIN_AGAIN])
})

test('사용자 입장 QA P-8: 스스로 로그아웃한 뒤 다시 불린 조회의 401에는 문구를 붙이지 않는다', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/auth/csrf': csrf, '/api/auth/logout': { status: 204 }, '/api/bins': unauth })
  await fetchMe()
  await logoutHere()
  assert.equal(isSignedInHere(), false)
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [undefined])
})

test('로그아웃이 401 밖의 이유로 실패하면 로그인 표시를 되돌려, 그 뒤 조회 401에는 문구가 붙는다', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/auth/csrf': csrf, '/api/auth/logout': { status: 500, body: { code: 'INTERNAL_ERROR', message: 'x' } }, '/api/bins': unauth })
  await fetchMe()
  await assert.rejects(logoutHere())
  assert.equal(isSignedInHere(), true)
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [MESSAGES.LOGIN_AGAIN])
})

test('함께 온 401은 처음 것 하나만 로그인 화면으로 옮긴다(뒤의 것이 앞의 글을 지우지 않게)', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/a': unauth, '/api/b': unauth, '/api/c': unauth })
  await fetchMe()
  let release = () => {}
  hold = new Promise((done) => {
    release = done
  })
  const sent = [request('/api/a'), request('/api/b'), request('/api/c')].map((one) => one.catch(() => {}))
  await Promise.all(sent)
  release()
  await settle(Promise.resolve())
  assert.deepEqual(moves, [MESSAGES.LOGIN_AGAIN])
})

test('이미 로그인 화면에 있으면 문구 없는 401로 다시 옮기지 않는다. 문구가 있는 401은 옮긴다', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/bins': unauth })
  path = '/login'
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [])
  // 가입 화면도 같다.
  path = '/signup'
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [])
  // 로그인 정보를 받은 뒤(이 창에서 다시 로그인함)라면 글을 붙여 옮긴다.
  path = '/login'
  await fetchMe()
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [MESSAGES.LOGIN_AGAIN])
})

test('401로 로그인 화면에 간 뒤 늦게 온 401은 다시 옮기지 않는다(붙인 글이 남는다)', async () => {
  serve({ '/api/auth/me': { status: 200, body: me }, '/api/bins': unauth })
  await fetchMe()
  await settle(request('/api/bins'))
  await settle(request('/api/bins'))
  assert.deepEqual(moves, [MESSAGES.LOGIN_AGAIN])
})
