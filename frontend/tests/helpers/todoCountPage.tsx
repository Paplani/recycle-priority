// 관리자 메뉴의 할 일 수(설계 5.2절 “관리자 메뉴의 할 일 수”, FR-34, 검수 더-48·49·50)의 화면 시험용 화면.
// tests/todoCount.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면 틀(src/auth/Layout.tsx, Header)과 실제 조치 요청 상세·대기 목록 화면을 넣고, src/main.tsx처럼 401·403 처리를 등록한다.
// 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다. 숫자를 세는 두 주소는 부른 횟수와 주소의 물음표 뒤를 적는다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { setForbiddenHandler, setLoginRequiredHandler } from '../../src/api/client.ts'
import { MESSAGES } from '../../src/api/messages.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { markSignedIn } from '../../src/auth/loginNotice.ts'
import { leaveAfter401, noteForbidden } from '../../src/auth/session.ts'
import { recount } from '../../src/auth/todoCount.ts'
import { queryClient } from '../../src/lib/queryClient.ts'
import { InspectionDetailPage } from '../../src/pages/admin/InspectionDetailPage.tsx'
import { QueuePage } from '../../src/pages/admin/QueuePage.tsx'
import { LoginPage, type LoginState } from '../../src/pages/LoginPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

/** 할 일. 같은 할 일을 여러 너비에서 열면 “할일-너비”로 적는다(너비는 iframe이 정한다). */
const mode = location.hash.slice(1).split('-')[0]
const P = '2026-11-30 00:00:00'
const U = '2026-12-01 09:00:00'

const ALL = ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS']
const menu = (code: string, name: string, path: string, area: 'USER' | 'ADMIN', actions = ALL) => ({
  code,
  name,
  path,
  area,
  in_nav: true,
  actions,
})
const DASHBOARD = menu('DASHBOARD', '대시보드', '/dashboard', 'USER', ['ACCESS', 'READ'])
const MEMBERS = menu('MEMBERS', '회원 관리', '/admin/members', 'ADMIN')
const OTHER = menu('PERMISSIONS', '권한·메뉴 관리', '/admin/other', 'ADMIN')
/** 관리자가 이름을 바꾼 조치 요청 관리(처음 이름 “조치 요청 관리”) */
const ACTIONS = menu('ACTIONS', '조치 요청 처리', '/admin/inspections', 'ADMIN')
const QUEUE = menu('QUEUE', '대기 목록', '/admin/queue', 'ADMIN')
const SUPER_USER = { id: 1, login_id: 'qa_super', display_name: '시험 최고관리자', role: 'SUPER' }
const ME = { user: SUPER_USER, menus: [DASHBOARD, MEMBERS, OTHER, ACTIONS, QUEUE], first_path: '/dashboard' }
/** 다른 창에서 대기 목록 권한을 거둔 뒤의 메뉴 */
const ME_NO_QUEUE = { ...ME, menus: [DASHBOARD, MEMBERS, OTHER, ACTIONS] }
/** 조치 요청 관리는 접근만(조회 없음), 대기 목록은 메뉴가 없음 */
const ME_NO_READ = { ...ME, menus: [DASHBOARD, MEMBERS, OTHER, { ...ACTIONS, actions: ['ACCESS'] }] }
/** 처음 이름 그대로인 최고관리자의 메뉴(좁은 가로 메뉴에서 한 줄에 다 들어가지 않는다) */
const ME_FULL = {
  ...ME,
  menus: [
    menu('DASHBOARD', '대시보드·기간 비교', '/dashboard', 'USER', ['ACCESS', 'READ']),
    MEMBERS,
    OTHER,
    menu('RESULTS', '전처리 결과 관리', '/admin/results', 'ADMIN'),
    menu('RAW', '별도 데이터 관리', '/admin/raw', 'ADMIN'),
    menu('ACTIONS', '조치 요청 관리', '/admin/inspections', 'ADMIN'),
    menu('QUEUE', '수거 작업 대기 목록', '/admin/queue', 'ADMIN'),
  ],
}
/** 표시 이름의 가장 긴 길이(50자) */
const ME_LONG = { ...ME_FULL, user: { ...SUPER_USER, display_name: '가나다라마바사아자차'.repeat(5) } }
const ME_OF: Record<string, typeof ME> = { noRead: ME_NO_READ, lateQueue: ME_FULL, lateActions: ME_FULL, bar: ME_FULL, barLong: ME_LONG }

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
queryClient.setQueryData(['me'], ME_OF[mode] ?? ME)
// 이 창에서 로그인 정보를 받은 뒤다(조회 401에 “다시 로그인해 주세요”가 붙는다, Q-190).
markSignedIn()

type Answer = { status: number; body?: unknown } | 'cut'
const ok = (body: unknown): Answer => ({ status: 200, body })
const received = (n: number) => ok({ received: n })
const overdue = (n: number) => ok({ overdue: n })
const SERVER_ERROR: Answer = { status: 500, body: { code: 'INTERNAL_ERROR', message: '서버 오류가 발생했습니다' } }
const LOGIN_REQUIRED: Answer = { status: 401, body: { code: 'UNAUTHENTICATED', message: '로그인이 필요합니다' } }
const FORBIDDEN: Answer = { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } }

let receivedAnswer: Answer = received(mode.startsWith('late') ? 150 : 3)
let overdueAnswer: Answer = overdue(mode.startsWith('late') ? 120 : 2)
let meAnswer: Answer = ok(ME_OF[mode] ?? ME)
let patchAnswer: Answer = 'cut'

