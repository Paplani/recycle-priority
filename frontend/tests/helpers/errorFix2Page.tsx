// 오류·디자인 점검 뒤 사용자 결정(2026-12-09 Q-202~214) 가운데 사용자 화면·공통의 화면 시험용 화면.
// tests/errorFix2Screen.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면(가입, 비밀번호 변경, 회원 등록, 없는 화면, 목록, 수거함·구역 상세, 대시보드, 기간 비교, 내 점검 요청)을
// 실제 화면 틀(src/auth/Layout.tsx)에 넣는다. 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { MESSAGES } from '../../src/api/messages.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { TitleFocus } from '../../src/components/TitleFocus.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { MemberNewPage } from '../../src/pages/admin/MemberNewPage.tsx'
import { BinDetailPage } from '../../src/pages/BinDetailPage.tsx'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { ComparePage } from '../../src/pages/ComparePage.tsx'
import { DashboardPage } from '../../src/pages/DashboardPage.tsx'
import { MePasswordPage } from '../../src/pages/MePasswordPage.tsx'
import { NotFoundPage } from '../../src/pages/NotFoundPage.tsx'
import { RequestsPage } from '../../src/pages/RequestsPage.tsx'
import { SignupPage } from '../../src/pages/SignupPage.tsx'
import { ZoneDetailPage } from '../../src/pages/ZoneDetailPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const mode = location.hash.slice(1)

const P = '2026-11-30 00:00:00'
const E = '2026-12-01 00:00:00'
const P2 = '2026-11-29 00:00:00'
const U = '2026-12-01 09:00:00'
/** 반영되지 않은 기간 */
const BAD = '2026-01-01 00:00:00'
const enc = encodeURIComponent

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})

const ME = {
  user: { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드·기간 비교', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'INSPECTIONS', name: '내 점검 요청', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE'] },
    { code: 'CHATBOT', name: '챗봇', path: '/chatbot', area: 'USER', in_nav: false, actions: ['READ'] },
    { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE'] },
  ],
  first_path: '/dashboard',
}
// 없는 화면은 401에도 머무는 로그인 확인으로 스스로 묻는다. 그 밖의 화면은 로그인한 것으로 둔다.
if (!mode.startsWith('nf')) queryClient.setQueryData(['me'], ME)

const PERIODS = [
  { start: P, end: E, uploaded_at: U },
  { start: P2, end: P, uploaded_at: '2026-11-30 09:00:00' },
]
const periodOf = (start: string | null) => (start === P2 ? { start: P2, end: P } : { start: P, end: E })

function row(rank: number, binId: string) {
  return {
    rank,
    bin_id: binId,
    bin_name: `시험 수거함 ${rank}`,
    zone_id: 'PZ005',
    zone_name: '운정1동 행정복지센터',
    bin_type: '종이팩',
    fill_pct: '90.00',
    threshold_pct: '80.00',
    over_by: '10.00',
    measured_at: '2026-11-30 23:00:00',
    days_ago: 0,
    last_collected_at: null,
    state: 'OVER',
  }
}
const ROWS = [row(1, 'B001'), row(2, 'B002'), row(3, 'B003')]
const OPEN_REQUEST = {
  id: 9,
  status: 'OPEN',
  result: null,
  reason: '다른 창에서 낸 사유',
  handle_reason: null,
  created_at: '2026-12-01 10:00:00',
  handled_at: null,
}

