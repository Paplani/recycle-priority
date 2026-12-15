// 목록·대기 목록 “CSV 받기”(설계 5.2절 “CSV 받기 공통”, FR-33, 검수 더-44~47·56·57)의 화면 시험용 화면.
// tests/csvDownload.test.ts가 runFrames로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면 틀과 실제 목록·대기 목록 화면을 넣고, src/main.tsx처럼 401·403 처리를 등록한다.
// 서버는 부르지 않는다(흉내 fetch). 파일은 저장하지 않고 이름과 받은 내용이 그대로인지만 적는다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { setForbiddenHandler, setLoginRequiredHandler } from '../../src/api/client.ts'
import type { DashboardData } from '../../src/api/dashboard.ts'
import { MESSAGES } from '../../src/api/messages.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { markSignedIn } from '../../src/auth/loginNotice.ts'
import { knownMe, leaveAfter401, noteForbidden } from '../../src/auth/session.ts'
import { queryClient } from '../../src/lib/queryClient.ts'
import { QueuePage } from '../../src/pages/admin/QueuePage.tsx'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { Recommended } from '../../src/pages/dashboard/Recommended.tsx'
import { LoginPage, type LoginState } from '../../src/pages/LoginPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

// “place-2”처럼 뒤에 숫자를 붙이면 그 차례까지만 하고 멈춘다(캡처용).
const [mode, stopAt] = location.hash.slice(1).split('-') as [string, string?]
const P30 = { start: '2026-11-30 00:00:00', end: '2026-11-30 12:00:00', uploaded_at: '2026-12-01 09:00:00' }
const P28 = { start: '2026-11-28 00:00:00', end: '2026-11-28 12:00:00', uploaded_at: '2026-12-01 08:00:00' }

const menu = (code: string, name: string, path: string, area: 'USER' | 'ADMIN', actions: string[]) => ({ code, name, path, area, in_nav: true, actions })
const DASHBOARD = menu('DASHBOARD', '대시보드', '/dashboard', 'USER', ['ACCESS', 'READ'])
const BINS = menu('BINS', '목록·상세', '/bins', 'USER', ['ACCESS', 'READ', 'DOWNLOAD'])
const RESULTS = menu('RESULTS', '전처리 결과 관리', '/admin/results', 'ADMIN', ['ACCESS', 'READ', 'DOWNLOAD'])
const QUEUE = menu('QUEUE', '수거 작업 대기 목록', '/admin/queue', 'ADMIN', ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD'])
const without = (one: typeof BINS, action: string) => ({ ...one, actions: one.actions.filter((item) => item !== action) })
const me = (...menus: (typeof BINS)[]) => ({
  user: { id: 1, login_id: 'qa_super', display_name: '시험 최고관리자', role: 'SUPER' },
  menus,
  first_path: '/dashboard',
})
const ME = me(DASHBOARD, BINS, RESULTS, QUEUE)
const ME_QUEUE_NO_DOWNLOAD = me(DASHBOARD, BINS, RESULTS, without(QUEUE, 'DOWNLOAD'))

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
queryClient.setQueryData(['me'], mode === 'queueNoButton' ? ME_QUEUE_NO_DOWNLOAD : ME)
markSignedIn()

type Answer = { status: number; body?: unknown; file?: string } | 'cut'
const ok = (body: unknown): Answer => ({ status: 200, body })
const file = (name: string): Answer => ({ status: 200, file: name })
const FORBIDDEN: Answer = { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } }
const LOGIN_REQUIRED: Answer = { status: 401, body: { code: 'UNAUTHENTICATED', message: '로그인이 필요합니다' } }
const CHANGED: Answer = { status: 409, body: { code: 'RESULT_CHANGED', message: '결과가 다시 반영되었습니다. 목록을 다시 불러온 뒤 받아 주세요' } }
const SERVER_ERROR: Answer = { status: 500, body: { code: 'INTERNAL_ERROR', message: '데이터를 불러오지 못했습니다', trace_id: 'abc123' } }

