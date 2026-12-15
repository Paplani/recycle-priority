// 재점검 고침 화면 묶음 D2의 화면 시험용 화면(tests/recheckD2.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다).
// 주소의 # 뒤 글자(#<할 일>)로 화면을 고른다. 실제 화면 틀(src/auth/Layout.tsx)과 실제 화면, styles.css를 넣는다.
//   Q-230: “대시보드 / 기간 비교” 탭 바탕색(계산된 스타일)
//   재D1-1: 로그인한 뒤 없는 주소의 흰 패널과 제목 아래 여백(getBoundingClientRect). 내 정보·회원 관리와 견준다.
//   재D1-6: 쪽 정보(“1 / 6쪽 · 전체 120줄”)의 테두리·바탕·그림자·둥근 모서리(계산된 스타일)
//   재D1-7: 권한·메뉴 관리의 권한 탭·메뉴 탭에서 표 아래끝과 “저장·되돌리기” 줄 위끝 사이(getBoundingClientRect)
// 서버는 부르지 않는다: 흉내 fetch가 답한다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { MembersPage } from '../../src/pages/admin/MembersPage.tsx'
import { PermissionsPage } from '../../src/pages/admin/PermissionsPage.tsx'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { ComparePage } from '../../src/pages/ComparePage.tsx'
import { DashboardPage } from '../../src/pages/DashboardPage.tsx'
import { MePage } from '../../src/pages/MePage.tsx'
import { NotFoundPage } from '../../src/pages/NotFoundPage.tsx'
import { RequestsPage } from '../../src/pages/RequestsPage.tsx'
import '../../src/styles.css'
import { FEW_PERIODS, NO_HISTORY } from './prevDay.ts'
import { waitFor } from './waitFor.ts'

const P = '2026-11-30 00:00:00'
const E = '2026-11-30 12:00:00'
const P0 = '2026-11-29 00:00:00'
const U = '2026-12-01 09:00:00'
const period = { start: P, end: E }
const q = encodeURIComponent(P)
const mode = location.hash.slice(1)