type Answer = { status: number; body?: unknown } | 'cut'
/** 저장 요청의 답. 할 일이 단계마다 바꾼다. */
let saveAnswer: Answer = 'cut'
/** 점검 요청 409를 받은 뒤에는 상세가 처리 중인 요청을 준다(다른 창에서 낸 요청). */
let requested = false
/** 받은 요청(방법 주소, 물음표 앞)마다 횟수 */
const got: Record<string, number> = {}
const trouble = (traceId: string) => ({
  status: 500,
  body: { code: 'INTERNAL_ERROR', message: '데이터를 불러오지 못했습니다', trace_id: traceId },
})

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(answer: Answer): Response {
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

function answerFor(method: string, url: URL): Answer {
  const path = url.pathname
  const page = Number(url.searchParams.get('page') ?? '1')
  if (path === '/api/auth/me') {
    if (mode === 'nfIn') return { status: 200, body: ME }
    if (mode === 'nfOut') return { status: 401, body: { code: 'LOGIN_REQUIRED', message: '로그인이 필요합니다' } }
    return 'cut'
  }
  if (method !== 'GET') {
    if (path === '/api/inspections') {
      requested = true
      return { status: 409, body: { code: 'DUPLICATE_REQUEST', message: '이미 처리 중인 요청이 있습니다' } }
    }
    return saveAnswer
  }
  if (path === '/api/periods') {
    if (mode === 'optionsBoth') return trouble('p1')
    if (mode === 'noResult') return { status: 200, body: [] }
    return { status: 200, body: PERIODS }
  }
  if (path === '/api/zones') {
    if (mode === 'optionsZones' || mode === 'optionsBoth') return trouble('z1')
    if (mode === 'optionsCut') return 'cut'
    const start = url.searchParams.get('period_start')
    return {
      status: 200,
      body: { result_state: 'OK', period: periodOf(start), uploaded_at: U, zones: [{ zone_id: 'PZ005', zone_name: '운정1동 행정복지센터' }] },
    }
  }
  if (path === '/api/presets') return { status: 200, body: [] }
  if (path === '/api/bins') {
    const start = url.searchParams.get('period_start')
    // 쪽 번호 시험은 45건(마지막 쪽 3)
    const total = mode === 'paging' ? 45 : ROWS.length
    const items = page <= Math.ceil(total / 20) ? ROWS : []
    return { status: 200, body: { result_state: 'OK', period: periodOf(start), uploaded_at: U, items, total, page, size: 20 } }
  }
  if (path === '/api/bins/B001') {
    const start = url.searchParams.get('period_start')
    const points = [0, 6, 12, 18].map((hour) => ({
      hour_start: `2026-11-30 ${String(hour).padStart(2, '0')}:00:00`,
      measurement_count: 4,
      over_count: 1,
      avg_fill_pct: '70.00',
    }))
    return {
      status: 200,
      body: {
        result_state: 'OK',
        period: periodOf(start),
        uploaded_at: U,
        ...ROWS[0],
        points,
        is_latest_period: start === P,
        my_request: requested ? OPEN_REQUEST : null,
      },
    }
  }
  if (path === '/api/inspections') return { status: 200, body: { items: [], total: 45, page, size: 20 } }
  return 'cut'
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') return reply({ status: 200, body: { csrf_token: 't1' } })
  const key = `${method} ${url.pathname}`
  got[key] = (got[key] ?? 0) + 1
  // 같은 조회를 끝없이 다시 부르면(화면이 그렸다 지웠다 함) Chrome이 멈추지 않으므로 거기서 결과를 적고 끝낸다.
  if (got[key] > 40 && !document.body.hasAttribute('data-out')) {
    document.body.setAttribute('data-out', JSON.stringify({ mode, error: `${key}를 ${got[key]}번 다시 부름(끝없이 다시 부름)`, got }))
  }
  if (got[key] > 40) return new Promise<Response>(() => {})
  return reply(answerFor(method, url))
}) as typeof fetch

/** src/router.tsx의 Root와 같다. */
function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
      <TitleFocus />
    </>
  )
}
const user = (path: string, menu: string, element: React.ReactNode) => ({ path, element, handle: { menu } as RouteHandle })

