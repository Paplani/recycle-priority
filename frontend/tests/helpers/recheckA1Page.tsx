// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 A1(비밀번호·로그인 문구)의 화면 시험용 화면.
//   Q-216 답을 못 받은 뒤 다시 보낸 가입·비밀번호 변경의 덧붙인 문구, Q-217 로그인 잠김의 남은 시간,
//   Q-219 입력 오류로 비운 비밀번호 칸의 한 줄 문구·색·첫 틀린 칸 포커스.
// tests/recheckA1.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면(가입, 로그인, 비밀번호 변경, 회원 등록)을 넣는다. 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { MemberNewPage } from '../../src/pages/admin/MemberNewPage.tsx'
import { LoginPage } from '../../src/pages/LoginPage.tsx'
import { MePasswordPage } from '../../src/pages/MePasswordPage.tsx'
import { SignupPage } from '../../src/pages/SignupPage.tsx'
import '../../src/styles.css'
import { waitFor } from './waitFor.ts'

const mode = location.hash.slice(1)

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})

const ME = {
  user: { id: 2, login_id: 'admin01', display_name: '시험 관리자', role: 'ADMIN' },
  menus: [{ code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE'] }],
  first_path: '/admin/members',
}
if (mode !== 'signup' && !mode.startsWith('lock')) queryClient.setQueryData(['me'], ME)

type Answer = { status: number; body?: unknown } | 'cut'
/** 저장 요청의 답. 할 일이 단계마다 바꾼다. */
let saveAnswer: Answer = 'cut'
/** 받은 요청(방법 주소)마다 횟수 */
const got: Record<string, number> = {}

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(answer: Answer): Response {
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') return reply({ status: 200, body: { csrf_token: 't1' } })
  const key = `${method} ${url.pathname}`
  got[key] = (got[key] ?? 0) + 1
  if (method !== 'GET') return reply(saveAnswer)
  if (url.pathname === '/api/auth/me') return reply({ status: 200, body: ME })
  return reply('cut')
}) as typeof fetch

function Root() {
  return <Outlet />
}

const START: Record<string, string> = {
  signup: '/signup',
  signupPlain: '/signup',
  password: '/me/password',
  member: '/admin/members/new',
  lock: '/login',
  lockEnd: '/login',
}

const router = createMemoryRouter(
  [
    {
      element: <Root />,
      children: [
        { path: '/signup', element: <SignupPage /> },
        { path: '/login', element: <LoginPage /> },
        {
          element: <Layout />,
          children: [
            { path: '/me/password', element: <MePasswordPage /> },
            { path: '/admin/members/new', element: <MemberNewPage />, handle: { menu: 'MEMBERS', area: 'ADMIN' } as RouteHandle },
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/signup'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

// ---- 도우미 ----

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]
const field = (name: string) => $<HTMLInputElement>(`[name="${name}"]`)!
/** React가 받는 방식으로 칸에 글을 넣는다. */
function type(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}
const activeName = () => {
  const element = document.activeElement as HTMLInputElement | null
  if (!element || element === document.body) return 'body'
  return element.getAttribute('name') ?? element.tagName.toLowerCase()
}
/** 위 경고 알림마다 그 안의 조각 글 */
const alerts = () => $$('.notice-warn[role="alert"]').map((one) => [...one.children].map((part) => part.textContent))
const statusNotices = () => $$('.notice[role="status"]').map((one) => one.textContent)
const saveCount = () => Object.entries(got).filter(([key]) => !key.startsWith('GET')).reduce((sum, [, n]) => sum + n, 0)

/**
 * 칸마다 칸 아래 모습: 값, 경고 줄(p.field-error), 회색 안내 줄(p.field-again), 도움말, 줄의 글자색, 입력 칸 테두리색.
 * 경고 줄과 회색 줄이 함께 없으면 색은 null.
 */
function boxes(names: string[]) {
  return Object.fromEntries(
    names.map((name) => {
      const input = field(name)
      const box = input.closest('.field')!
      const line = $('p.field-error, p.field-again', box)
      return [
        name,
        {
          value: input.value,
          errors: $$('p.field-error', box).map((one) => one.textContent),
          grey: $$('p.field-again', box).map((one) => one.textContent),
          hint: $$('p.field-hint', box).map((one) => one.textContent),
          color: line ? getComputedStyle(line).color : null,
          border: getComputedStyle(input).borderTopColor,
        },
      ]
    }),
  )
}

async function send(form: HTMLFormElement | null | undefined, answer: Answer, before: () => boolean = () => true) {
  saveAnswer = answer
  const count = saveCount()
  form!.requestSubmit()
  await waitFor(() => saveCount() > count, '저장 요청을 보내지 않음')
  await waitFor(() => !$<HTMLButtonElement>('form button:not([type])')?.disabled && before(), '저장이 끝나지 않음')
  await sleep(150)
}

// ---- 할 일 ----

const SIGNUP_PASSWORDS = ['password', 'password_confirm']
function fillSignup() {
  type(field('login_id'), 'new_user')
  type(field('display_name'), '새 사람')
  type(field('email'), 'new@example.com')
  type(field('phone'), '010-1234-5678')
  type(field('password'), 'abcdefghijkl1')
  type(field('password_confirm'), 'abcdefghijkl1')
}
const DUPLICATE = { status: 409, body: { code: 'DUPLICATE_LOGIN_ID', message: '이미 쓰는 아이디입니다', field: 'login_id' } }

/** 가입: 확인값 다름·길이·두 칸 빈칸(Q-219), 답을 못 받은 뒤 아이디 중복(Q-216) */
async function runSignup(out: Record<string, unknown>) {
  await waitFor(() => $('h1')?.textContent === '회원가입', '가입 화면이 그려지지 않음')
  const form = $<HTMLFormElement>('form')
  fillSignup()
  field('phone').focus()
  await send(form, {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '확인값이 다릅니다',
      field: 'password_confirm',
      errors: [{ field: 'password_confirm', message: '확인값이 다릅니다' }],
    },
  })
  out.mismatch = { active: activeName(), boxes: boxes(SIGNUP_PASSWORDS) }

  type(field('password'), 'short-pass1')
  type(field('password_confirm'), 'short-pass1')
  field('phone').focus()
  await send(form, {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '비밀번호는 12~128자로 입력하세요',
      field: 'password',
      errors: [{ field: 'password', message: '비밀번호는 12~128자로 입력하세요' }],
    },
  })
  out.length = { active: activeName(), boxes: boxes(SIGNUP_PASSWORDS) }

  field('phone').focus()
  await send(form, {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '필수 항목입니다',
      field: 'password',
      errors: [
        { field: 'password', message: '필수 항목입니다' },
        { field: 'password_confirm', message: '필수 항목입니다' },
      ],
    },
  })
  out.blank = { active: activeName(), boxes: boxes(SIGNUP_PASSWORDS) }

  // 답을 못 받음(가입은 됐을 수 있음) → 같은 화면에서 다시 보내 아이디 중복
  fillSignup()
  await send(form, 'cut', () => alerts().length > 0)
  out.cut = { alerts: alerts() }
  await send(form, DUPLICATE, () => $$('p.field-error').length > 0)
  out.again = { loginId: boxes(['login_id']).login_id, boxes: boxes(SIGNUP_PASSWORDS), alerts: alerts() }
}

/** 가입: 답을 못 받은 일 없이 아이디 중복이면 지금 문구 그대로(Q-216) */
async function runSignupPlain(out: Record<string, unknown>) {
  await waitFor(() => $('h1')?.textContent === '회원가입', '가입 화면이 그려지지 않음')
  const form = $<HTMLFormElement>('form')
  fillSignup()
  await send(form, DUPLICATE, () => $$('p.field-error').length > 0)
  out.plain = { loginId: boxes(['login_id']).login_id, alerts: alerts() }
}

const PASSWORD_FIELDS = ['current_password', 'new_password', 'new_password_confirm']
function fillPassword(current = 'old-password-1') {
  type(field('current_password'), current)
  type(field('new_password'), 'new-password-12')
  type(field('new_password_confirm'), 'new-password-12')
}
const MISMATCH = { status: 400, body: { code: 'CURRENT_PASSWORD_MISMATCH', message: '현재 비밀번호가 맞지 않습니다', field: 'current_password' } }
const CURRENT_BLANK = {
  status: 400,
  body: {
    code: 'VALIDATION_ERROR',
    message: '필수 항목입니다',
    field: 'current_password',
    errors: [{ field: 'current_password', message: '필수 항목입니다' }],
  },
}

/** 비밀번호 변경: 현재 비밀번호 빈칸·다름(Q-219), 답을 못 받은 뒤 다시 보냄(Q-216) */
async function runPassword(out: Record<string, unknown>) {
  await waitFor(() => $('main h1')?.textContent === '비밀번호 변경', '비밀번호 변경 화면이 그려지지 않음')
  const form = $<HTMLFormElement>('main form')
  fillPassword('')
  field('new_password_confirm').focus()
  await send(form, CURRENT_BLANK)
  out.blank = { active: activeName(), boxes: boxes(PASSWORD_FIELDS), alerts: alerts() }

  fillPassword()
  field('new_password_confirm').focus()
  await send(form, MISMATCH)
  out.mismatch = { active: activeName(), boxes: boxes(PASSWORD_FIELDS), alerts: alerts() }

  // 답을 못 받음(바뀌었을 수 있음) → 같은 화면에서 다시 보내 현재 비밀번호 다름
  fillPassword()
  await send(form, 'cut', () => alerts().length > 0)
  out.cut = { alerts: alerts() }
  field('new_password_confirm').focus()
  await send(form, MISMATCH, () => $$('p.field-error').length > 0)
  out.after = { active: activeName(), boxes: boxes(PASSWORD_FIELDS), alerts: alerts() }

  // 답을 못 받은 뒤라도 현재 비밀번호를 비워 보낸 것은 “필수 항목입니다”(Q-216 문구가 아님)
  fillPassword('')
  await send(form, CURRENT_BLANK, () => $$('p.field-error').length > 0)
  out.afterBlank = { boxes: boxes(PASSWORD_FIELDS), alerts: alerts() }
}

/** 회원 등록: 확인값 다름·두 칸 빈칸(Q-219) */
async function runMember(out: Record<string, unknown>) {
  await waitFor(() => $('main form') !== null && $('[name="login_id"]') !== null, '회원 등록 화면이 그려지지 않음')
  const form = $<HTMLFormElement>('main form')
  fillSignup()
  field('phone').focus()
  await send(form, {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '확인값이 다릅니다',
      field: 'password_confirm',
      errors: [{ field: 'password_confirm', message: '확인값이 다릅니다' }],
    },
  })
  out.mismatch = { active: activeName(), boxes: boxes(SIGNUP_PASSWORDS) }
  field('phone').focus()
  await send(form, {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '필수 항목입니다',
      field: 'password',
      errors: [
        { field: 'password', message: '필수 항목입니다' },
        { field: 'password_confirm', message: '필수 항목입니다' },
      ],
    },
  })
  out.blank = { active: activeName(), boxes: boxes(SIGNUP_PASSWORDS) }
}

/** 로그인 잠김: 남은 시간이 1초마다 줄고 0이 되면 “이제 다시 로그인할 수 있습니다”(Q-217) */
async function runLock(out: Record<string, unknown>, seconds: number) {
  await waitFor(() => $('h1')?.textContent === '로그인', '로그인 화면이 그려지지 않음')
  const form = $<HTMLFormElement>('form')
  type(field('login_id'), 'test_user')
  type(field('password'), 'wrong-password-1')
  const remaining = seconds >= 60 ? `${Math.floor(seconds / 60)}분 ${seconds % 60}초` : `${seconds}초`
  await send(
    form,
    { status: 429, body: { code: 'LOGIN_LOCKED', message: `로그인이 잠겼습니다. ${remaining} 뒤 다시 시도하세요`, retry_after_seconds: seconds } },
    () => alerts().length > 0,
  )
  // 보낸 뒤 send가 150ms를 기다렸다. 첫 모습은 받은 그대로.
  const seen: { at: number; alerts: string[][]; status: string[] }[] = []
  const started = Date.now()
  const look = () => seen.push({ at: Date.now() - started, alerts: alerts() as string[][], status: statusNotices() as string[] })
  look()
  // 긴 잠김은 처음 2초만 본다(분·초 모양이 바뀌는 곳). 짧은 잠김은 0을 지나 1초 더 본다.
  const steps = seconds > 5 ? 2 : seconds + 1
  for (let step = 0; step < steps; step += 1) {
    await sleep(1000)
    look()
  }
  out.seen = seen
  out.password = field('password').value
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'signup') await runSignup(out)
    else if (mode === 'signupPlain') await runSignupPlain(out)
    else if (mode === 'password') await runPassword(out)
    else if (mode === 'member') await runMember(out)
    else if (mode === 'lock') await runLock(out, 61)
    else if (mode === 'lockEnd') await runLock(out, 2)
    else out.error = `모르는 할 일 ${mode}`
  } catch (error) {
    out.error = `${String(error)} (포커스 ${activeName()})`
  }
  out.got = got
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