/** [주소, 다 그려졌는지, 누구로] */
const SCREENS: Record<string, [string, string, 'user' | 'admin']> = {
  dash: [`/dashboard?period=${q}`, '.tabs-seg a', 'user'],
  compare: [`/compare?period=${q}&compare=${encodeURIComponent(P0)}`, '.tabs-seg a', 'user'],
  list: [`/bins?period=${q}`, '.pager > span', 'user'],
  requests: ['/requests', '.pager > span', 'user'],
  notFound: ['/nowhere', 'main h1', 'user'],
  me: ['/me', 'main a[href="/me/password"]', 'user'],
  members: ['/admin/members', 'tbody tr td a', 'admin'],
  permissions: ['/admin/permissions', '.grid input[type="checkbox"]', 'admin'],
  menus: ['/admin/permissions?tab=menus', '.menu-grid .name-input', 'admin'],
}
const [start, ready, who] = SCREENS[mode] ?? SCREENS.list!

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
const ALL = ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS', 'DELETE']
const ME = {
  user: {
    user: { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
    menus: [
      { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
      { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
      { code: 'INSPECTIONS', name: '내 점검 요청', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE'] },
      { code: 'PRESETS', name: '조회 조건 저장', path: null, area: 'USER', in_nav: false, actions: ['READ', 'CREATE', 'DELETE'] },
      { code: 'CHATBOT', name: '챗봇', path: '/chatbot', area: 'USER', in_nav: false, actions: ['READ'] },
    ],
    first_path: '/dashboard',
  },
  admin: {
    user: { id: 1, login_id: 'test_super', display_name: '시험 최고관리자', role: 'SUPER' },
    menus: [
      { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ALL },
      { code: 'PERMISSIONS', name: '권한·메뉴 관리', path: '/admin/permissions', area: 'ADMIN', in_nav: true, actions: ALL },
    ],
    first_path: '/admin/members',
  },
}
queryClient.setQueryData(['me'], ME[who])
queryClient.setQueryData(['chatbot', 'questions'], [{ id: 'MEANING_OVER', kind: 'MEANING', text: '초과는 무슨 뜻인가요?' }])
queryClient.setQueryDefaults(['chatbot', 'questions'], { staleTime: Infinity })
queryClient.setQueryDefaults(['me'], { staleTime: Infinity })

const STATES = ['OVER', 'NORMAL', 'UNKNOWN'] as const
function row(rank: number) {
  const state = STATES[rank % 3]!
  return {
    rank,
    bin_id: `B00${rank}`,
    bin_name: `시험 수거함 ${rank}`,
    zone_id: 'PZ005',
    zone_name: '운정1동 행정복지센터',
    bin_type: rank % 2 ? '종이팩' : '투명페트병',
    fill_pct: state === 'UNKNOWN' ? null : '91.11',
    threshold_pct: '80.00',
    over_by: state === 'OVER' ? '11.11' : null,
    measured_at: state === 'UNKNOWN' ? null : '2026-11-30 11:00:00',
    days_ago: state === 'UNKNOWN' ? null : 0,
    last_collected_at: '2026-11-28 10:00:00',
    state,
    queued: false,
  }
}
const ROWS = [1, 2, 3, 4].map(row)
const POINTS = Array.from({ length: 12 }, (_, hour) => ({
  hour_start: `2026-11-30 ${String(hour).padStart(2, '0')}:00:00`,
  measurement_count: 4,
  over_count: hour % 3 === 0 ? 2 : 0,
  avg_fill_pct: String(40 + hour * 4) + '.00',
}))
const ZONES = [
  { zone_id: 'PZ005', zone_name: '운정1동 행정복지센터', over_count: 12, measurement_count: 40, over_rate: '30.00', repeat: FEW_PERIODS },
  { zone_id: 'PZ006', zone_name: '운정2동', over_count: 4, measurement_count: 40, over_rate: '10.00', repeat: FEW_PERIODS },
]
const SNAPSHOT = { period, state: 'OVER', measured_at: '2026-11-30 11:00:00', fill_pct: '90.00', threshold_pct: '80.00' }
const INSPECTION = {
  id: 7,
  bin_id: 'B001',
  bin_name: '시험 수거함 1',
  zone_id: 'PZ005',
  zone_name: '운정1동 행정복지센터',
  period_start: P,
  reason: '넘쳐 보임',
  status: 'RECEIVED',
  result: null,
  handle_reason: null,
  created_at: '2026-12-01 10:00:00',
  handled_at: null,
  version: 1,
  requested: SNAPSHOT,
  handler: null,
}
const MEMBER = {
  id: 5,
  login_id: 'user5',
  display_name: '홍길동',
  email: 'user5@example.com',
  phone: '010-0000-0000',
  role: 'GENERAL',
  status: 'ACTIVE',
  join_route: 'ADMIN',
  created_at: U,
  updated_at: U,
  deleted_at: null,
  can_update: true,
  can_change_status: true,
  can_change_role: true,
}
// 메뉴 탭은 실제 메뉴처럼 11줄(지적 캡처의 “11번째 줄과 저장 단추”)
const MENUS = Array.from({ length: 11 }, (_, index) => ({
  code: `MENU${index + 1}`,
  name: `메뉴 ${index + 1}`,
  path: `/menu${index + 1}`,
  area: index < 5 ? 'USER' : 'ADMIN',
  sort_order: index + 1,
  is_active: true,
  is_fixed: index === 10,
  in_nav: true,
}))
const PERMISSION_TABLE = {
  roles: ['SUPER', 'MIDDLE', 'GENERAL', 'USER'],
  actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS'],
  menus: [
    { code: 'MEMBERS', name: '회원 관리' },
    { code: 'QUEUE', name: '수거 작업 대기 목록' },
  ],
  cells: ['MIDDLE', 'GENERAL'].flatMap((role) =>
    ['MEMBERS', 'QUEUE'].flatMap((menu) =>
      ['ACCESS', 'READ', 'CREATE', 'UPDATE'].map((action, at) => ({ role, menu, action, granted: at % 2 === 0, can_change: true })),
    ),
  ),
}
// 쪽 정보가 “1 / 6쪽 · 전체 120줄”이 되게 전체 120줄, 한 쪽 20줄
const list = <T,>(items: T[], extra: object = {}) => ({ items, total: 120, page: 1, size: 20, ...extra })

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(status: number, body: unknown) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}
const ok = { result_state: 'OK', period, uploaded_at: U }
const missed: string[] = []
window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  const path = url.pathname
  if (path === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  if (path === '/api/auth/me') return reply(200, ME[who])
  if (method === 'GET') {
    if (path === '/api/periods') return reply(200, [{ ...period, uploaded_at: U }, { start: P0, end: '2026-11-29 12:00:00', uploaded_at: U }])
    if (path === '/api/zones') return reply(200, { ...ok, zones: ZONES.map(({ zone_id, zone_name }) => ({ zone_id, zone_name })) })
    if (path === '/api/presets') return reply(200, [])
    if (path === '/api/dashboard') {
      return reply(200, {
        ...ok,
        kpi: { over_bins: 2, over_count: 16 },
        measurement_count: 80,
        over_rate: '20.00',
        ...NO_HISTORY,
        states: { over: 2, normal: 1, unknown: 1, total: 4 },
        zones: ZONES,
        recommended: ROWS.slice(0, 2),
        bins: ROWS.map(({ bin_id, bin_name }) => ({ bin_id, bin_name })),
        default_bin_id: 'B001',
      })
    }
    if (path === '/api/dashboard/trend') return reply(200, { ...ok, bin: { bin_id: 'B001', bin_name: '시험 수거함 1' }, threshold_pct: '80.00', points: POINTS })
    if (path === '/api/dashboard/compare') {
      const side = (start: string, end: string) => ({ period: { start, end }, uploaded_at: U, has_data: true, over_count: 10, measurement_count: 40, over_rate: '25.00' })
      return reply(200, { ...ok, zone: null, base: side(P, E), compare: side(P0, '2026-11-29 12:00:00'), diff: { over_count: 0 } })
    }
    if (path === '/api/bins') return reply(200, { ...ok, ...list(ROWS) })
    if (path === '/api/inspections') return reply(200, list([INSPECTION]))
    if (path === '/api/me') return reply(200, { login_id: 'test_user', display_name: '시험 사용자', email: 'u@example.com', phone: null, role: 'USER', status: 'ACTIVE', join_route: 'SIGNUP', created_at: U })
    if (path === '/api/admin/members') return reply(200, list([MEMBER]))
    if (path === '/api/admin/permissions') return reply(200, PERMISSION_TABLE)
    if (path === '/api/admin/menus') return reply(200, MENUS)
  }
  missed.push(`${method} ${path}`)
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const user = (path: string, menu: string, element: React.ReactNode) => ({ path, element, handle: { menu } as RouteHandle })
const adminRoute = (path: string, menu: string, element: React.ReactNode) => ({ path: `/admin${path}`, element, handle: { menu, area: 'ADMIN' } as RouteHandle })
const router = createMemoryRouter(
  [
    {
      element: <Outlet />,
      children: [
        {
          element: <Layout />,
          children: [
            user('/dashboard', 'DASHBOARD', <DashboardPage />),
            user('/compare', 'DASHBOARD', <ComparePage />),
            user('/bins', 'BINS', <BinsPage />),
            user('/requests', 'INSPECTIONS', <RequestsPage />),
            { path: '/me', element: <MePage /> },
            adminRoute('/members', 'MEMBERS', <MembersPage />),
            adminRoute('/permissions', 'PERMISSIONS', <PermissionsPage />),
          ],
        },
        { path: '*', element: <NotFoundPage /> },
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
const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const round = (value: number) => Math.round(value * 100) / 100

/** 알약인지 볼 모양: 바탕색, 테두리 두께, 둥근 모서리, 그림자 */
function look(element: Element) {
  const style = getComputedStyle(element)
  return {
    background: style.backgroundColor,
    border: style.borderTopWidth,
    radius: style.borderTopLeftRadius,
    shadow: style.boxShadow,
    text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
  }
}

/** 제목(main h1) 아래끝에서 그 아래 첫 보이는 것 위끝까지, 그리고 그 아래 것이 흰 패널(.card)인지 */
function underTitle() {
  const title = $('main h1')!
  const top = title.closest('.page-top') ?? title
  let next = top.nextElementSibling
  while (next && next.getBoundingClientRect().height === 0) next = next.nextElementSibling
  if (!next) return { gap: null, panel: null, button: null }
  const panel = next.classList.contains('card') || next.classList.contains('table-wrap') ? next : null
  const button = $('main a.btn[href="/"]')
  return {
    gap: round(next.getBoundingClientRect().top - title.getBoundingClientRect().bottom),
    next: next.className,
    panel: panel ? { background: getComputedStyle(panel).backgroundColor, radius: getComputedStyle(panel).borderTopLeftRadius, holdsButton: !!button && panel.contains(button) } : null,
  }
}

/** 권한·메뉴 관리: 그 탭의 표 아래끝에서 “저장·되돌리기” 줄 위끝까지 */
function tableToButtons() {
  const card = $('main .table-wrap')!.closest('.card')!
  const wrap = card.querySelector('.table-wrap')!
  const buttons = card.querySelector('.buttons')!
  return round(buttons.getBoundingClientRect().top - wrap.getBoundingClientRect().bottom)
}

async function run() {
  const out: Record<string, unknown> = { mode, width: innerWidth }
  try {
    await waitFor(() => !!$(ready), `${mode}: ${ready}이 보이지 않음`)
    await sleep(300)
    if (mode === 'dash' || mode === 'compare') {
      out.tabs = look($('.tabs-seg')!)
      // 탭 안의 지금 탭·다른 탭은 그대로인지
      out.tabLinks = [...document.querySelectorAll('.tabs-seg a')].map(look)
    }
    if (mode === 'list' || mode === 'requests') {
      out.pagerInfo = look($('.pager > span')!)
      out.pagerLinks = [...document.querySelectorAll('.pager a')].map(look)
    }
    if (mode === 'notFound' || mode === 'me' || mode === 'members') out.under = underTitle()
    if (mode === 'notFound') out.title = $('main h1')!.textContent
    if (mode === 'permissions' || mode === 'menus') out.gap = tableToButtons()
  } catch (error) {
    out.error = String(error)
  }
  out.missed = missed
  document.body.setAttribute('data-out', JSON.stringify(out))
}

void run()