const START: Record<string, string> = {
  signup: '/signup',
  password: '/me/password',
  member: '/admin/members/new',
  nfIn: '/없는/주소',
  nfOut: '/없는/주소',
  nfCut: '/없는/주소',
  fallback: `/bins?period=${enc(BAD)}`,
  detail: `/bins/B001?period=${enc(BAD)}`,
  compare: `/compare?period=${enc(BAD)}&compare=${enc(P2)}`,
  optionsZones: `/bins?period=${enc(P)}`,
  optionsBoth: `/bins?period=${enc(P)}`,
  optionsCut: `/bins?period=${enc(P)}`,
  noResult: '/bins',
  paging: `/bins?period=${enc(P)}&page=9`,
  requests: '/requests?page=9',
  chat390: `/bins?period=${enc(P)}`,
  chat1280: `/bins?period=${enc(P)}`,
}

const router = createMemoryRouter(
  [
    {
      element: <Root />,
      children: [
        { path: '/signup', element: <SignupPage /> },
        {
          element: <Layout />,
          children: [
            user('/dashboard', 'DASHBOARD', <DashboardPage />),
            user('/compare', 'DASHBOARD', <ComparePage />),
            user('/bins', 'BINS', <BinsPage />),
            user('/bins/:id', 'BINS', <BinDetailPage />),
            user('/zones/:id', 'BINS', <ZoneDetailPage />),
            user('/requests', 'INSPECTIONS', <RequestsPage />),
            { path: '/me/password', element: <MePasswordPage /> },
            { path: '/admin/members/new', element: <MemberNewPage />, handle: { menu: 'MEMBERS', area: 'ADMIN' } as RouteHandle },
          ],
        },
        { path: '*', element: <NotFoundPage /> },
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
const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)]
const where = () => `${router.state.location.pathname}${decodeURIComponent(router.state.location.search).replaceAll('+', ' ')}`
const params = () => Object.fromEntries(new URLSearchParams(router.state.location.search))
const field = (name: string) => $<HTMLInputElement>(`[name="${name}"]`)!
/** React가 받는 방식으로 칸에 글을 넣는다. */
function type(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}
const values = (...names: string[]) => Object.fromEntries(names.map((name) => [name, field(name).value]))
/** 칸 아래 회색 “비밀번호를 다시 입력해 주세요”가 있는 칸의 이름(틀리지 않고 비우기만 한 칸, 2026-12-10 Q-219) */
const againFields = () =>
  $$('.field')
    .filter((one) => [...one.querySelectorAll('p.field-again')].some((p) => p.textContent === MESSAGES.PASSWORD_AGAIN))
    .map((one) => one.querySelector('input, textarea, select')?.getAttribute('name'))
/** 위 경고 알림마다 그 안의 조각 글 */
const alerts = () => $$('.notice-warn[role="alert"]').map((one) => [...one.children].map((part) => part.textContent))
const alertButtons = () => $$('.notice-warn[role="alert"] button').map((one) => one.textContent)
const statusNotices = () => $$('.notice[role="status"]').map((one) => one.textContent)
const activeName = () => {
  const element = document.activeElement as HTMLInputElement | null
  if (!element || element === document.body) return 'body'
  return element.getAttribute('name') ?? element.tagName.toLowerCase()
}
const errorTexts = () => $$('p.field-error').map((one) => one.textContent)
async function send(form: HTMLFormElement | null | undefined, answer: Answer, before: () => boolean = () => true) {
  saveAnswer = answer
  const count = Object.entries(got).filter(([key]) => !key.startsWith('GET')).reduce((sum, [, n]) => sum + n, 0)
  form!.requestSubmit()
  await waitFor(
    () => Object.entries(got).filter(([key]) => !key.startsWith('GET')).reduce((sum, [, n]) => sum + n, 0) > count,
    '저장 요청을 보내지 않음',
  )
  await waitFor(() => !$<HTMLButtonElement>('form button:not([type])')?.disabled && before(), '저장이 끝나지 않음')
  await sleep(150)
}

// ---- 할 일 ----

const SIGNUP_FIELDS = ['login_id', 'display_name', 'email', 'phone', 'password', 'password_confirm']
function fillSignup() {
  type(field('login_id'), 'new_user')
  type(field('display_name'), '새 사람')
  type(field('email'), 'new@example.com')
  type(field('phone'), '010-1234-5678')
  type(field('password'), 'abcdefghijkl1')
  type(field('password_confirm'), 'abcdefghijkl1')
}

/** 가입(Q-203 답 못 받음, Q-204 비운 비밀번호 칸·첫 틀린 칸) */
async function runSignup(out: Record<string, unknown>) {
  await waitFor(() => $('h1')?.textContent === '회원가입', '가입 화면이 그려지지 않음')
  fillSignup()
  await sleep(100)
  const form = $<HTMLFormElement>('form')
  await send(form, 'cut', () => alerts().length > 0)
  out.cut = { alerts: alerts(), buttons: alertButtons(), values: values(...SIGNUP_FIELDS), again: againFields() }

  // 여러 칸 400: errors는 이메일이 먼저지만 화면 순서상 첫 틀린 칸은 아이디
  field('phone').focus()
  await send(form, {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '이메일 형식이 아닙니다',
      field: 'email',
      errors: [
        { field: 'email', message: '이메일 형식이 아닙니다' },
        { field: 'login_id', message: '아이디는 4~20자입니다' },
      ],
    },
  }, () => againFields().length > 0)
  out.invalid = { active: activeName(), again: againFields(), values: values('password', 'password_confirm'), errors: errorTexts() }
  type(field('password'), 'abcdefghijkl1')
  await sleep(150)
  out.typed = { again: againFields() }

  // 500: 칸은 비우지만 안내는 없음
  type(field('password_confirm'), 'abcdefghijkl1')
  await send(form, { status: 500, body: { code: 'INTERNAL_ERROR', message: '저장하지 못했습니다', trace_id: 'sg5' } }, () =>
    alerts().some((one) => one.join(' ').includes('sg5')),
  )
  out.server = { again: againFields(), values: values('password', 'password_confirm'), alerts: alerts() }

  // 409(아이디 중복): 칸은 비우고 안내, 아이디 칸으로 포커스(2026-12-10 사용자 결정)
  type(field('password'), 'abcdefghijkl1')
  type(field('password_confirm'), 'abcdefghijkl1')
  field('phone').focus()
  await send(form, { status: 409, body: { code: 'DUPLICATE_LOGIN_ID', message: '이미 쓰는 아이디입니다', field: 'login_id' } }, () =>
    againFields().length > 0,
  )
  out.conflict = { active: activeName(), again: againFields() }

  // 칸 없는 400: 포커스를 옮기지 않음
  type(field('password'), 'abcdefghijkl1')
  type(field('password_confirm'), 'abcdefghijkl1')
  field('phone').focus()
  await send(form, { status: 400, body: { code: 'VALIDATION_ERROR', message: '입력값을 확인해 주세요' } }, () => alerts().length > 0)
  out.noField = { active: activeName(), alerts: alerts() }
}

const PASSWORD_FIELDS = ['current_password', 'new_password', 'new_password_confirm']
function fillPassword() {
  type(field('current_password'), 'old-password-1')
  type(field('new_password'), 'new-password-12')
  type(field('new_password_confirm'), 'new-password-12')
}

/** 비밀번호 변경(Q-203, Q-204) */
async function runPassword(out: Record<string, unknown>) {
  await waitFor(() => $('main h1')?.textContent === '비밀번호 변경', '비밀번호 변경 화면이 그려지지 않음')
  fillPassword()
  await sleep(100)
  const form = $<HTMLFormElement>('main form')
  await send(form, 'cut', () => alerts().length > 0)
  out.cut = { alerts: alerts(), buttons: alertButtons(), values: values(...PASSWORD_FIELDS), again: againFields() }

  field('new_password_confirm').focus()
  await send(form, { status: 400, body: { code: 'CURRENT_PASSWORD_MISMATCH', message: '현재 비밀번호가 맞지 않습니다' } }, () =>
    againFields().length > 0,
  )
  out.invalid = { active: activeName(), again: againFields(), values: values(...PASSWORD_FIELDS), errors: errorTexts() }

  fillPassword()
  await send(form, { status: 500, body: { code: 'INTERNAL_ERROR', message: '저장하지 못했습니다', trace_id: 'pw5' } }, () =>
    alerts().some((one) => one.join(' ').includes('pw5')),
  )
  out.server = { again: againFields(), values: values(...PASSWORD_FIELDS) }
}

/** 회원 등록(Q-204. 관리자 저장 폼에도 첫 틀린 칸 포커스) */
async function runMember(out: Record<string, unknown>) {
  await waitFor(() => $('main form') !== null && $('[name="login_id"]') !== null, '회원 등록 화면이 그려지지 않음')
  fillSignup()
  await sleep(100)
  const form = $<HTMLFormElement>('main form')
  field('phone').focus()
  // field가 없는 409: 코드(DUPLICATE_EMAIL)로 이메일 칸에 문구가 붙어 이메일 칸으로 포커스
  await send(form, { status: 409, body: { code: 'DUPLICATE_EMAIL', message: '이미 쓰는 이메일입니다' } }, () => againFields().length > 0)
  out.conflict = { active: activeName(), again: againFields(), errors: errorTexts() }

  fillSignup()
  field('phone').focus()
  await send(form, {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '이메일 형식이 아닙니다',
      field: 'email',
      errors: [
        { field: 'email', message: '이메일 형식이 아닙니다' },
        { field: 'login_id', message: '아이디는 4~20자입니다' },
      ],
    },
  }, () => againFields().length > 0)
  out.invalid = { active: activeName(), again: againFields() }
}

