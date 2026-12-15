// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 C1(조회 화면)의 화면 시험용 화면.
// tests/recheckC1.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
//   compare:   1280px. 기간 비교에서 한쪽·두 쪽의 유효 관측이 0인 구역의 차이 칸(Q-222), 줄이 없을 때의 “데이터 없음”이 앞서는지
//   fallback:  1280px. 반영 안 된 기간의 주소로 연 뒤 목록·기간 비교에서 사람이 “조회”하면 안내가 사라지는지(재E3-6, Q-205)
//   narrow500: 390px. 목록에서 “조회”가 500으로 실패하면 실패 문구가 화면에 보이는지(재E3-1, Q-195)
//   narrow400: 390px. 목록에서 “조회”가 400(틀린 조건, 칸 없음)으로 실패하면 실패 문구가 화면에 보이는지(재E3-1)
//   presets:   1280px. 조회 조건 10개면 “지금 조건 저장” 단추가 꺼지고 안내, 지우면 켜짐, 다른 창 때문의 409도 같은 글(Q-226)
// 실제 화면(목록 BinsPage, 기간 비교 ComparePage)을 실제 화면 틀(src/auth/Layout.tsx)에 넣는다. 서버는 부르지 않는다: 흉내 fetch가 답한다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { MESSAGES } from '../../src/api/messages.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { ComparePage } from '../../src/pages/ComparePage.tsx'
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
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_admin', display_name: '시험 관리자', role: 'ADMIN' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드·기간 비교', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'PRESETS', name: '조회 조건 저장', path: null, area: 'USER', in_nav: false, actions: ['READ', 'CREATE', 'DELETE'] },
  ],
  first_path: '/bins',
})

const PERIODS = [
  { start: P, end: E, uploaded_at: U },
  { start: P2, end: P, uploaded_at: '2026-11-30 09:00:00' },
]
const periodOf = (start: string | null) => (start === P2 ? { start: P2, end: P } : { start: P, end: E })
const ZONES = ['PZ001', 'PZ002', 'PZ003', 'PZ004', 'PZ005'].map((zone_id) => ({ zone_id, zone_name: `구역${zone_id.slice(-1)}` }))

function row(rank: number, binId: string) {
  return {
    rank,
    bin_id: binId,
    bin_name: `시험 수거함 ${rank}`,
    zone_id: 'PZ005',
    zone_name: '구역5',
    bin_type: '종이팩',
    fill_pct: '90.00',
    threshold_pct: '80.00',
    over_by: '10.00',
    measured_at: '2026-11-30 23:00:00',
    days_ago: 0,
    last_collected_at: null,
    state: 'OVER',
    queued: false,
  }
}
const ROWS = Array.from({ length: 8 }, (_, index) => row(index + 1, `B00${index + 1}`))

/** 기간 비교의 한쪽. count가 null이면 그 기간 결과에 구역 줄이 없음(has_data false) */
function side(start: string, count: number | null, over: number) {
  return {
    period: periodOf(start),
    uploaded_at: U,
    has_data: count !== null,
    over_count: count === null ? null : over,
    measurement_count: count,
    over_rate: count === null || count === 0 ? null : ((over * 100) / count).toFixed(2),
  }
}
/** 구역마다 [고른 기간의 유효 관측, 초과, 비교 기간의 유효 관측, 초과]. 서버는 둘 다 has_data면 차이를 준다. */
const COMPARE: Record<string, [number | null, number, number | null, number]> = {
  PZ001: [0, 0, 12, 3], // 고른 기간이 0
  PZ002: [10, 2, 0, 0], // 비교 기간이 0
  PZ003: [0, 0, 0, 0], // 둘 다 0
  PZ004: [null, 0, 0, 0], // 고른 기간에 줄이 없고 비교 기간이 0 → 데이터 없음이 앞섬
  PZ005: [10, 4, 12, 3], // 둘 다 있음
}