const row = (rank: number) => ({
  rank,
  bin_id: `B${String(rank).padStart(3, '0')}`,
  bin_name: `시험 수거함 ${rank}`,
  zone_id: 'PZ001',
  zone_name: '금촌2동 행정복지센터',
  bin_type: '종이팩',
  fill_pct: '94.08',
  threshold_pct: '75.00',
  over_by: '19.08',
  measured_at: '2026-11-29 22:59:52',
  days_ago: null,
  last_collected_at: '2026-11-23 23:53:54',
  state: 'OVER',
  queued: false,
})
const queueItem = (id: number) => ({
  id,
  bin_id: `B00${id}`,
  bin_name: `시험 수거함 ${id}`,
  zone_id: 'PZ001',
  zone_name: '금촌2동 행정복지센터',
  period_start: P30.start,
  assignee: '김수거',
  due_date: '2099-12-31 00:00:00',
  status: 'WAITING',
  overdue: false,
  created_at: '2026-12-10 08:30:05',
})

// ---- 흉내 서버의 지금 상태(할 일이 바꾼다) ----
let periodsAnswer: Answer = ok([P30, P28])
let meAnswer: Answer = ok(ME)
let total = 20
let version = '3-4'
/** 목록 조회가 실패하게 할 때 */
let listAnswer: Answer | null = null
let queueTotal = 3
/** 대기 목록 조회가 실패하게 할 때 */
let queueAnswer: Answer | null = null
/** CSV 받기의 답을 차례로. 다 쓰면 마지막 것 */
let exportAnswers: Answer[] = [file('수거권장_2026-11-30_0000.csv')]

/** 받은 요청의 주소(물음표 뒤까지, 푼 글자) */
const calls: string[] = []
const missed: string[] = []
let pending = 0
let served: unknown = null
const saved: { name: string; same: boolean }[] = []