const SNAPSHOT = { period: { start: P, end: '2026-11-30 12:00:00' }, state: 'OVER', measured_at: '2026-11-30 11:00:00', fill_pct: '90.00', threshold_pct: '80.00' }
const DETAIL = {
  id: 7,
  bin_id: 'B001',
  bin_name: '시험 수거함 1',
  zone_id: 'PZ005',
  zone_name: '구역5',
  period_start: P,
  reason: '넘쳐 보임',
  status: 'RECEIVED',
  result: null,
  handle_reason: null,
  created_at: '2026-12-01 10:00:00',
  handled_at: null,
  version: 2,
  requested: SNAPSHOT,
  current: SNAPSHOT,
  requester: { id: 2, login_id: 'test_user', display_name: '시험 사용자' },
  handler: null,
  logs: [],
}
let detail: Record<string, unknown> = DETAIL
const item = (id: number, due: string, overdueOn: boolean) => ({
  id,
  bin_id: `B00${id}`,
  bin_name: `시험 수거함 ${id}`,
  zone_id: 'PZ005',
  zone_name: '구역5',
  period_start: P,
  assignee: '김수거',
  due_date: `${due} 00:00:00`,
  status: 'WAITING',
  overdue: overdueOn,
  created_at: U,
  created_by: { id: 1, login_id: 'qa_super', display_name: '시험 최고관리자' },
})
const QUEUE_ITEMS = [item(1, '2026-12-09', true), item(2, '2026-12-10', true), item(3, '2026-12-15', false)]
/** 흉내 서버의 지금 대기 목록(다른 창에서 완료·지움, 답을 못 받은 고치기가 들어감을 흉내 낼 때 바꿈) */
let queueItems: Record<string, unknown>[] = QUEUE_ITEMS
/** 대기 목록의 고치기·완료·지우기 답을 바꿀 때(“방법 주소”마다). 없으면 성공 */
const queueOverride: Record<string, Answer> = {}
/** 대기 목록 조회가 실패하게 할 때(“지금 상태 확인”도 실패) */
let queueListFails = false

/** 받은 요청(방법 주소, 물음표 앞)마다 횟수 */
const got: Record<string, number> = {}
/** 숫자를 세는 두 주소의 물음표 뒤(auto=1이 붙지 않았는지 본다) */
const countSearches: string[] = []
/** 흉내 서버가 답하지 못한 주소 */
const missed: string[] = []
/** 풀어 줄 때까지 답을 붙잡아 두는 주소(할 일 수가 늦게 옴을 흉내 낸다) */
const held = new Set<string>(mode.startsWith('late') ? ['/api/admin/inspections/count', '/api/admin/queue/count'] : [])
/** 아직 답을 주지 않은 요청 수 */
let pending = 0

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(answer: Answer): Response {
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

function answerFor(method: string, url: URL): Answer {
  const path = url.pathname
  if (path === '/api/auth/me') return meAnswer
  if (path === '/api/admin/inspections/count') return receivedAnswer
  if (path === '/api/admin/queue/count') return overdueAnswer
  if (method === 'GET') {
    if (path === '/api/periods') return ok([{ start: P, end: '2026-11-30 12:00:00', uploaded_at: U }])
    if (path === '/api/admin/inspections/7') return ok(detail)
    if (path === '/api/admin/inspections') return ok({ items: [], total: 0, page: 1, size: 20 })
    if (path === '/api/admin/queue' && queueListFails) return SERVER_ERROR
    if (path === '/api/admin/queue') return ok({ items: queueItems, total: queueItems.length, page: 1, size: 20 })
  }
  const override = queueOverride[`${method} ${path}`]
  if (override) return override
  if (method === 'PATCH' && path === '/api/admin/inspections/7') {
    const answer = patchAnswer
    if (answer !== 'cut' && answer.status === 200) detail = answer.body as Record<string, unknown>
    return answer
  }
  if (method === 'PATCH' && path === '/api/admin/queue/1') return ok({ ...QUEUE_ITEMS[0], due_date: '2099-12-31 00:00:00', overdue: false })
  if (method === 'POST' && path === '/api/admin/queue/1/done') return ok({ ...QUEUE_ITEMS[0], status: 'DONE', done_at: U })
  if (method === 'DELETE' && path === '/api/admin/queue/1') return { status: 204 }
  missed.push(`${method} ${path}`)
  return 'cut'
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') return reply(ok({ csrf_token: 't1' }))
  const key = `${method} ${url.pathname}`
  got[key] = (got[key] ?? 0) + 1
  if (url.pathname.endsWith('/count')) countSearches.push(url.search)
  // 같은 조회를 끝없이 다시 부르면 Chrome이 멈추지 않으므로 거기서 결과를 적고 끝낸다.
  if (got[key] > 40 && !document.body.hasAttribute('data-out')) {
    document.body.setAttribute('data-out', JSON.stringify({ mode, error: `${key}를 ${got[key]}번 다시 부름(끝없이 다시 부름)`, got }))
  }
  if (got[key] > 40) return new Promise<Response>(() => {})
  const answer = answerFor(method, url)
  pending += 1
  try {
    // 실제 서버처럼 답은 조금 뒤에 온다(화면이 다 그려진 뒤).
    await sleep(30)
    while (held.has(url.pathname)) await sleep(30)
    return reply(answer)
  } finally {
    pending -= 1
  }
}) as typeof fetch