/** 없는 화면(Q-204): 로그인했으면 위쪽 띠·메뉴 줄 안에, 아니면 메뉴 없는 상자 */
async function runNotFound(out: Record<string, unknown>) {
  await waitFor(() => $('h1')?.textContent === MESSAGES.NO_SCREEN, '없는 화면 문구가 그려지지 않음')
  await sleep(300)
  out.page = {
    h1: $('h1')?.textContent,
    shell: $('.shell') !== null,
    menubar: $('.menubar') !== null,
    link: $$('a.btn').map((one) => [one.textContent, one.getAttribute('href')]),
    path: router.state.location.pathname,
  }
}

/** 반영되지 않은 기간의 주소(Q-205): 목록 → 같은 기간 다른 조건 → 다른 기간 → 대시보드 → 구역 상세 */
async function runFallback(out: Record<string, unknown>) {
  await waitFor(() => params().period === P && $('.page-meta') !== null, '목록이 가장 새 기간으로 옮기지 않음')
  await waitUntil(() => statusNotices().includes(MESSAGES.PERIOD_FALLBACK), 3_000)
  out.bins = { path: where(), notices: statusNotices(), meta: $('.page-meta')?.textContent }

  await router.navigate(`/bins?period=${enc(P)}&zone=PZ005`)
  await waitFor(() => params().zone === 'PZ005', '구역 조건이 붙지 않음')
  await sleep(400)
  out.sameKept = { notices: statusNotices() }

  await router.navigate(`/bins?period=${enc(P2)}`)
  await waitFor(() => ($('.page-meta')?.textContent ?? '').includes(P2), '다른 기간 목록이 그려지지 않음')
  await sleep(300)
  out.other = { notices: statusNotices() }

  await router.navigate(`/dashboard?period=${enc(BAD)}`)
  await waitFor(() => router.state.location.pathname === '/dashboard' && params().period === P, '대시보드가 가장 새 기간으로 옮기지 않음')
  await waitUntil(() => statusNotices().includes(MESSAGES.PERIOD_FALLBACK), 3_000)
  out.dashboard = { path: where(), notices: statusNotices() }

  await router.navigate(`/zones/PZ005?period=${enc(BAD)}`)
  await waitFor(() => router.state.location.pathname === '/zones/PZ005' && params().period === P, '구역 상세가 가장 새 기간으로 옮기지 않음')
  await waitUntil(() => statusNotices().includes(MESSAGES.PERIOD_FALLBACK), 3_000)
  out.zone = { path: where(), notices: statusNotices() }
}