URL.createObjectURL = ((blob: unknown) => (blob === served ? 'blob:same' : 'blob:other')) as typeof URL.createObjectURL
URL.revokeObjectURL = () => {}
const realClick = HTMLAnchorElement.prototype.click
HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
  if (this.href.startsWith('blob:')) saved.push({ name: this.download, same: this.href === 'blob:same' })
  else realClick.call(this)
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(answer: Answer): Response {
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  if (answer.file !== undefined) {
    served = { text: async () => 'CSV' }
    const headers = new Headers({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(answer.file)}`,
    })
    return { status: 200, headers, blob: async () => served } as unknown as Response
  }
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  const headers = new Headers({ 'Content-Type': 'application/json' })
  return { status: answer.status, headers, blob: async () => ({ text: async () => text }) } as unknown as Response
}

function list(url: URL): Answer {
  if (listAnswer) return listAnswer
  // 구역을 고르면 늘 3줄(조건을 바꿔 줄이 생기는 것을 볼 때)
  const count = url.searchParams.has('zone_id') ? 3 : total
  const page = Number(url.searchParams.get('page') ?? '1')
  const first = (page - 1) * 20
  const period = url.searchParams.get('period_start') === P28.start ? P28 : P30
  return ok({
    result_state: 'OK',
    period: { start: period.start, end: period.end },
    uploaded_at: period.uploaded_at,
    result_version: version,
    items: Array.from({ length: Math.max(0, Math.min(20, count - first)) }, (_, index) => row(first + index + 1)),
    total: count,
    page,
    size: 20,
  })
}

function answerFor(url: URL): Answer {
  const path = url.pathname
  if (path === '/api/auth/me') return meAnswer
  if (path === '/api/periods') return periodsAnswer
  if (path === '/api/zones') return ok({ result_state: 'OK', zones: [{ zone_id: 'PZ001', zone_name: '금촌2동 행정복지센터' }] })
  if (path === '/api/presets') return ok({ items: [], total: 0, page: 1, size: 20 })
  if (path === '/api/bins') return list(url)
  if (path === '/api/admin/queue/count') return ok({ overdue: 0 })
  if (path === '/api/admin/queue') {
    if (queueAnswer) return queueAnswer
    const items = Array.from({ length: queueTotal }, (_, index) => queueItem(index + 1))
    return ok({ items, total: queueTotal, page: 1, size: 20 })
  }
  if (path === '/api/bins/export' || path === '/api/admin/queue/export') {
    return exportAnswers.length > 1 ? exportAnswers.shift()! : exportAnswers[0]!
  }
  missed.push(path)
  return 'cut'
}

window.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  if (url.pathname === '/api/auth/csrf') return reply(ok({ csrf_token: 't1' }))
  const path = decodeURIComponent(url.pathname + url.search.replaceAll('+', ' '))
  calls.push(path)
  // 같은 조회를 끝없이 다시 부르면 Chrome이 멈추지 않으므로 거기서 결과를 적고 끝낸다.
  if (calls.length > 120 && !document.body.hasAttribute('data-out')) {
    document.body.setAttribute('data-out', JSON.stringify({ mode, error: '끝없이 다시 부름', calls: calls.slice(-10) }))
  }
  if (calls.length > 120) return new Promise<Response>(() => {})
  const answer = answerFor(url)
  pending += 1
  try {
    await sleep(40)
    return reply(answer)
  } finally {
    pending -= 1
  }
}) as typeof fetch

const DASH = { states: { over: 20, normal: 89, unknown: 11 }, recommended: [1, 2, 3, 4, 5].map(row) } as unknown as DashboardData
const route = (path: string, code: string, area: 'USER' | 'ADMIN', element: React.ReactNode) => ({
  path,
  element,
  handle: (area === 'ADMIN' ? { menu: code, area } : { menu: code }) as RouteHandle,
})
const bins = (query: string) => `/bins?${new URLSearchParams(query)}`
const OVER30 = bins(`period=${P30.start}&state=OVER`)
const START: Record<string, string> = {
  basic: bins(`period=${P30.start}&state=OVER&type=종이팩&sort=bin_id&order=desc`),
  past: bins(`period=${P28.start}&state=OVER`),
  dialog: bins(`period=${P28.start}&state=OVER`),
  changed: bins(`period=${P30.start}&state=OVER&page=2`),
  changedZero: bins(`period=${P30.start}&state=OVER&q=B001`),
  placeLong: bins(`period=${P30.start}&state=OVER&type=종이팩&zone=PZ001&q=금촌2동 행정복지센터 실습 수거함&sort=over_by&order=desc`),
  placeQueue: '/admin/queue?status=WAITING',
  queue: '/admin/queue?status=WAITING',
  queueEmpty: '/admin/queue',
  queueFail: '/admin/queue?status=WAITING',
  queueForbidden: '/admin/queue',
  queueNoButton: '/admin/queue',
  dashboard: '/dashboard',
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
            route('/dashboard', 'DASHBOARD', 'USER', <Recommended data={DASH} period={P30.start} zone="" canOpen />),
            route('/bins', 'BINS', 'USER', <BinsPage />),
            route('/admin/results', 'RESULTS', 'ADMIN', <h1>결과 화면</h1>),
            route('/admin/queue', 'QUEUE', 'ADMIN', <QueuePage />),
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? OVER30] },
)
// src/main.tsx와 같다(401 → 로그인 화면, 403 → 메뉴를 다시 물음).
setLoginRequiredHandler(({ saves }) => {
  void leaveAfter401(saves, router.state.location.pathname, (notice) => {
    const state: LoginState | null = notice ? { notice } : null
    return router.navigate('/login', { replace: true, state })
  })
})
setForbiddenHandler(({ auto }) => noteForbidden(auto, router.state.location.pathname))

// ---- 도우미 ----

const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]
const buttonByText = (text: string, from: ParentNode = document) =>
  $$<HTMLButtonElement>('button', from).find((one) => one.textContent?.trim() === text)
const csvButton = () => buttonByText('CSV 받기')
const exports = () => calls.filter((path) => path.includes('/export'))
const lists = () => calls.filter((path) => path.startsWith('/api/bins?'))
const rowsShown = () => $$('main tbody tr').length
const dialog = () => $<HTMLDialogElement>('dialog[open]')
const where = () => decodeURIComponent((router.state.location.pathname + router.state.location.search).replaceAll('+', ' '))
async function settle() {
  await sleep(80)
  await waitUntil(() => pending === 0, 5_000)
  await sleep(150)
}
/** 단추와 그 옆에 보이는 것 */
function view() {
  const button = csvButton()
  return {
    button: button ? (button.disabled ? 'off' : 'on') : 'none',
    lines: [...$$('.csv-error > span:first-child'), ...$$('.csv-empty')].map((one) => one.textContent),
    stale: $$('main [role="alert"]').some((one) => one.textContent!.includes('새로고침하지 못했습니다')),
    trace: $('.csv-error .trace')?.textContent ?? null,
    retry: $$('.csv-error button').map((one) => one.textContent),
    rows: rowsShown(),
    exports: exports().length,
    saved: saved.map((one) => one.name),
    dialog: dialog() !== null,
    path: where(),
  }
}
async function ready() {
  await waitFor(() => rowsShown() > 0 || document.body.textContent!.includes(MESSAGES.NO_ROWS), '목록이 없음')
  await settle()
}
async function press() {
  csvButton()!.click()
  await settle()
}
function setValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}
type Out = Record<string, unknown>
/** 단추의 자리와, 문구가 단추 왼쪽(beside)인지 아래(below)인지. 높이는 줄 맨 위에서 잰다. */
function placeNow(row: string) {
  const line = $(row)!.getBoundingClientRect()
  const box = csvButton()!.getBoundingClientRect()
  const notes = $('.csv-notes')?.getBoundingClientRect()
  return {
    left: Math.round(box.left),
    top: Math.round(box.top - line.top),
    end: Math.round(line.right - box.right),
    lines: view().lines.length,
    notes: !notes ? 'none' : notes.right <= box.left && notes.top < box.bottom ? 'beside' : notes.top >= box.bottom ? 'below' : 'other',
    notesEnd: notes ? Math.round(line.right - notes.right) : null,
    inside: !notes || (notes.left >= line.left - 1 && notes.right <= line.right + 1),
  }
}
/** 문구 없음 → 500 → 끊김 → 0줄이 된 때(목록은 409와 두 줄, 대기 목록은 한 줄)의 단추 자리를 차례로 잰다. */
async function measurePlaces(out: Out, row: string, last: () => void) {
  const trouble = { status: 500, body: { code: 'INTERNAL_ERROR', message: '데이터를 불러오지 못했습니다', trace_id: 'dc76976f04f87645' } }
  const steps: (() => void)[] = [() => {}, () => (exportAnswers = [trouble]), () => (exportAnswers = ['cut']), last]
  await ready()
  const places = []
  for (const [index, step] of steps.entries()) {
    step()
    if (index > 0) await press()
    await settle()
    places.push(placeNow(row))
    if (String(index) === stopAt) break
  }
  out.places = places
}
const zeroAfter409 = () => {
  exportAnswers = [CHANGED]
  listAnswer = ok({ result_state: 'OK', period: { start: P30.start, end: P30.end }, uploaded_at: P30.uploaded_at, result_version: '3-5', items: [], total: 0, page: 1, size: 20 })
}

// ---- 할 일 ----

const jobs: Record<string, (out: Out) => Promise<void>> = {
  /** 더-44: 걸린 조건과 result_version, 쪽 빠짐, 조회하지 않은 값은 쓰지 않음, 받는 동안 한 번만 */
  async basic(out) {
    out.loading = csvButton() === undefined
    await ready()
    out.first = view()
    const button = csvButton()!.getBoundingClientRect()
    const now = $('#bin-list-now')!.getBoundingClientRect()
    out.place = { right: Math.round($('.list-now')!.getBoundingClientRect().right - button.right), sameRow: button.top < now.bottom, after: button.left >= now.right }
    setValue($<HTMLInputElement>('[name="q"]')!, '고쳐 쓰는 중')
    await sleep(50)
    const target = csvButton()!
    target.click()
    target.click()
    await sleep(15)
    out.busy = view()
    csvButton()!.click()
    await settle()
    out.after = view()
    out.same = saved.every((one) => one.same)
  },
  /** 쪽을 옮겨도 쪽은 보내지 않는다(120줄 가운데 2쪽) */
  async page(out) {
    total = 120
    await ready()
    await router.navigate(`${OVER30}&page=2`)
    await settle()
    await press()
    out.after = view()
  },
  /** 더-45·56: 지난 기간 확인창, 취소, 500 → 다시 시도 → 끊김 → 다시 시도(확인창 없음) */
  async past(out) {
    exportAnswers = [SERVER_ERROR, 'cut', file('수거권장_2026-11-28_0000.csv')]
    await ready()
    csvButton()!.focus()
    await press()
    out.asked = { ...view(), title: dialog()?.querySelector('h2')?.textContent, buttons: $$('button', dialog()!).map((one) => one.textContent) }
    buttonByText('취소', dialog()!)!.click()
    await settle()
    out.cancelled = { ...view(), focus: document.activeElement === csvButton() }
    await press()
    buttonByText('받기', dialog()!)!.click()
    await settle()
    out.failed = view()
    buttonByText('다시 시도', $('.csv-error')!)!.click()
    await settle()
    out.cut = view()
    buttonByText('다시 시도', $('.csv-error')!)!.click()
    await settle()
    out.done = view()
  },
  /** 캡처용: 확인창을 열어 둔다 */
  async dialog(out) {
    await ready()
    await press()
    out.asked = view()
  },
  /** 더-45: 21줄의 2쪽에서 받기 → 409 → 다시 부르니 20줄(1쪽으로 옮김). 문구는 남고 새 판으로 받는다 */
  async changed(out) {
    total = 21
    exportAnswers = [CHANGED, file('수거권장_2026-11-30_0000.csv')]
    await ready()
    total = 20
    version = '3-5'
    const before = lists().length
    await press()
    await settle()
    out.conflict = { ...view(), reloaded: lists().length - before }
    await press()
    out.after = view()
  },
  /** 더-45(Q-294): 409 뒤 다시 부른 목록이 0줄이면 두 줄, 단추 끔. 조건을 바꿔 줄이 생기면 켜짐 */
  async changedZero(out) {
    total = 1
    exportAnswers = [CHANGED]
    await ready()
    out.first = view()
    total = 0
    version = '3-5'
    await press()
    await settle()
    out.conflict = view()
  },
  async changedZeroNext(out) {
    await jobs.changedZero!(out)
    await router.navigate(bins(`period=${P30.start}&state=OVER&zone=PZ001`))
    await settle()
    out.other = view()
  },
  /** 더-45: 처음부터 0줄이면 서버를 부르지 않는다 */
  async zero(out) {
    total = 0
    await ready()
    csvButton()!.click()
    await settle()
    out.after = view()
  },
  /** 서버가 0줄이라고 답함 → 끔. 같은 조건으로 다시 조회해 줄이 있으면 켜짐 */
  async serverZero(out) {
    exportAnswers = [ok({ row_count: 0 })]
    await ready()
    await press()
    out.empty = view()
    buttonByText('조회')!.click()
    await settle()
    out.again = view()
  },
  /** 더-47: 다운로드만 거둠. 그 메뉴의 DOWNLOAD 하나만 지우고 다른 메뉴는 그대로. 다른 화면에 다녀와도 숨음 */
  async forbidden(out) {
    exportAnswers = [FORBIDDEN]
    // 다시 받은 메뉴에는 결과 관리도 없다. 지금 메뉴에서는 DOWNLOAD 하나만 지워야 한다.
    meAnswer = ok(me(DASHBOARD, without(BINS, 'DOWNLOAD'), QUEUE))
    await ready()
    const before = calls.filter((path) => path.startsWith('/api/auth/me')).length
    await press()
    out.after = { ...view(), me: calls.filter((path) => path.startsWith('/api/auth/me')).length - before }
    out.menus = knownMe()?.menus.map((item) => `${item.code}:${item.actions.join(',')}`)
    await router.navigate('/dashboard')
    await settle()
    await router.navigate(OVER30)
    await settle()
    out.back = view()
  },
  /** 메뉴를 다시 받지 못해도 숨긴다 */
  async forbiddenMeCut(out) {
    exportAnswers = [FORBIDDEN]
    meAnswer = 'cut'
    await ready()
    await press()
    out.after = view()
  },
  /** 더-47: 목록 메뉴 권한을 거둠(Q-220) */
  async lost(out) {
    exportAnswers = [FORBIDDEN]
    meAnswer = ok(me(DASHBOARD, RESULTS, QUEUE))
    await ready()
    // 두 403을 가르기 전에 “권한이 없습니다”가 잠깐 보이지 않는지
    let flashed = false
    const watch = new MutationObserver(() => {
      if ($('.csv-error')) flashed = true
    })
    watch.observe(document.body, { childList: true, subtree: true })
    await press()
    await waitFor(() => document.body.textContent!.includes(MESSAGES.MENU_LOST), '권한이 없어졌다는 글이 없음')
    watch.disconnect()
    out.after = { ...view(), alerts: $$('main [role="alert"]').map((one) => one.textContent), nav: $$('nav.menubar a').map((one) => one.textContent), flashed }
  },
  /** 더-47: 로그인이 끝남 */
  async login(out) {
    exportAnswers = [LOGIN_REQUIRED]
    meAnswer = LOGIN_REQUIRED
    await ready()
    await press()
    await waitFor(() => where() === '/login' && $('h1')?.textContent === '로그인', '로그인 화면으로 가지 않음')
    await settle()
    out.after = { path: where(), alerts: $$('[role="alert"], [role="status"]').map((one) => one.textContent), saved: saved.length }
  },
  /** Q-292: 기간 목록만 실패하면 끔(받기 쪽 문구 없음). 다시 시도로 받으면 켬 */
  async periodsFail(out) {
    periodsAnswer = { ...(SERVER_ERROR as object) } as Answer
    await ready()
    csvButton()!.click()
    await settle()
    out.failed = { ...view(), notice: $('.split-side .notice span')?.textContent }
    periodsAnswer = ok([P30, P28])
    buttonByText('다시 시도', $('.split-side .notice')!)!.click()
    await settle()
    out.again = view()
    await press()
    out.after = view()
  },
  /** 더-56: 반영된 결과가 없음 / 조회 실패 / 틀린 조건에는 단추가 없다 */
  async noResult(out) {
    periodsAnswer = ok([])
    listAnswer = ok({ result_state: 'NO_RESULT' })
    await waitFor(() => document.body.textContent!.includes(MESSAGES.NO_RESULT_WAIT), '빈 화면 안내가 없음')
    out.after = view()
  },
  async listFail(out) {
    listAnswer = SERVER_ERROR
    await waitFor(() => document.body.textContent!.includes(MESSAGES.LOAD_FAILED), '실패 문구가 없음')
    await settle()
    out.failed = view()
    listAnswer = null
    buttonByText('다시 시도', $('.split-main')!)!.click()
    await settle()
    out.shown = view()
    // 같은 조건의 재조회가 실패해 앞의 줄이 남아 있으면 단추도 남는다(Q-178·Q-301 ⓐ)
    listAnswer = SERVER_ERROR
    buttonByText('조회')!.click()
    await settle()
    out.kept = view()
    listAnswer = 'cut'
    buttonByText('조회')!.click()
    await settle()
    out.keptCut = view()
    await press()
    out.received = view()
    // 주소의 틀린 조건(400)으로 앞의 줄이 남아 있으면 숨긴다(Q-301 ⓑ)
    listAnswer = { status: 400, body: { code: 'INVALID_FILTER', message: '조회 조건이 올바르지 않습니다', field: 'zone_id' } }
    await router.navigate(`${OVER30}&zone=PZ999`)
    await settle()
    out.badFilter = view()
  },
  /** 받는 동안 조건을 바꾸면 앞 조건의 오류는 보이지 않는다. 문구는 조건을 바꾸면 지워진다 */
  async moved(out) {
    exportAnswers = [SERVER_ERROR]
    await ready()
    await press()
    out.failed = view()
    await router.navigate(bins(`period=${P30.start}&state=OVER&zone=PZ001`))
    await settle()
    out.cleared = view()
    csvButton()!.click()
    await sleep(10)
    await router.navigate(OVER30)
    await settle()
    out.late = view()
  },
  /** 390px: 500 문구·문의 번호·단추가 화면 안에 들어오고 누르는 곳이 44px 이상 */
  async narrow(out) {
    exportAnswers = [SERVER_ERROR]
    await ready()
    await press()
    const boxes = $$('.csv-download, .csv-download button').map((one) => one.getBoundingClientRect())
    out.after = { ...view(), inside: boxes.every((box) => box.left >= 0 && box.right <= innerWidth), scroll: document.documentElement.scrollWidth - innerWidth }
    // 닫힌 확인창 안의 단추는 그려지지 않아 뺀다
    out.touch = $$('.csv-download button:not(dialog *)').map((one) => {
      const box = one.getBoundingClientRect()
      return Math.min(box.width, box.height)
    })
    out.below = $('.csv-download')!.getBoundingClientRect().top >= $('#bin-list-now')!.getBoundingClientRect().bottom
    out.color = getComputedStyle($('.csv-error')!).color
  },
  /** 더-46: 상태 거르기 그대로, 확인창 없음 / 더-56: 1건을 지운 뒤 받기 → 0줄 */
  async queue(out) {
    exportAnswers = [file('수거대기_2026-12-11.csv'), ok({ row_count: 0 })]
    await ready()
    const box = csvButton()!.getBoundingClientRect()
    const form = $('form.list-form')!.getBoundingClientRect()
    out.place = { inForm: csvButton()!.closest('form.list-form') !== null, gap: Math.round(form.right - box.right) }
    await press()
    out.after = view()
    await press()
    out.empty = view()
  },
  /** 문구가 나와도 단추가 움직이지 않는다(설계 5.2절·5.3절 “지금 조건” 줄 오른쪽 끝) */
  place: (out) => measurePlaces(out, '.now-row', zeroAfter409),
  placeLong: (out) => measurePlaces(out, '.now-row', zeroAfter409),
  placeQueue: (out) => measurePlaces(out, '.list-form > .buttons', () => (exportAnswers = [ok({ row_count: 0 })])),
  async queueEmpty(out) {
    queueTotal = 0
    await ready()
    csvButton()!.click()
    await settle()
    out.after = view()
  },
  /** Q-301: 재조회가 500·끊김이면 단추를 남기고, 주소의 틀린 상태(400)면 숨긴다 */
  async queueFail(out) {
    await ready()
    queueAnswer = SERVER_ERROR
    buttonByText('조회')!.click()
    await settle()
    out.kept = view()
    queueAnswer = 'cut'
    buttonByText('조회')!.click()
    await settle()
    out.keptCut = view()
    queueAnswer = { status: 400, body: { code: 'INVALID_FILTER', message: '조회 조건이 올바르지 않습니다', field: 'status' } }
    await router.navigate('/admin/queue?status=NONE')
    await settle()
    out.badFilter = view()
  },
  async queueForbidden(out) {
    exportAnswers = [FORBIDDEN]
    meAnswer = ok(ME_QUEUE_NO_DOWNLOAD)
    await ready()
    await press()
    out.after = { ...view(), edit: buttonByText('고치기') !== undefined }
  },
  async queueNoButton(out) {
    await ready()
    out.after = view()
  },
  /** 더-44: 대시보드의 수거 권장 상위 5에는 없다 */
  async dashboard(out) {
    await waitFor(() => rowsShown() === 5, '상위 5줄이 없음')
    out.after = view()
  },
}

async function run() {
  const out: Out = { mode }
  try {
    const job = jobs[mode]
    if (!job) throw new Error(`모르는 할 일 ${mode}`)
    await job(out)
  } catch (error) {
    out.error = `${String(error)} (주소 ${where()})`
    out.text = $('main')?.textContent?.slice(0, 300)
  }
  out.exports = exports()
  out.missed = missed
  document.body.setAttribute('data-out', JSON.stringify(out))
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)
void run()