/** 메뉴가 아닌 작은 화면. 서버를 부르지 않는다. */
function Stub({ title }: { title: string }) {
  return <h1>{title}</h1>
}

const route = (path: string, menuCode: string, area: 'USER' | 'ADMIN', element: React.ReactNode) => ({
  path,
  element,
  handle: (area === 'ADMIN' ? { menu: menuCode, area } : { menu: menuCode }) as RouteHandle,
})
const START: Record<string, string> = {
  timing: '/dashboard',
  handle: '/admin/inspections/7',
  handleConflict: '/admin/inspections/7',
  handleUnknown: '/admin/inspections/7',
  queue: '/admin/queue',
  queueCheck: '/admin/queue',
  queueCheckJob: '/admin/queue',
  queueConflict: '/admin/queue',
  lateQueue: '/admin/queue',
  lateActions: '/admin/inspections',
}
const router = createMemoryRouter(
  [
    {
      element: <Outlet />,
      children: [
        { path: '/login', element: <LoginPage /> },
        {
          element: <Layout />,
          children: [
            route('/dashboard', 'DASHBOARD', 'USER', <Stub title="대시보드 화면" />),
            route('/admin/members', 'MEMBERS', 'ADMIN', <Stub title="회원 화면" />),
            route('/admin/other', 'PERMISSIONS', 'ADMIN', <Stub title="다른 화면" />),
            route('/admin/inspections', 'ACTIONS', 'ADMIN', <Stub title="조치 요청 화면" />),
            route('/admin/inspections/:id', 'ACTIONS', 'ADMIN', <InspectionDetailPage />),
            route('/admin/queue', 'QUEUE', 'ADMIN', mode.startsWith('queue') ? <QueuePage /> : <Stub title="대기 목록 화면" />),
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/admin/members'] },
)
// src/main.tsx와 같다(401 → 로그인 화면, 403 → 메뉴를 다시 물음).
setLoginRequiredHandler(({ saves }) => {
  void leaveAfter401(saves, router.state.location.pathname, (notice) => {
    const state: LoginState | null = notice ? { notice } : null
    return router.navigate('/login', { replace: true, state })
  })
})
setForbiddenHandler(({ auto }) => noteForbidden(auto, router.state.location.pathname))
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

// ---- 도우미 ----

const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]
const where = () => router.state.location.pathname
const count = (key: string) => got[key] ?? 0
const receivedCalls = () => count('GET /api/admin/inspections/count')
const overdueCalls = () => count('GET /api/admin/queue/count')
const buttonByText = (text: string, from: ParentNode = document) =>
  $$<HTMLButtonElement>('button', from).find((one) => one.textContent?.trim() === text)
function setValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}
/** 메뉴 줄의 링크 글자 */
const navNames = () => $$('nav.menubar a').map((one) => one.textContent)
/** 화면 전환 칸의 링크 글자(넓은 화면용과 ☰ 안의 것 모두) */
const switchNames = () => $$('nav.area-switch a').map((one) => one.textContent)
/** 요청이 다 끝나고 화면이 다시 그려질 때까지 */
async function settle() {
  await waitUntil(() => pending === 0, 5_000)
  await sleep(150)
}
/**
 * 브라우저가 화면을 한 번 그릴 때까지. 메뉴 줄의 ResizeObserver는 지켜보기 시작한 뒤 처음 그릴 때 한 번 알린다.
 * 사람은 그려진 화면만 밀 수 있는데, 가상 시간은 한 번도 그리지 않고 몇 초를 지나가기도 해 sleep으로는 기다릴 수 없다.
 * 파일을 읽는 동안에는 가상 시간이 멈추므로, 그릴 때까지 이 화면 파일을 되풀이해 읽는다.
 */
async function drawn() {
  let done = false
  requestAnimationFrame(() => (done = true))
  for (let reads = 0; !done; reads += 1) {
    if (reads >= 5_000) throw new Error('화면을 그리지 않음')
    await new Promise((read) => {
      const file = new XMLHttpRequest()
      file.onloadend = read
      file.open('GET', location.pathname)
      file.send()
    })
  }
  // ResizeObserver의 알림은 같은 그리기에서 requestAnimationFrame 바로 뒤에 온다.
  await sleep(0)
}
/** 경로를 옮기고 두 숫자를 다시 셀 때까지 기다린다. */
async function moveAndCount(path: string, expectReceived: number, expectOverdue: number) {
  await router.navigate(path)
  await waitFor(() => receivedCalls() >= expectReceived && overdueCalls() >= expectOverdue, `${path}에서 다시 세지 않음`)
  await settle()
}
function view() {
  return {
    path: where(),
    nav: navNames(),
    switches: switchNames(),
    h1: $('main#main h1')?.textContent ?? null,
    plain: $('main.plain') !== null,
    menuLost: document.body.textContent?.includes(MESSAGES.MENU_LOST) ?? false,
    alerts: $$('main [role="alert"]').map((one) => one.textContent),
    received: receivedCalls(),
    overdue: overdueCalls(),
    me: count('GET /api/auth/me'),
    logout: count('POST /api/auth/logout'),
  }
}
/** 메뉴 줄 링크의 글자 모양(같은 색·굵기인지, 숫자가 따로 꾸민 요소가 아닌지) */
function linkLook(name: string) {
  const link = $$<HTMLAnchorElement>('nav.menubar a').find((one) => one.textContent?.startsWith(name))
  if (!link) return null
  const style = getComputedStyle(link)
  return { color: style.color, weight: style.fontWeight, size: style.fontSize, children: link.children.length }
}

// ---- 할 일 ----

/** 더-48: 숫자 → 괄호 글자. 바꾼 메뉴 이름 뒤, 0이면 괄호 없음, 100 이상은 99+ */
async function runNumbers(out: Record<string, unknown>) {
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '처음에 세지 않음')
  await settle()
  out.first = view()
  // 지금 화면(회원 관리)이 아닌 메뉴끼리 견준다.
  out.look = { actions: linkLook('조치 요청 처리'), queue: linkLook('대기 목록'), other: linkLook('권한·메뉴 관리') }
  const steps: [number, number][] = [
    [0, 0],
    [99, 99],
    [100, 100],
    [1, 250],
  ]
  const seen: unknown[] = []
  let calls = 1
  for (const [r, o] of steps) {
    receivedAnswer = received(r)
    overdueAnswer = overdue(o)
    calls += 1
    await moveAndCount(calls % 2 === 0 ? '/admin/other' : '/admin/members', calls, calls)
    seen.push({ r, o, nav: navNames() })
  }
  out.steps = seen
}

/** 860px 이하: ☰로 펼친 목록에도 같은 글자 */
async function runNarrow(out: Record<string, unknown>) {
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '처음에 세지 않음')
  await settle()
  $<HTMLButtonElement>('button.menu-toggle')!.click()
  await waitFor(() => $('header.menu-open') !== null, '☰ 메뉴가 펼쳐지지 않음')
  await sleep(150)
  out.open = {
    nav: $$('#menu-row nav.menubar a')
      .filter((one) => one.getClientRects().length > 0)
      .map((one) => one.textContent),
    switches: $$('#menu-row nav.area-switch a')
      .filter((one) => one.getClientRects().length > 0)
      .map((one) => one.textContent),
  }
}

/** 더-49: 부르는 때. 사용자 화면에서 들어올 때, 경로가 바뀔 때만. 머무는 동안·창 포커스·물음표 뒤만 바뀔 때는 부르지 않음 */
async function runTiming(out: Record<string, unknown>) {
  await waitFor(() => $('main#main h1')?.textContent === '대시보드 화면', '사용자 화면이 그려지지 않음')
  await sleep(400)
  out.user = view()
  $$<HTMLAnchorElement>('nav.area-switch a').find((one) => one.textContent === '관리자 화면')!.click()
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '관리자 화면에 들어와 세지 않음')
  await settle()
  out.entered = view()
  // 머무는 동안 사용자 둘이 요청을 냄: 서버 수는 5지만 다시 부르지 않는다.
  receivedAnswer = received(5)
  await sleep(1500)
  window.dispatchEvent(new Event('focus'))
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('online'))
  await sleep(500)
  out.stayed = view()
  // 물음표 뒤만 바뀜
  await router.navigate('/admin/members?page=2')
  await sleep(500)
  out.query = view()
  // 다른 화면으로 옮김
  await moveAndCount('/admin/other', 2, 2)
  out.moved = view()
  // 사용자 화면으로 갔다가 다시 들어옴
  $$<HTMLAnchorElement>('nav.area-switch a').find((one) => one.textContent === '사용자 화면')!.click()
  await waitFor(() => $('main#main h1')?.textContent === '대시보드 화면', '사용자 화면으로 가지 않음')
  await sleep(400)
  out.backToUser = view()
  $$<HTMLAnchorElement>('nav.area-switch a').find((one) => one.textContent === '관리자 화면')!.click()
  await waitFor(() => receivedCalls() >= 3 && overdueCalls() >= 3, '다시 들어와 세지 않음')
  await settle()
  out.again = view()
}