/** 흉내 목록에 줄 답. 'fail'이면 다음 목록 조회를 그 답으로 실패시킨다. */
let listFailure: { status: number; body: unknown } | null = null
/** 저장한 조회 조건. presets 할 일은 10개로 시작한다. */
let presets = Array.from({ length: mode === 'presets' ? 10 : 0 }, (_, index) => ({
  id: index + 1,
  name: `조건 ${index + 1}`,
  q: null,
  zone_id: null,
  bin_type: null,
  state: null,
  sort: null,
  order: null,
  created_at: U,
}))
let posted = 0

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(status: number, body?: unknown) {
  const text = body === undefined ? '' : JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init.method ?? 'GET'
  const path = url.pathname
  if (path === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  if (path === '/api/periods') return reply(200, PERIODS)
  if (path === '/api/zones') {
    return reply(200, { result_state: 'OK', period: periodOf(url.searchParams.get('period_start')), uploaded_at: U, zones: ZONES })
  }
  if (path === '/api/presets' && method === 'GET') return reply(200, presets)
  if (path === '/api/presets' && method === 'POST') {
    posted += 1
    // 다른 창에서 10개째를 저장해 둔 것처럼 409
    return reply(409, { code: 'PRESET_LIMIT', message: '10개까지 저장할 수 있습니다', trace_id: 'c1-limit' })
  }
  if (path.startsWith('/api/presets/') && method === 'DELETE') {
    const id = Number(path.split('/').pop())
    presets = presets.filter((one) => one.id !== id)
    return reply(204)
  }
  if (path === '/api/bins' && method === 'GET') {
    await sleep(150)
    if (listFailure) {
      const failure = listFailure
      listFailure = null
      return reply(failure.status, failure.body)
    }
    const start = url.searchParams.get('period_start')
    return reply(200, { result_state: 'OK', period: periodOf(start), uploaded_at: U, items: ROWS, total: ROWS.length, page: 1, size: 20 })
  }
  if (path === '/api/dashboard/compare') {
    const zone = url.searchParams.get('zone_id') ?? 'PZ005'
    const [baseCount, baseOver, compareCount, compareOver] = COMPARE[zone] ?? COMPARE.PZ005!
    const base = side(url.searchParams.get('period_start') ?? P, baseCount, baseOver)
    const compare = side(url.searchParams.get('compare_start') ?? P2, compareCount, compareOver)
    const diff = base.has_data && compare.has_data ? { over_count: baseOver - compareOver } : null
    const found = ZONES.find((one) => one.zone_id === zone) ?? null
    return reply(200, { result_state: 'OK', zone: found, base, compare, diff })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** 목록 아래 여백: 결과 맨 위를 화면 위쪽까지 굴릴 수 있게 둔 것이다. */
function WithRoom({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <div style={{ height: 1600 }} />
    </>
  )
}

const START: Record<string, string> = {
  compare: `/compare?period=${enc(P)}&compare=${enc(P2)}&zone=PZ001`,
  fallback: `/bins?period=${enc(BAD)}`,
  narrow500: `/bins?period=${enc(P)}`,
  narrow400: `/bins?period=${enc(P)}`,
  presets: `/bins?period=${enc(P)}`,
}
const router = createMemoryRouter(
  [
    {
      element: (
        <>
          <ScrollRestoration />
          <Outlet />
        </>
      ),
      children: [
        {
          element: <Layout />,
          children: [
            { path: '/bins', element: <WithRoom><BinsPage /></WithRoom>, handle: { menu: 'BINS' } satisfies RouteHandle },
            { path: '/compare', element: <ComparePage />, handle: { menu: 'DASHBOARD' } satisfies RouteHandle },
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/bins'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const params = () => Object.fromEntries(new URLSearchParams(router.state.location.search))
const statusNotices = () => [...document.querySelectorAll('[role="status"]')].map((one) => (one.textContent ?? '').trim())
const fallbackShown = () => statusNotices().includes(MESSAGES.PERIOD_FALLBACK)
const listForm = () => $<HTMLFormElement>('#bin-list-form')!
const listRows = () => document.querySelectorAll('.split-main tbody tr, .split-main .bin-card').length

/** React가 받는 방법으로 칸 값을 바꾼다. */
function setValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}

/** 기간 비교의 세 칸: 고른 기간 값, 비교 기간 값, 차이 */
function compareCells(): { base: string; compare: string; diff: string } | null {
  const cells = [...document.querySelectorAll('dl.facts.compare dd')].map((one) => (one.textContent ?? '').trim())
  if (cells.length !== 3) return null
  return { base: cells[0]!, compare: cells[1]!, diff: cells[2]! }
}

async function runCompare(out: Record<string, unknown>) {
  for (const zone of ['PZ001', 'PZ002', 'PZ003', 'PZ004', 'PZ005']) {
    if (params().zone !== zone) await router.navigate(`/compare?period=${enc(P)}&compare=${enc(P2)}&zone=${zone}`)
    const shownZone = () => [...document.querySelectorAll('.card .sub')].some((one) => (one.textContent ?? '').includes(`구역 구역${zone.slice(-1)} ${zone}`))
    await waitFor(shownZone, `${zone} 결과가 없음`)
    await waitFor(() => compareCells() !== null, `${zone} 칸이 없음`)
    out[zone] = compareCells()
  }
}

/** 반영 안 된 기간 주소로 연 목록 → “조회” → 사라짐. 기간 비교도 같다. */
async function runFallback(out: Record<string, unknown>) {
  await waitFor(() => params().period === P && listRows() > 0, '목록이 가장 새 기간으로 옮기지 않음')
  await waitUntil(fallbackShown, 3_000)
  const before = fallbackShown()
  // 같은 조건 그대로 “조회”(다시 받기만 함)
  listForm().querySelector<HTMLButtonElement>('.filter-actions button')!.click()
  await sleep(400)
  out.list = { before, after: fallbackShown(), path: router.state.location.pathname }

  // 다른 조건으로 “조회”해도 사라진 채다
  await router.navigate(`/bins?period=${enc(BAD)}`)
  await waitFor(() => params().period === P && fallbackShown(), '다시 연 목록에 안내가 없음')
  setValue(listForm().querySelector<HTMLSelectElement>('[name="zone_id"], select[name="zone"]')!, 'PZ005')
  await sleep(50)
  listForm().querySelector<HTMLButtonElement>('.filter-actions button')!.click()
  await waitFor(() => params().zone === 'PZ005', '구역 조건이 붙지 않음')
  await sleep(300)
  out.listOther = { after: fallbackShown() }

  // 기간 비교의 고른 기간
  await router.navigate(`/compare?period=${enc(BAD)}&compare=${enc(P2)}`)
  await waitFor(() => router.state.location.pathname === '/compare' && params().period === P, '기간 비교가 가장 새 기간으로 옮기지 않음')
  await waitUntil(fallbackShown, 3_000)
  const compareBefore = fallbackShown()
  await waitFor(() => compareCells() !== null, '기간 비교 칸이 없음')
  $<HTMLFormElement>('form.side-form')!.requestSubmit()
  await sleep(400)
  out.compare = { before: compareBefore, after: fallbackShown() }
}

/** 390px 목록: 조건 칸 “조회” 단추가 화면 가운데쯤일 때 “조회”가 실패한다. */
async function runNarrow(out: Record<string, unknown>, failure: { status: number; body: unknown }) {
  await waitFor(() => listRows() > 0 && $('#bin-list-now') !== null, '처음 목록이 없음')
  const submit = listForm().querySelector<HTMLButtonElement>('.filter-actions button')!
  window.scrollTo({ top: submit.getBoundingClientRect().top + window.scrollY - 300 })
  await sleep(100)
  const before = Math.round(window.scrollY)
  listFailure = failure
  setValue(listForm().querySelector<HTMLSelectElement>('[name="bin_type"]')!, '종이팩')
  await sleep(50)
  submit.click()
  const alertWith = () =>
    [...document.querySelectorAll('.split-list [role="alert"]')].find((one) => (one.textContent ?? '').includes(failure.status === 500 ? '문의 번호' : '조회 조건'))
  await waitFor(() => alertWith() !== undefined, '실패 문구가 없음')
  await sleep(400)
  const alert = alertWith()!.getBoundingClientRect()
  const bar = $('.topbar-main')!.getBoundingClientRect().bottom
  out.narrow = {
    width: innerWidth,
    before,
    after: Math.round(window.scrollY),
    alertTop: Math.round(alert.top),
    alertBottom: Math.round(alert.bottom),
    bar: Math.round(bar),
    innerHeight,
    text: (alertWith()!.textContent ?? '').trim(),
  }
}

async function runPresets(out: Record<string, unknown>) {
  await waitFor(() => listRows() > 0, '처음 목록이 없음')
  // 펼친다
  const details = $<HTMLDetailsElement>('details.presets')!
  details.open = true
  await waitFor(() => document.querySelectorAll('.preset-list li').length === 10, '저장한 조건 10개가 없음')
  const form = () => $<HTMLFormElement>('form.preset-save')!
  const look = () => ({
    disabled: form().querySelector<HTMLButtonElement>('.buttons button')!.disabled,
    hint: form().querySelector('.buttons .sub')?.textContent ?? null,
    alert: form().querySelector('[role="alert"]')?.textContent ?? null,
    full: (form().textContent ?? '').split(MESSAGES.PRESET_FULL).length - 1,
    count: document.querySelectorAll('.preset-list li').length,
  })
  out.full = look()

  // 하나를 지우면 단추가 다시 켜진다.
  const removeButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>('.preset-list li button')].find((one) => one.textContent === '지우기')!
  removeButton().click()
  await waitFor(() => document.querySelectorAll('.preset-list li').length === 9, '지운 뒤 9개가 아님')
  await sleep(100)
  out.removed = look()

  // 다른 창에서 10개째를 저장해 두었다. 이 창은 9개로 알고 저장 → 409 PRESET_LIMIT
  setValue(form().querySelector<HTMLInputElement>('input[name="name"]')!, '열한째')
  await sleep(50)
  form().querySelector<HTMLButtonElement>('.buttons button')!.click()
  await waitFor(() => form().querySelector('[role="alert"]') !== null, '409 문구가 없음')
  await sleep(100)
  out.limit = { ...look(), posted }

  // 하나를 지우면 409 글을 거둔다.
  removeButton().click()
  await waitFor(() => form().querySelector('[role="alert"]') === null, '지운 뒤에도 409 문구가 남음', 5_000)
  await sleep(100)
  out.afterRemove = look()
}

async function run() {
  const out: Record<string, unknown> = { width: innerWidth, mode }
  try {
    if (mode === 'compare') await runCompare(out)
    else if (mode === 'fallback') await runFallback(out)
    else if (mode === 'narrow500') await runNarrow(out, { status: 500, body: { code: 'INTERNAL_ERROR', message: '잠시 후 다시 시도해 주세요', trace_id: 'c1-500' } })
    else if (mode === 'narrow400') await runNarrow(out, { status: 400, body: { code: 'INVALID_FILTER', message: '조회 조건이 올바르지 않습니다' } })
    else if (mode === 'presets') await runPresets(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