/** 수거함 상세: 반영되지 않은 기간(Q-205), 점검 요청 409(Q-207 R-39) */
async function runDetail(out: Record<string, unknown>) {
  await waitFor(() => params().period === P && $('textarea[name="reason"]') !== null, '상세가 가장 새 기간으로 옮기지 않음')
  await waitUntil(() => statusNotices().includes(MESSAGES.PERIOD_FALLBACK), 3_000)
  out.fallback = { path: where(), notices: statusNotices() }

  const reason = $<HTMLTextAreaElement>('textarea[name="reason"]')!
  type(reason, '쓴 사유입니다')
  await sleep(100)
  const detailBefore = got['GET /api/bins/B001'] ?? 0
  reason.form!.requestSubmit()
  await waitFor(() => alerts().some((one) => one.join(' ').includes('이미 처리 중인 요청이 있습니다')), '409 문구가 보이지 않음')
  await waitFor(() => ($('#my-request')?.parentElement?.textContent ?? '').includes('다른 창에서 낸 사유'), '내 점검 요청을 다시 부르지 않음')
  await sleep(400)
  const card = $('#my-request')!.parentElement!
  out.duplicate = {
    reason: $<HTMLTextAreaElement>('textarea[name="reason"]')?.value ?? null,
    alerts: alerts(),
    blocked: (card.textContent ?? '').includes('처리 중인 요청이 있어'),
    facts: $$('#my-request ~ dl dd').map((one) => one.textContent),
    detailGets: (got['GET /api/bins/B001'] ?? 0) - detailBefore,
    inspectionGets: got['GET /api/inspections'] ?? 0,
  }
}