/** 더-49: 메뉴가 없거나 조회가 꺼진 것은 부르지 않음 */
async function runNoRead(out: Record<string, unknown>) {
  await waitFor(() => $('main#main h1')?.textContent === '회원 화면', '회원 화면이 그려지지 않음')
  await sleep(400)
  await router.navigate('/admin/other')
  await waitFor(() => $('main#main h1')?.textContent === '다른 화면', '다른 화면으로 옮기지 않음')
  await sleep(400)
  out.after = view()
}

/** 더-49: 조치 요청 관리의 상태 바꾸기(검토 시작) 성공 직후 새 요청 수를 다시 셈 */
async function runHandle(out: Record<string, unknown>) {
  const panel = () => $('section[aria-labelledby="handle"]')
  const reason = () => panel()?.querySelector<HTMLTextAreaElement>('textarea[name="reason"]') ?? null
  await waitFor(() => reason() !== null && receivedCalls() >= 1, '검토 시작 칸이 없음')
  await settle()
  out.before = view()
  receivedAnswer = received(2)
  patchAnswer = ok({ ...DETAIL, status: 'REVIEWING', version: 3, handle_reason: '먼저 봄' })
  setValue(reason()!, '먼저 봄')
  await sleep(50)
  buttonByText('검토 시작', panel()!)!.click()
  await waitFor(() => receivedCalls() >= 2, '처리 뒤 다시 세지 않음')
  await settle()
  out.after = { ...view(), patches: count('PATCH /api/admin/inspections/7') }
}

