// 화면 QA 2차 시험용 화면(tests/screenQa2.test.ts가 vite로 묶어 헤드리스 Chrome에서 연다).
import { FEW_PERIODS, NO_HISTORY } from './prevDay.ts'
// 실제 대시보드·기간 비교·목록 화면을 그려, 탭 줄 자리(M-19), 조회 조건 10개 안내(M-32, Q-188),
// 새로고침 실패 문구의 시각(M-10, Q-187), 재조회가 실패한 목록의 제목 줄(M-04, Q-178)을 적는다.
// 서버는 부르지 않는다: 값은 미리 넣어 두고, 조건 저장(POST /api/presets)만 흉내 fetch가 409로 답한다.
// “끊김”을 켜면 모든 조회가 연결 끊김(TypeError)으로 실패한다.
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { formatKst } from '../../src/lib/format.ts'
import { listQuery, readListFilter } from '../../src/lib/bins.ts'
import { queryClient } from '../../src/lib/queryClient.ts'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { ComparePage } from '../../src/pages/ComparePage.tsx'
import { DashboardPage } from '../../src/pages/DashboardPage.tsx'
import { waitFor, waitUntil } from './waitFor.ts'

const P = '2026-11-30 00:00:00'
const E = '2026-12-01 00:00:00'
const P0 = '2026-11-29 00:00:00'
const U = '2026-12-01 09:00:00'
const LIMIT = '10개까지 저장할 수 있습니다'
/** 화면이 고른 글(2026-12-10 Q-226). 단추 옆 안내와 409 PRESET_LIMIT가 같은 글 */
const FULL = '10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.'
// 기간 목록·구역 목록은 앞에, 본 조회·목록은 뒤에 받은 것으로 둔다(Q-187 예: 앞 기간 값을 받은 시각과 지금 값을 받은 시각이 다름).
const T1 = Date.now() - 4000
const T2 = Date.now() - 1000

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드·기간 비교', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'PRESETS', name: '조회 조건 저장', path: null, area: 'USER', in_nav: false, actions: ['READ', 'CREATE'] },
  ],
  first_path: '/dashboard',
})
const period = { start: P, end: E }
queryClient.setQueryData(['dashboard', 'periods'], [{ ...period, uploaded_at: U }, { start: P0, end: P, uploaded_at: U }], { updatedAt: T1 })
queryClient.setQueryData(
  ['dashboard', 'zones', P],
  { result_state: 'OK', period, uploaded_at: U, zones: [{ zone_id: 'PZ001', zone_name: '가' }] },
  { updatedAt: T1 },
)
const row = {
  rank: 1,
  bin_id: 'B001',
  bin_name: '시험 수거함',
  zone_id: 'PZ001',
  zone_name: '가',
  bin_type: 'PET',
  fill_pct: '90.00',
  threshold_pct: '80.00',
  over_by: '10.00',
  measured_at: '2026-11-30 23:00:00',
  days_ago: 0,
  last_collected_at: null,
  state: 'OVER',
}
queryClient.setQueryData(
  ['dashboard', 'main', P, ''],
  {
    result_state: 'OK',
    period,
    uploaded_at: U,
    kpi: { over_bins: 1, over_count: 3 },
    measurement_count: 10,
    over_rate: '30.00',
    ...NO_HISTORY,
    states: { over: 1, normal: 0, unknown: 0, total: 1 },
    zones: [{ zone_id: 'PZ001', zone_name: '가', over_count: 3, measurement_count: 10, over_rate: '30.00', repeat: FEW_PERIODS }],
    recommended: [row],
    bins: [],
    default_bin_id: null,
  },
  { updatedAt: T2 },
)
queryClient.setQueryData(
  ['bins', 'list', listQuery(readListFilter(new URLSearchParams(`period=${P}`)))],
  { result_state: 'OK', period, uploaded_at: U, items: [row], total: 1, page: 1, size: 20 },
  { updatedAt: T2 },
)
queryClient.setQueryData(
  ['presets'],
  Array.from({ length: 10 }, (_, at) => ({
    id: at + 1,
    name: `조건 ${at + 1}`,
    q: null,
    zone_id: null,
    bin_type: null,
    state: null,
    sort: null,
    order: null,
    created_at: U,
  })),
)

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(chatbotKeysPage.tsx와 같은 까닭). */
function reply(status: number, body: unknown) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}
window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  if (url.pathname === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  if (url.pathname === '/api/presets' && init.method === 'POST') {
    return reply(409, { code: 'PRESET_LIMIT', message: LIMIT, trace_id: 'qa2' })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const scenes: [string, string, ReactNode][] = [
  ['dash', `/dashboard?period=${encodeURIComponent(P)}`, <DashboardPage />],
  ['compare', `/compare?period=${encodeURIComponent(P)}&compare=${encodeURIComponent(P0)}`, <ComparePage />],
  ['list', `/bins?period=${encodeURIComponent(P)}`, <BinsPage />],
]
for (const [id, path, page] of scenes) {
  const box = document.createElement('div')
  box.id = id
  box.style.width = '1000px'
  document.getElementById('root')!.append(box)
  createRoot(box).render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
}

const wait = (ms = 50) => new Promise((done) => setTimeout(done, ms))
const box = (id: string) => document.getElementById(id)!
const steps: Record<string, unknown> = { t1: formatKst(T1), t2: formatKst(T2) }

/** 탭 줄이 작업 칸 맨 위(제목 줄 위)에 있는지와 그 높이 */
function tabsPlace(id: string) {
  const first = box(id).firstElementChild
  const tabs = box(id).querySelector('nav.tabs')
  return {
    firstIsTabs: first !== null && first === tabs,
    nextIsTitle: tabs?.nextElementSibling?.classList.contains('page-top') ?? false,
    top: tabs ? Math.round(tabs.getBoundingClientRect().top - box(id).getBoundingClientRect().top) : null,
  }
}

const countLimit = (text: string | null | undefined) => (text ?? '').split(FULL).length - 1

/** 세 화면이 다 그려졌는지: 대시보드·기간 비교의 탭 줄과 제목 줄, 목록의 조건 저장 칸과 표 줄 */
const drawn = (id: string) => box(id).querySelector('nav.tabs') !== null && box(id).querySelector('.page-top') !== null
const listDrawn = () =>
  box('list').querySelector('form.preset-save') !== null && box('list').querySelectorAll('.split-main tbody tr').length > 0

async function run() {
  // Chrome이 바쁘면 300ms 안에 다 그려지지 않는다. 필요한 요소가 나타날 때까지 기다린다(10초까지).
  await waitFor(() => drawn('dash') && drawn('compare'), '대시보드·기간 비교의 탭 줄과 제목 줄이 없음')
  await waitFor(listDrawn, '조건 저장 칸이 없음')
  steps.dashTabs = tabsPlace('dash')
  steps.compareTabs = tabsPlace('compare')

  // M-32: 10개를 저장한 뒤 11개째를 저장하면 409. 같은 글은 한 번만 보인다.
  const form = box('list').querySelector<HTMLFormElement>('form.preset-save')
  if (!form) throw new Error('조건 저장 칸이 없음')
  steps.limitBefore = {
    count: countLimit(form.textContent),
    hint: form.querySelector('.buttons .sub')?.textContent ?? null,
    disabled: form.querySelector<HTMLButtonElement>('.buttons button')?.disabled ?? null,
  }
  // 단추는 꺼져 있다(Q-226). 다른 창에서 보낸 것처럼 폼을 바로 보내 409를 받는다.
  form.requestSubmit()
  for (let left = 40; left > 0 && !form.querySelector('[role="alert"]'); left -= 1) await wait()
  steps.limitAfter = {
    count: countLimit(form.textContent),
    alert: form.querySelector('[role="alert"]')?.textContent ?? null,
    hint: form.querySelector('.buttons .sub')?.textContent ?? null,
  }

  // M-10, M-04: 같은 조건으로 다시 부른 조회가 모두 연결 끊김으로 실패한다.
  await queryClient.refetchQueries({ queryKey: ['dashboard'] }).catch(() => {})
  await queryClient.refetchQueries({ queryKey: ['bins', 'list'] }).catch(() => {})
  const failedText = (id: string) =>
    [...box(id).querySelectorAll('.notice-warn[role="alert"]')].map((el) => el.textContent ?? '').find((text) => text.includes('새로고침하지 못했습니다')) ?? null
  // 실패 문구가 두 화면에 나타날 때까지 기다린다(5초까지). 나타나지 않으면 그대로 적어 단언이 알린다.
  await waitUntil(() => failedText('dash') !== null && failedText('list') !== null, 5_000)
  steps.dashRefresh = { notice: failedText('dash'), caption: box('dash').querySelector('.page-meta .caption')?.textContent ?? null }
  steps.listRefresh = {
    notice: failedText('list'),
    caption: box('list').querySelector('.page-meta .caption')?.textContent ?? null,
    rows: box('list').querySelectorAll('.split-main tbody tr').length,
  }
  document.body.setAttribute('data-out', JSON.stringify(steps))
}

run().catch((error) => document.body.setAttribute('data-out', JSON.stringify({ ...steps, error: String(error) })))