/** 기간 비교: 고른 기간만 바꾸고 비교 기간은 그대로(Q-205, Q-186) */
async function runCompare(out: Record<string, unknown>) {
  await waitFor(() => params().period === P, '기간 비교의 고른 기간이 바뀌지 않음')
  await waitUntil(() => statusNotices().includes(MESSAGES.PERIOD_FALLBACK), 3_000)
  out.page = { params: params(), notices: statusNotices() }
}

/** 목록의 선택지만 실패(Q-206 R-7): 알림 문구·문의 번호, 아래 목록은 그대로 */
async function runOptions(out: Record<string, unknown>) {
  await waitFor(() => alerts().length > 0 && (document.querySelector('main')?.textContent ?? '').includes('B001'), '선택지 실패 알림이나 목록이 보이지 않음')
  await sleep(300)
  out.page = { alerts: alerts(), buttons: alertButtons() }
}

/** 반영된 결과가 하나도 없음(Q-206 R-37): 목록·대시보드·기간 비교 */
async function runNoResult(out: Record<string, unknown>) {
  const look = async (name: string) => {
    await waitFor(() => $('.no-result-yet') !== null, `${name}: 반영된 결과 없음이 보이지 않음`)
    const before = got['GET /api/periods'] ?? 0
    const button = [...$('.no-result-yet')!.querySelectorAll('button')].find((one) => one.textContent === '새로고침')
    button?.click()
    await waitUntil(() => (got['GET /api/periods'] ?? 0) > before, 3_000)
    out[name] = {
      texts: [...$('.no-result-yet')!.children].map((one) => one.textContent),
      refetched: (got['GET /api/periods'] ?? 0) > before,
    }
  }
  await look('bins')
  await router.navigate('/dashboard')
  await sleep(100)
  await look('dashboard')
  await router.navigate('/compare')
  await sleep(100)
  await look('compare')
}