/** 더-49: 대기 목록의 고치기(예정일 바꿈)·완료·지우기 성공 직후 예정일 지남 수를 다시 셈 */
async function runQueue(out: Record<string, unknown>) {
  await waitFor(() => buttonByText('고치기') !== undefined && overdueCalls() >= 1, '대기 목록이 그려지지 않음')
  await settle()
  out.before = view()
  // 고치기: 지난 줄의 예정일을 오늘 뒤로
  overdueAnswer = overdue(1)
  buttonByText('고치기')!.click()
  await waitFor(() => $('#queue-edit') !== null, '고치기 칸이 열리지 않음')
  setValue($<HTMLInputElement>('#queue-edit ~ form input[name="due_date"]') ?? $<HTMLInputElement>('input[name="due_date"]')!, '2099-12-31')
  await sleep(50)
  $<HTMLFormElement>('#queue-edit')!.parentElement!.querySelector('form')!.requestSubmit()
  await waitFor(() => overdueCalls() >= 2, '고친 뒤 다시 세지 않음')
  await settle()
  out.edited = { ...view(), patches: count('PATCH /api/admin/queue/1') }
  // 완료
  overdueAnswer = overdue(0)
  buttonByText('완료', $('main table')!)!.click()
  await waitFor(() => $('dialog[open]') !== null, '완료 확인창이 없음')
  $$<HTMLButtonElement>('dialog[open] button').find((one) => one.textContent === '완료')!.click()
  await waitFor(() => overdueCalls() >= 3, '완료 뒤 다시 세지 않음')
  await settle()
  out.done = { ...view(), posts: count('POST /api/admin/queue/1/done') }
  // 지우기
  overdueAnswer = overdue(0)
  // 닫힌 확인창 안에도 “지우기” 단추가 있으므로 표 안의 것을 누른다.
  buttonByText('지우기', $('main table')!)!.click()
  await waitFor(() => $('dialog[open]') !== null, '지우기 확인창이 없음')
  $$<HTMLButtonElement>('dialog[open] button').find((one) => one.textContent === '지우기')!.click()
  await waitFor(() => overdueCalls() >= 4, '지운 뒤 다시 세지 않음')
  await settle()
  out.deleted = { ...view(), deletes: count('DELETE /api/admin/queue/1') }
}

/** 조치 요청 상세의 검토 시작 칸이 그려지고 처음 셀 때까지 기다린 뒤 이유를 쓴다. */
const handlePanel = () => $('section[aria-labelledby="handle"]')
const handleReason = () => handlePanel()?.querySelector<HTMLTextAreaElement>('textarea[name="reason"]') ?? null
const detailCalls = () => count('GET /api/admin/inspections/7')
async function startHandle(out: Record<string, unknown>) {
  await waitFor(() => handleReason() !== null && receivedCalls() >= 1, '검토 시작 칸이 없음')
  await settle()
  out.before = view()
  setValue(handleReason()!, '먼저 봄')
  await sleep(50)
}
/** 다른 창에서 먼저 검토를 시작함(서버의 지금 상태) */
const REVIEWING_DETAIL = { ...DETAIL, status: 'REVIEWING', version: 3, handle_reason: '다른 창에서 봄' }

/** 더-49(Q-300 ③): “(새 요청 3)”에서 다른 창이 먼저 검토를 시작한 요청을 검토 시작(409) → 지금 상태를 다시 불러온 직후 “(새 요청 2)” */
async function runHandleConflict(out: Record<string, unknown>) {
  await startHandle(out)
  detail = REVIEWING_DETAIL
  receivedAnswer = received(2)
  patchAnswer = {
    status: 409,
    body: { code: 'VERSION_CONFLICT', message: '다른 관리자가 먼저 처리했습니다', current: { status: 'REVIEWING' } },
  }
  const detailBefore = detailCalls()
  buttonByText('검토 시작', handlePanel()!)!.click()
  await waitFor(() => receivedCalls() >= 2 && detailCalls() > detailBefore, '409 뒤 다시 불러오며 세지 않음')
  await settle()
  await sleep(300)
  out.conflict = { ...view(), patches: count('PATCH /api/admin/inspections/7'), detailReloads: detailCalls() - detailBefore }
  // “지금 상태 다시 불러오기” 단추: 사람이 한 동작이라 한 번 더 센다.
  const detailAgain = detailCalls()
  buttonByText('지금 상태 다시 불러오기')!.click()
  await waitFor(() => receivedCalls() >= 3 && detailCalls() > detailAgain, '“지금 상태 다시 불러오기” 뒤 세지 않음')
  await settle()
  await sleep(300)
  out.again = { ...view(), detailReloads: detailCalls() - detailAgain }
}

/** 더-49(Q-300 ④): “(새 요청 3)”에서 검토 시작의 답을 못 받음 → “지금 상태 확인”(검토 중으로 바뀜) → 직후 “(새 요청 2)” */
async function runHandleUnknown(out: Record<string, unknown>) {
  await startHandle(out)
  patchAnswer = 'cut'
  buttonByText('검토 시작', handlePanel()!)!.click()
  await waitFor(() => buttonByText('지금 상태 확인') !== undefined, '“지금 상태 확인” 단추가 없음')
  await settle()
  await sleep(300)
  out.unknown = view()
  // 서버에는 들어가 있었음
  detail = REVIEWING_DETAIL
  receivedAnswer = received(2)
  const detailBefore = detailCalls()
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => receivedCalls() >= 2 && detailCalls() > detailBefore, '“지금 상태 확인” 뒤 세지 않음')
  await settle()
  await sleep(300)
  out.checked = { ...view(), detailReloads: detailCalls() - detailBefore }
}

