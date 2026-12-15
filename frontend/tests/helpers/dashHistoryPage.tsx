// 대시보드의 전날 같은 시각과의 차이(tests/dashboardDiff.test.ts)와 반복 초과(tests/repeatOver.test.ts)의 화면 시험용 화면.
// 주소의 # 뒤 글자로 흉내 답(dashHistoryData.ts의 이름)을 고른다. 실제 화면 틀·화면·styles.css를 쓰고 서버는 부르지 않는다.
//   `<이름>`: 그 답의 화면을 열어 보이는 글과 겹침을 적는다.
//   `first500`: 대시보드의 처음 조회가 500.
//   `refresh500`: d30을 연 뒤 1분 새로고침이 모두 500. 앞뒤를 적는다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { MESSAGES } from '../../src/api/messages.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { DashboardPage } from '../../src/pages/DashboardPage.tsx'
import { ZoneDetailPage } from '../../src/pages/ZoneDetailPage.tsx'
import '../../src/styles.css'
import { D28, DASHBOARDS, DETAILS, UPLOADED } from './dashHistoryData.ts'
import { waitFor } from './waitFor.ts'

const mode = location.hash.slice(1)
const detail = DETAILS[mode]
const main = DASHBOARDS[mode] ?? DASHBOARDS.d30!
const shown = detail ?? main
/** 구역을 고른 대시보드면 그 구역 */
const zone = !detail && main.states.total < 100 ? (main.zones[0]?.zone_id ?? 'PZ014') : ''
let failing = mode === 'first500'

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
const ME = {
  user: { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
  ],
  first_path: '/dashboard',
}
queryClient.setQueryData(['me'], ME)
queryClient.setQueryDefaults(['me'], { staleTime: Infinity })

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(status: number, body: unknown) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}
const missed: string[] = []
const dashCalls: string[] = []
const ok = { result_state: 'OK', period: shown.period, uploaded_at: UPLOADED }
window.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input))
  const path = url.pathname
  if (path === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  if (path === '/api/auth/me') return reply(200, ME)
  if (path === '/api/dashboard') dashCalls.push(url.search)
  if (failing && path === '/api/dashboard') return reply(500, { code: 'INTERNAL_ERROR', message: MESSAGES.LOAD_FAILED, trace_id: 'dash500' })
  if (path === '/api/periods') {
    const periods = [shown.period, ...(shown.period.start > D28.start ? [D28] : [])]
    return reply(200, periods.map((period) => ({ ...period, uploaded_at: UPLOADED })))
  }
  if (path === '/api/zones') return reply(200, { ...ok, zones: DASHBOARDS.d30!.zones.map(({ zone_id, zone_name }) => ({ zone_id, zone_name })) })
  if (path === '/api/dashboard') return reply(200, main)
  if (path === '/api/dashboard/trend') {
    return reply(200, { ...ok, bin: { bin_id: 'B008', bin_name: '시험 수거함 B008' }, threshold_pct: '80.00', points: [] })
  }
  if (detail && path === `/api/zones/${detail.zone_id}`) return reply(200, detail)
  missed.push(path)
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const q = encodeURIComponent(shown.period.start)
const start = detail ? `/zones/${detail.zone_id}?period=${q}` : `/dashboard?period=${q}${zone && `&zone=${zone}`}`
const router = createMemoryRouter(
  [
    {
      element: <Layout />,
      children: [
        { path: '/dashboard', element: <DashboardPage />, handle: { menu: 'DASHBOARD' } as RouteHandle },
        { path: '/zones/:id', element: <ZoneDetailPage />, handle: { menu: 'BINS' } as RouteHandle },
      ],
    },
  ],
  { initialEntries: [start] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const all = (selector: string, from: ParentNode = document) => [...from.querySelectorAll(selector)]
const text = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const texts = (selector: string, from: ParentNode = document) => all(selector, from).map(text)

interface Named {
  name: string
  box: DOMRect
}
/** 겹친 짝의 이름. 1px까지는 봐준다. */
function overlaps(items: Named[]): string[] {
  const out: string[] = []
  items.forEach((a, at) =>
    items.slice(at + 1).forEach((b) => {
      const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left)
      const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
      if (x > 1 && y > 1) out.push(`${a.name} × ${b.name}`)
    }),
  )
  return out
}
/** 글이 담긴 상자(카드·차트) 밖으로 나간 것 */
function outside(items: Named[], box: DOMRect): string[] {
  return items.filter((item) => item.box.left < box.left - 1 || item.box.right > box.right + 1).map((item) => item.name)
}
const named = (elements: Element[]): Named[] => elements.map((element) => ({ name: text(element), box: element.getBoundingClientRect() }))

/** 글자표 모양(계산된 스타일) */
function tagLook(element: Element) {
  const style = getComputedStyle(element)
  return { color: style.color, background: style.backgroundColor, border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}` }
}

function readDashboard() {
  const kpis = all('.kpi').map((card) => {
    const lines = all('.state, .big, .kpi-diff p, .legend-states', card)
    return {
      big: text(card.querySelector('.big')) || text(card.querySelector('.state')),
      diff: text(card.querySelector('.kpi-diff-value')),
      color: getComputedStyle(card.querySelector('.kpi-diff-value')!).color,
      sub: texts('.kpi-diff .sub', card),
      faults: [...overlaps(named(lines)), ...outside(named(lines), card.getBoundingClientRect())],
    }
  })
  const card = all('.charts .card')[0]!
  const chart = card.querySelector('.chart')
  const marks = chart ? all('.repeat-mark', chart) : []
  const words = chart ? named([...all('.chart-value', chart), ...all('text:has(.chart-id)', chart), ...marks]) : []
  const tag = card.querySelector('.repeat-tag')
  const rect = marks[0]?.querySelector('rect')
  return {
    kpis,
    marked: marks.map((mark) => mark.closest('.chart-link, [role="img"]')?.getAttribute('aria-label')),
    markText: marks.map(text),
    barNames: chart ? all('.chart-link, [role="img"]', chart).length : 0,
    notes: texts('.repeat-notes li', card),
    few: texts('.repeat-few', card),
    /** 차트 → 까닭 줄·판정 못 함 글 → “표로 보기” 차례 */
    order: [...card.children].map((child) => child.className || child.tagName.toLowerCase()),
    tag: tag && tagLook(tag),
    mark: rect && { fill: getComputedStyle(rect).fill, stroke: getComputedStyle(rect).stroke, width: getComputedStyle(rect).strokeWidth },
    recommended: all('[data-label], td, li', all('.main .card')[0]!).map(text).join(' ').match(/B\d{3}/g)?.filter((id, at, list) => list.indexOf(id) === at) ?? [],
    chartFaults: chart
      ? [...overlaps(words), ...outside(words, chart.getBoundingClientRect()), ...outside(named(all('.repeat-notes li, .repeat-few', card)), card.getBoundingClientRect())]
      : [],
  }
}

function readDetail() {
  const head = document.querySelector('.zone-head')!
  const items = named([...head.children])
  const tag = head.querySelector('.repeat-tag')
  return {
    head: [...head.children].map(text),
    tag: tag && tagLook(tag),
    body: text(document.querySelector('main')),
    faults: [...overlaps(items), ...outside(items, head.closest('.card')!.getBoundingClientRect())],
  }
}

async function run() {
  const out: Record<string, unknown> = { mode, width: innerWidth }
  try {
    if (mode === 'first500') {
      await waitFor(() => /불러오지 못했습니다/.test(text(document.querySelector('main'))), '조회 실패 글')
      out.body = text(document.querySelector('main'))
      out.kpiCount = all('.kpi').length
    } else if (detail) {
      await waitFor(() => all('.zone-head').length > 0, '구역 상세 머리')
      await sleep(200)
      out.detail = readDetail()
    } else {
      await waitFor(() => all('.kpi').length === 2 && all('.charts .card').length === 2, 'KPI 두 카드')
      if (main.zones.length > 0) await waitFor(() => all('.charts .chart .bar').length > 0, '구역 막대')
      await sleep(300)
      out.dash = readDashboard()
      if (mode === 'refresh500') {
        failing = true
        const before = dashCalls.length
        await waitFor(() => all('[role="alert"]').length > 0, '새로고침 실패 알림', 90_000, 500)
        out.after = readDashboard()
        out.alert = texts('[role="alert"]')
        out.autoCalls = dashCalls.slice(before)
      }
    }
    out.wide = document.documentElement.scrollWidth - innerWidth
  } catch (error) {
    out.error = String(error)
    out.body = text(document.querySelector('main') ?? document.body)
  }
  out.missed = missed
  document.body.setAttribute('data-out', JSON.stringify(out))
}

void run()