/** 목록의 쪽 번호·정렬(Q-206 R-34·R-35)과 제목 줄의 “(마지막 HH:mm:ss)”(R-36) */
async function runPaging(out: Record<string, unknown>) {
  await waitFor(() => params().page === '3', '마지막 쪽보다 큰 쪽이 마지막 쪽으로 옮기지 않음')
  await waitFor(() => $('.page-meta') !== null, '제목 줄이 그려지지 않음')
  out.beyond = { params: params(), meta: $('.page-meta')?.textContent, back: router.state.historyAction }

  const steps: [string, string][] = [
    ['badSort', `/bins?period=${enc(P)}&sort=zzz&order=desc&page=2`],
    ['badOrder', `/bins?period=${enc(P)}&sort=bin_id&order=up&page=2`],
    ['badPage', `/bins?period=${enc(P)}&page=abc`],
    ['zeroPage', `/bins?period=${enc(P)}&page=0`],
    ['huge', `/bins?period=${enc(P)}&page=99999999999`],
    ['good', `/bins?period=${enc(P)}&sort=fill_pct&order=desc&page=2`],
  ]
  for (const [name, path] of steps) {
    await router.navigate(path)
    await sleep(600)
    await waitUntil(() => !(document.querySelector('main')?.textContent ?? '').includes('불러오는 중'), 3_000)
    await sleep(200)
    out[name] = params()
  }
}

/** 내 점검 요청의 쪽 번호(Q-206 R-34·R-35). 45건이라 마지막 쪽은 3 */
async function runRequests(out: Record<string, unknown>) {
  await waitFor(() => params().page === '3', '마지막 쪽보다 큰 쪽이 마지막 쪽으로 옮기지 않음')
  out.beyond = params()
  for (const [name, path] of [
    ['zero', '/requests?page=0'],
    ['text', '/requests?page=x'],
    ['good', '/requests?page=2'],
  ] as const) {
    await router.navigate(path)
    await sleep(600)
    out[name] = params()
  }
}

/** 600px 이하에서 입력 칸에 포커스가 있는 동안 챗봇 단추를 숨김(Q-214) */
async function runChat(out: Record<string, unknown>) {
  await waitFor(() => $('.chatbot-open') !== null && $('[name="q"]') !== null, '챗봇 단추나 검색 칸이 없음')
  await sleep(200)
  const shown = () => getComputedStyle($('.chatbot-open')!).display
  const at = async (name: string, element: HTMLElement | null) => {
    if (element) element.focus()
    else (document.activeElement as HTMLElement | null)?.blur()
    await sleep(150)
    out[name] = { display: shown(), focused: element ? element.matches(':focus') : null }
  }
  await at('before', null)
  await at('search', field('q'))
  await at('select', $('select[name="zone_id"]'))
  const quick = [...$$<HTMLButtonElement>('main button')].find((one) => one.textContent?.includes('수거 권장')) ?? null
  await at('button', quick)
  await at('after', null)
  out.width = window.innerWidth
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'signup') await runSignup(out)
    else if (mode === 'password') await runPassword(out)
    else if (mode === 'member') await runMember(out)
    else if (mode.startsWith('nf')) await runNotFound(out)
    else if (mode === 'fallback') await runFallback(out)
    else if (mode === 'detail') await runDetail(out)
    else if (mode === 'compare') await runCompare(out)
    else if (mode.startsWith('options')) await runOptions(out)
    else if (mode === 'noResult') await runNoResult(out)
    else if (mode === 'paging') await runPaging(out)
    else if (mode === 'requests') await runRequests(out)
    else if (mode.startsWith('chat')) await runChat(out)
    else out.error = `모르는 할 일 ${mode}`
  } catch (error) {
    out.error = `${String(error)} (주소 ${where()}, 포커스 ${activeName()})`
  }
  out.got = got
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