/** 대기 목록에서 첫 줄의 고치기 칸을 열고(열려 있으면 그대로) 예정일을 바꿔 보낸다. */
async function sendQueueEdit() {
  if ($('#queue-edit') === null) {
    buttonByText('고치기')!.click()
    await waitFor(() => $('#queue-edit') !== null, '고치기 칸이 열리지 않음')
    setValue($<HTMLInputElement>('input[name="due_date"]')!, '2099-12-31')
    await sleep(50)
  }
  $<HTMLFormElement>('#queue-edit')!.parentElement!.querySelector('form')!.requestSubmit()
}

/** 더-49(Q-300 ①): “(예정일 지남 2)”에서 고치기의 답을 못 받음 → “지금 상태 확인”. “저장되지 않았습니다”면 세지 않고, “저장됐습니다”면 직후 “(예정일 지남 1)” */
async function runQueueCheck(out: Record<string, unknown>) {
  await waitFor(() => buttonByText('고치기') !== undefined && overdueCalls() >= 1, '대기 목록이 그려지지 않음')
  await settle()
  out.before = view()
  // 첫 번: 답을 못 받았고 서버에도 들어가지 않음
  queueOverride['PATCH /api/admin/queue/1'] = 'cut'
  await sendQueueEdit()
  await waitFor(() => buttonByText('지금 상태 확인') !== undefined, '“지금 상태 확인” 단추가 없음')
  await settle()
  out.unknown = view()
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => document.body.textContent?.includes(MESSAGES.CHECK_NOT_SAVED) ?? false, '“저장되지 않았습니다”가 없음')
  await settle()
  await sleep(300)
  out.notSaved = view()
  // 다시 저장: 또 답을 못 받았지만 이번에는 서버에 들어감
  await sendQueueEdit()
  await waitFor(() => buttonByText('지금 상태 확인') !== undefined, '두 번째 “지금 상태 확인” 단추가 없음')
  await settle()
  out.unknownAgain = view()
  queueItems = [{ ...QUEUE_ITEMS[0], due_date: '2099-12-31 00:00:00', overdue: false }, QUEUE_ITEMS[1], QUEUE_ITEMS[2]]
  overdueAnswer = overdue(1)
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => overdueCalls() >= 2, '“저장됐습니다” 뒤 세지 않음')
  await settle()
  await sleep(300)
  out.saved = {
    ...view(),
    notices: $$('main [role="status"]').map((one) => one.textContent),
    patches: count('PATCH /api/admin/queue/1'),
  }
}

/** 표의 첫 “완료”나 “지우기”를 누르고 확인창에서 보낸 뒤, 답을 못 받아 “지금 상태 확인”이 보일 때까지 기다린다. */
async function sendJobUnknown(name: '완료' | '지우기') {
  buttonByText(name, $('main table')!)!.click()
  await waitFor(() => $('dialog[open]') !== null, `${name} 확인창이 없음`)
  $$<HTMLButtonElement>('dialog[open] button').find((one) => one.textContent === name)!.click()
  await waitFor(() => buttonByText('지금 상태 확인') !== undefined, `${name} 뒤 “지금 상태 확인” 단추가 없음`)
  await settle()
}

/**
 * 더-49(Q-300 ①): “(예정일 지남 2)”에서 지난 줄 완료의 답을 못 받음 → “지금 상태 확인”.
 * 확인 실패·“저장되지 않았습니다”면 세지 않고, “저장됐습니다”면 직후 “(예정일 지남 1)”. 지우기도 같음.
 */
async function runQueueCheckJob(out: Record<string, unknown>) {
  const shows = (text: string) => document.body.textContent?.includes(text) ?? false
  const look = () => ({ ...view(), notices: $$('main [role="status"]').map((one) => one.textContent) })
  await waitFor(() => buttonByText('완료', $('main table') ?? document) !== undefined && overdueCalls() >= 1, '대기 목록이 그려지지 않음')
  await settle()
  out.before = look()
  // 완료의 답을 못 받음 → 확인도 실패
  queueOverride['POST /api/admin/queue/1/done'] = 'cut'
  await sendJobUnknown('완료')
  out.unknown = look()
  queueListFails = true
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => shows(MESSAGES.CHECK_FAILED), '“지금 상태를 불러오지 못했습니다”가 없음')
  await settle()
  await sleep(300)
  out.checkFailed = look()
  // 다시 확인: 서버에 들어가지 않았음
  queueListFails = false
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => shows(MESSAGES.CHECK_NOT_SAVED), '“저장되지 않았습니다”가 없음')
  await settle()
  await sleep(300)
  out.notSaved = look()
  // 다시 완료: 또 답을 못 받았지만 이번에는 서버에 들어감
  await sendJobUnknown('완료')
  queueItems = [{ ...QUEUE_ITEMS[0], status: 'DONE', done_at: U, overdue: false }, QUEUE_ITEMS[1], QUEUE_ITEMS[2]]
  overdueAnswer = overdue(1)
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => overdueCalls() >= 2, '완료가 “저장됐습니다” 뒤 세지 않음')
  await settle()
  await sleep(300)
  out.done = { ...look(), posts: count('POST /api/admin/queue/1/done') }
  // 지우기: 1번은 완료라 표의 첫 “지우기”가 2번
  queueOverride['DELETE /api/admin/queue/2'] = 'cut'
  await sendJobUnknown('지우기')
  out.deleteUnknown = look()
  queueItems = [queueItems[0], QUEUE_ITEMS[2]]
  overdueAnswer = overdue(0)
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => overdueCalls() >= 3, '지우기가 “저장됐습니다” 뒤 세지 않음')
  await settle()
  await sleep(300)
  out.deleted = { ...look(), deletes: count('DELETE /api/admin/queue/2') }
}

/** 더-49(Q-300 ②): “(예정일 지남 2)”에서 다른 창이 이미 완료한 지난 줄을 완료(409) → 목록을 다시 불러온 직후 “(예정일 지남 1)”. 이미 지워진 줄을 지움(404)도 같음 */
async function runQueueConflict(out: Record<string, unknown>) {
  const listCalls = () => count('GET /api/admin/queue')
  await waitFor(() => buttonByText('완료', $('main table') ?? document) !== undefined && overdueCalls() >= 1, '대기 목록이 그려지지 않음')
  await settle()
  out.before = view()
  // 409: 다른 창에서 1번을 이미 완료함
  queueOverride['POST /api/admin/queue/1/done'] = {
    status: 409,
    body: { code: 'STATUS_NOT_ALLOWED', message: '이미 완료된 대기입니다', current: { status: 'DONE' } },
  }
  queueItems = [{ ...QUEUE_ITEMS[0], status: 'DONE', done_at: U, overdue: false }, QUEUE_ITEMS[1], QUEUE_ITEMS[2]]
  overdueAnswer = overdue(1)
  let lists = listCalls()
  buttonByText('완료', $('main table')!)!.click()
  await waitFor(() => $('dialog[open]') !== null, '완료 확인창이 없음')
  $$<HTMLButtonElement>('dialog[open] button').find((one) => one.textContent === '완료')!.click()
  await waitFor(() => overdueCalls() >= 2 && listCalls() > lists, '409 뒤 다시 불러오며 세지 않음')
  await settle()
  await sleep(300)
  out.conflict = { ...view(), posts: count('POST /api/admin/queue/1/done'), listReloads: listCalls() - lists }
  // 404: 다른 창에서 2번을 이미 지움(1번은 완료라 표의 첫 “지우기”가 2번)
  queueOverride['DELETE /api/admin/queue/2'] = {
    status: 404,
    body: { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다. 목록을 다시 불러옵니다' },
  }
  queueItems = [queueItems[0], QUEUE_ITEMS[2]]
  overdueAnswer = overdue(0)
  lists = listCalls()
  buttonByText('지우기', $('main table')!)!.click()
  await waitFor(() => $('dialog[open]') !== null, '지우기 확인창이 없음')
  $$<HTMLButtonElement>('dialog[open] button').find((one) => one.textContent === '지우기')!.click()
  await waitFor(() => overdueCalls() >= 3 && listCalls() > lists, '404 뒤 다시 불러오며 세지 않음')
  await settle()
  await sleep(300)
  out.gone = { ...view(), deletes: count('DELETE /api/admin/queue/2'), listReloads: listCalls() - lists }
}

/** 더-50: 500·연결 끊김 → 문구 없이 숫자 자리만 비움. 다음에 셀 때 다시 부름 */
async function runFail(out: Record<string, unknown>) {
  receivedAnswer = SERVER_ERROR
  overdueAnswer = 'cut'
  // 처음 화면은 이미 부르기 시작했을 수 있으므로 한 번 더 옮겨 실패를 본다.
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '처음에 세지 않음')
  await settle()
  out.first = view()
  await moveAndCount('/admin/other', 2, 2)
  out.failed = view()
  receivedAnswer = received(4)
  overdueAnswer = overdue(7)
  await moveAndCount('/admin/members', 3, 3)
  out.recovered = view()
}

/** 더-50: 401 → “다시 로그인해 주세요” → 로그인 화면 */
async function runLogin(out: Record<string, unknown>) {
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '처음에 세지 않음')
  await settle()
  receivedAnswer = LOGIN_REQUIRED
  meAnswer = LOGIN_REQUIRED
  await router.navigate('/admin/other')
  await waitFor(() => where() === '/login', '로그인 화면으로 가지 않음')
  await waitFor(() => $('h1')?.textContent === '로그인', '로그인 화면이 그려지지 않음')
  await sleep(300)
  out.after = { path: where(), notices: $$('[role="alert"], [role="status"]').map((one) => one.textContent) }
}

/** 더-50: 403(다른 창에서 대기 목록 권한을 거둠). 지금 화면의 메뉴는 그대로(kept) / 지금 화면도 대기 목록(lost) */
async function runForbidden(out: Record<string, unknown>, lost: boolean) {
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '처음에 세지 않음')
  await settle()
  out.before = view()
  overdueAnswer = FORBIDDEN
  meAnswer = ok(ME_NO_QUEUE)
  const meBefore = count('GET /api/auth/me')
  if (lost) {
    $$<HTMLAnchorElement>('nav.menubar a').find((one) => one.textContent?.startsWith('대기 목록'))!.click()
    await waitFor(() => where() === '/admin/queue', '대기 목록으로 옮기지 않음')
    await waitFor(() => view().menuLost, '“권한이 없어졌습니다”가 보이지 않음')
  } else {
    await router.navigate('/admin/other')
    await waitFor(() => !navNames().some((one) => one?.startsWith('대기 목록')), '대기 목록 메뉴가 빠지지 않음')
  }
  await settle()
  await sleep(300)
  out.after = { ...view(), meCalls: count('GET /api/auth/me') - meBefore }
}

/** 지금 메뉴가 메뉴 줄 밖으로 잘린 폭(왼쪽·오른쪽)과 밀린 자리 */
function currentMenuCut() {
  const bar = $('nav.menubar')!
  const link = $('a[aria-current="page"]', bar)!
  const box = bar.getBoundingClientRect()
  const item = link.getBoundingClientRect()
  return {
    text: link.textContent,
    left: Math.max(0, box.left - item.left),
    right: Math.max(0, item.right - box.right),
    scrollLeft: bar.scrollLeft,
  }
}
/** 지금 메뉴가 다 보일 때까지 기다려 잰다. 끝내 잘려 있으면 잘린 폭이 그대로 남는다. */
async function cutAfterShown() {
  await waitUntil(() => {
    const cut = currentMenuCut()
    return cut.left <= 0.5 && cut.right <= 0.5
  }, 2_000)
  return currentMenuCut()
}

/** 주소로 연 관리자 화면에 할 일 수가 늦게 온다(대기 목록 수 먼저, 새 요청 수 나중) */
async function runLate(out: Record<string, unknown>) {
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '처음에 세지 않음')
  const bar = $('nav.menubar')!
  out.before = await cutAfterShown()
  held.delete('/api/admin/queue/count')
  await waitFor(() => navNames().some((one) => one?.endsWith('(예정일 지남 99+)') ?? false), '예정일 지남 수가 보이지 않음')
  out.overdueCame = await cutAfterShown()
  held.delete('/api/admin/inspections/count')
  await waitFor(() => navNames().some((one) => one?.endsWith('(새 요청 99+)') ?? false), '새 요청 수가 보이지 않음')
  out.receivedCame = await cutAfterShown()
  await settle()

  // 사람이 그려진 화면에서 메뉴 줄을 맨 앞으로 밀어 둠 → 같은 수를 다시 세고 `?` 뒤를 바꿔 다시 그려도 그 자리
  await drawn()
  out.overflow = bar.scrollWidth - bar.clientWidth
  bar.scrollLeft = 0
  const calls = [receivedCalls(), overdueCalls()]
  recount('received')
  recount('overdue')
  await waitFor(() => receivedCalls() > calls[0] && overdueCalls() > calls[1], '다시 세지 않음')
  await settle()
  await router.navigate(`${where()}?page=2`)
  await settle()
  await drawn()
  out.byHand = { ...currentMenuCut(), nav: navNames() }

  // 수가 바뀌어 글자 폭이 달라지면 다시 보이게 민다.
  receivedAnswer = received(7)
  overdueAnswer = overdue(5)
  recount('received')
  recount('overdue')
  await waitFor(() => navNames().some((one) => one?.endsWith('(새 요청 7)') ?? false), '새 요청 7이 보이지 않음')
  await waitFor(() => navNames().some((one) => one?.endsWith('(예정일 지남 5)') ?? false), '예정일 지남 5가 보이지 않음')
  out.changed = await cutAfterShown()
}

/** 위쪽 띠에서 왼쪽부터 놓인 것들의 자리(서비스 이름은 글자의 자리) */
async function runBar(out: Record<string, unknown>) {
  await waitFor(() => receivedCalls() >= 1 && overdueCalls() >= 1, '처음에 세지 않음')
  await settle()
  const textBox = (node: Node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getBoundingClientRect()
  }
  const parts: [string, DOMRect][] = [
    ['서비스 이름', textBox($('.topbar .brand strong')!)],
    ['전환 칸', $('.switch-top')!.getBoundingClientRect()],
    ['표시', $('.who-wide .tag')!.getBoundingClientRect()],
    ['계정', $('.who-wide .account')!.getBoundingClientRect()],
    ['로그아웃', $('.topbar .logout')!.getBoundingClientRect()],
  ]
  const name = $('.who-wide .account-name')!
  out.parts = parts.map(([what, box]) => ({ what, left: box.left, right: box.right, height: box.height }))
  // 이름 뒤의 “님 · 역할” 글자
  const text = $('.who-wide .account-text')!
  out.role = { right: text.getBoundingClientRect().right, textRight: textBox(text.lastChild!).right }
  out.name = { shown: name.clientWidth, full: name.scrollWidth, text: name.textContent }
  out.width = innerWidth
  out.pageWidth = document.documentElement.scrollWidth
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'numbers') await runNumbers(out)
    else if (mode === 'narrow') await runNarrow(out)
    else if (mode === 'timing') await runTiming(out)
    else if (mode === 'noRead') await runNoRead(out)
    else if (mode === 'handle') await runHandle(out)
    else if (mode === 'queue') await runQueue(out)
    else if (mode === 'handleConflict') await runHandleConflict(out)
    else if (mode === 'handleUnknown') await runHandleUnknown(out)
    else if (mode === 'queueCheck') await runQueueCheck(out)
    else if (mode === 'queueCheckJob') await runQueueCheckJob(out)
    else if (mode === 'queueConflict') await runQueueConflict(out)
    else if (mode === 'fail') await runFail(out)
    else if (mode === 'login') await runLogin(out)
    else if (mode === 'kept') await runForbidden(out, false)
    else if (mode === 'lost') await runForbidden(out, true)
    else if (mode === 'lateQueue' || mode === 'lateActions') await runLate(out)
    else if (mode === 'bar' || mode === 'barLong') await runBar(out)
    else out.error = `모르는 할 일 ${mode}`
  } catch (error) {
    out.error = `${String(error)} (주소 ${where()})`
  }
  out.got = got
  out.countSearches = countSearches
  out.missed = missed
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
