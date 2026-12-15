// 재점검 고침 화면 묶음 D1의 화면 시험용 화면(tests/recheckD1.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다).
// 주소의 # 뒤 글자(#<할 일>)로 화면을 고른다. 실제 화면 틀(src/auth/Layout.tsx, GuestLayout)과 실제 화면, styles.css를 넣는다.
//   Q-231(재D1-5): 휴대폰 너비(390px)에서 누르는 곳은 모두 44px 이상. 화면에 보이는 단추·링크·입력·고르기·체크 칸(펼치기 포함)을 모두 모아
//   getBoundingClientRect로 너비·높이를 잰다. 체크 칸·라디오는 감싼 label이 누르는 곳이다. 숨긴 파일 칸은 그 label(파일 고르기 단추)을 잰다.
//   차트 점은 링크(a.chart-link)의 크기와 보이는 점(.dot)의 크기를 따로 적는다(보이는 점은 그대로, 누르는 자리만 넓힘).
//   넓은 화면(1280px)은 같은 요소의 크기를 적어 좁은 화면 규칙이 넘어오지 않았는지 본다.
// 서버는 부르지 않는다: 흉내 fetch가 답한다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { GuestLayout } from '../../src/auth/GuestLayout.tsx'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { InspectionDetailPage } from '../../src/pages/admin/InspectionDetailPage.tsx'
import { InspectionsPage } from '../../src/pages/admin/InspectionsPage.tsx'
import { MemberDetailPage } from '../../src/pages/admin/MemberDetailPage.tsx'
import { MemberNewPage } from '../../src/pages/admin/MemberNewPage.tsx'
import { MembersPage } from '../../src/pages/admin/MembersPage.tsx'
import { PermissionsPage } from '../../src/pages/admin/PermissionsPage.tsx'
import { QueuePage } from '../../src/pages/admin/QueuePage.tsx'
import { RawPage } from '../../src/pages/admin/RawPage.tsx'
import { ResultsPage } from '../../src/pages/admin/ResultsPage.tsx'
import { BinDetailPage } from '../../src/pages/BinDetailPage.tsx'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { ComparePage } from '../../src/pages/ComparePage.tsx'
import { DashboardPage } from '../../src/pages/DashboardPage.tsx'
import { LoginPage } from '../../src/pages/LoginPage.tsx'
import { MePage } from '../../src/pages/MePage.tsx'
import { MePasswordPage } from '../../src/pages/MePasswordPage.tsx'
import { NotFoundPage } from '../../src/pages/NotFoundPage.tsx'
import { RequestsPage } from '../../src/pages/RequestsPage.tsx'
import { SignupPage } from '../../src/pages/SignupPage.tsx'
import { ZoneDetailPage } from '../../src/pages/ZoneDetailPage.tsx'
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
const SCREENS: Record<string, [string, string, 'user' | 'admin' | 'guest']> = {
  dash: [`/dashboard?period=${q}`, 'a.chart-link', 'user'],
  compare: [`/compare?period=${q}&compare=${encodeURIComponent(P0)}`, '.page-top', 'user'],
  list: [`/bins?period=${q}`, 'tbody tr td a', 'user'],
  bin: [`/bins/B001?period=${q}`, 'textarea[name="reason"]', 'user'],
  zone: [`/zones/PZ005?period=${q}`, 'tbody tr td a', 'user'],
  requests: ['/requests', 'tbody tr', 'user'],
  me: ['/me', 'main a[href="/me/password"]', 'user'],
  meEdit: ['/me', 'main a[href="/me/password"]', 'user'],
  mePassword: ['/me/password', 'form input', 'user'],
  chat: [`/bins?period=${q}`, 'tbody tr td a', 'user'],
  menu: [`/bins?period=${q}`, 'tbody tr td a', 'user'],
  login: ['/login', 'form input', 'guest'],
  signup: ['/signup', 'form input', 'guest'],
  notFound: ['/nowhere', 'h1', 'user'],
  members: ['/admin/members', 'tbody tr td a', 'admin'],
  memberNew: ['/admin/members/new', 'form input', 'admin'],
  member: ['/admin/members/5', 'dl.facts dd', 'admin'],
  permissions: ['/admin/permissions', '.grid input[type="checkbox"]', 'admin'],
  menus: ['/admin/permissions?tab=menus', '.menu-grid .name-input', 'admin'],
  delegations: ['/admin/permissions?tab=delegations', 'form select', 'admin'],
  logs: ['/admin/permissions?tab=logs', 'tbody tr', 'admin'],
  results: ['/admin/results', 'main .btn', 'admin'],
  raw: ['/admin/raw', 'tbody tr', 'admin'],
  inspections: ['/admin/inspections', 'tbody tr td a', 'admin'],
  inspection: ['/admin/inspections/7', 'input[type="radio"]', 'admin'],
  queue: ['/admin/queue', 'tbody tr', 'admin'],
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
      { code: 'RESULTS', name: '전처리 결과 관리', path: '/admin/results', area: 'ADMIN', in_nav: true, actions: ALL },
      { code: 'RAW', name: '원본 데이터 관리', path: '/admin/raw', area: 'ADMIN', in_nav: true, actions: ALL },
      { code: 'ACTIONS', name: '조치 요청 처리', path: '/admin/inspections', area: 'ADMIN', in_nav: true, actions: ALL },
      { code: 'QUEUE', name: '수거 작업 대기 목록', path: '/admin/queue', area: 'ADMIN', in_nav: true, actions: ALL },
    ],
    first_path: '/admin/members',
  },
}
if (who !== 'guest') queryClient.setQueryData(['me'], ME[who])
queryClient.setQueryData(['chatbot', 'questions'], [
  { id: 'MEANING_OVER', kind: 'MEANING', text: '초과는 무슨 뜻인가요?' },
  { id: 'FILTER_PERIOD', kind: 'FILTER', text: '기간은 어떻게 고르나요?' },
  { id: 'NUMBER_OVER_RATE', kind: 'NUMBER', text: '초과 비율은 몇 %인가요?' },
])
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
// 12시간 차트(점 12개, 보이는 점 사이가 좁음)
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
const person = (id: number, name: string) => ({ id, login_id: `user${id}`, display_name: name })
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
  requester: person(2, '시험 사용자'),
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
const MENUS = [
  { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', sort_order: 1, is_active: true, is_fixed: false, in_nav: true },
  { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', sort_order: 2, is_active: true, is_fixed: false, in_nav: true },
  { code: 'PERMISSIONS', name: '권한·메뉴 관리', path: '/admin/permissions', area: 'ADMIN', sort_order: 3, is_active: true, is_fixed: true, in_nav: true },
]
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
const DELEGATION = {
  id: 3,
  grantee_id: 4,
  grantee_login_id: 'mid4',
  grantee_name: '중간 관리자',
  grantee_role: 'MIDDLE',
  target_role: 'GENERAL',
  menu: 'MEMBERS',
  menu_name: '회원 관리',
  action: 'READ',
  is_active: true,
  granted_by_id: 1,
  granted_by_login_id: 'test_super',
  created_at: U,
  revoked_by_login_id: null,
  revoked_at: null,
  can_revoke: true,
}
const LOG = {
  id: 1,
  kind: 'PERMISSION',
  target_role: 'MIDDLE',
  target_user_id: null,
  target_login_id: null,
  menu: 'MEMBERS',
  menu_name: '회원 관리',
  action: 'READ',
  change_type: 'GRANT',
  before_value: null,
  after_value: null,
  actor_id: 1,
  actor_login_id: 'test_super',
  created_at: U,
}
const QUEUE_ITEM = {
  id: 9,
  bin_id: 'B001',
  bin_name: '시험 수거함 1',
  zone_id: 'PZ005',
  zone_name: '운정1동 행정복지센터',
  period_start: P,
  assignee: '김수거',
  due_date: '2026-12-02 00:00:00',
  status: 'WAITING',
  overdue: false,
  created_at: U,
  created_by: person(1, '시험 최고관리자'),
}
const list = <T,>(items: T[], extra: object = {}) => ({ items, total: items.length, page: 1, size: 20, ...extra })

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
  if (path === '/api/auth/me') {
    if (who === 'guest') return reply(401, { code: 'LOGIN_REQUIRED', message: '로그인이 필요합니다' })
    return reply(200, ME[who])
  }
  if (method === 'GET') {
    if (path === '/api/periods') return reply(200, [{ ...period, uploaded_at: U }, { start: P0, end: '2026-11-29 12:00:00', uploaded_at: U }])
    if (path === '/api/zones') return reply(200, { ...ok, zones: ZONES.map(({ zone_id, zone_name }) => ({ zone_id, zone_name })) })
    if (path === '/api/presets') return reply(200, [{ id: 1, name: '조건 1', q: null, zone_id: null, bin_type: null, state: null, sort: null, order: null, created_at: U }])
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
    if (path === '/api/bins/B001') return reply(200, { ...ok, ...ROWS[0], points: POINTS, is_latest_period: true, my_request: null })
    if (path === '/api/zones/PZ005') return reply(200, { ...ok, zone_id: 'PZ005', zone_name: '운정1동 행정복지센터', over_count: 12, measurement_count: 40, over_rate: '30.00', repeat: FEW_PERIODS, bins: ROWS })
    if (path === '/api/inspections') return reply(200, list([{ ...INSPECTION, requester: undefined }]))
    if (path === '/api/me') return reply(200, { login_id: 'test_user', display_name: '시험 사용자', email: 'u@example.com', phone: null, role: 'USER', status: 'ACTIVE', join_route: 'SIGNUP', created_at: U })
    if (path === '/api/admin/members') return reply(200, list([MEMBER]))
    if (path === '/api/admin/members/5') return reply(200, MEMBER)
    if (path === '/api/admin/members/5/logs') return reply(200, list([]))
    if (path === '/api/admin/permissions') return reply(200, PERMISSION_TABLE)
    if (path === '/api/admin/menus') return reply(200, MENUS)
    if (path === '/api/admin/delegations') return reply(200, list([DELEGATION], { candidates: [{ id: 4, login_id: 'mid4', display_name: '중간 관리자', role: 'MIDDLE' }] }))
    if (path === '/api/admin/permission-logs') return reply(200, list([LOG]))
    if (path === '/api/admin/results/current') {
      return reply(200, { items: [{ period, applied_at: U, latest: { original_name: 'bin_latest.csv', uploaded_at: U }, hourly: { original_name: 'bin_hourly.csv', uploaded_at: U } }] })
    }
    if (path.startsWith('/api/admin/raw/')) {
      return reply(200, list([{ bin_id: 'B001', bin_name: '시험 수거함 1', zone_id: 'PZ005', zone_name: '운정1동', bin_type: '종이팩', threshold_pct: '80.00', measurement_id: 1, measured_at: U, fill_pct: '50.00' }]))
    }
    if (path === '/api/admin/inspections') return reply(200, list([INSPECTION]))
    // 검토 중인 요청: 완료·보류 고르기(라디오)가 보인다
    if (path === '/api/admin/inspections/7') return reply(200, { ...INSPECTION, status: 'REVIEWING', current: SNAPSHOT, logs: [] })
    if (path === '/api/admin/results/bundles/7') return reply(200, { id: 7, status: 'WAITING', period: null, files: [], missing_kinds: ['bin_latest', 'bin_hourly'] })
    if (path === '/api/admin/queue') return reply(200, list([QUEUE_ITEM]))
    // 메뉴 줄의 할 일 수(설계 5.2절). 0이면 괄호가 없어 메뉴 글자는 그대로다.
    if (path === '/api/admin/inspections/count') return reply(200, { received: 0 })
    if (path === '/api/admin/queue/count') return reply(200, { overdue: 0 })
  }
  if (method === 'POST' && path === '/api/admin/results/bundles') return reply(201, { id: 7, status: 'WAITING' })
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
          element: <GuestLayout />,
          children: [
            { path: '/login', element: <LoginPage /> },
            { path: '/signup', element: <SignupPage /> },
          ],
        },
        {
          element: <Layout />,
          children: [
            user('/dashboard', 'DASHBOARD', <DashboardPage />),
            user('/compare', 'DASHBOARD', <ComparePage />),
            user('/bins', 'BINS', <BinsPage />),
            user('/bins/:id', 'BINS', <BinDetailPage />),
            user('/zones/:id', 'BINS', <ZoneDetailPage />),
            user('/requests', 'INSPECTIONS', <RequestsPage />),
            { path: '/me', element: <MePage /> },
            { path: '/me/password', element: <MePasswordPage /> },
            adminRoute('/members', 'MEMBERS', <MembersPage />),
            adminRoute('/members/new', 'MEMBERS', <MemberNewPage />),
            adminRoute('/members/:id', 'MEMBERS', <MemberDetailPage />),
            adminRoute('/permissions', 'PERMISSIONS', <PermissionsPage />),
            adminRoute('/results', 'RESULTS', <ResultsPage />),
            adminRoute('/raw', 'RAW', <RawPage />),
            adminRoute('/inspections', 'ACTIONS', <InspectionsPage />),
            adminRoute('/inspections/:id', 'ACTIONS', <InspectionDetailPage />),
            adminRoute('/queue', 'QUEUE', <QueuePage />),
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
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]

/** 누르는 곳으로 보는 요소. 옆으로 미는 표 칸(role=region)은 누르는 곳이 아니라 뺀다. */
const TARGETS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"]'

/** 요소를 누르면 반응하는 상자: 체크 칸·라디오는 감싼 label, 숨긴 칸(1px)은 그 칸의 label */
function touchBox(element: Element): Element {
  if (element instanceof HTMLInputElement) {
    // 숨긴 파일 칸은 파일 고르기 단추(label.file-button)를 누른다. 칸 위의 이름표(label)는 누르는 곳으로 보지 않는다.
    const forId = element.id ? `label[for="${CSS.escape(element.id)}"]` : null
    const label = element.closest('label') ?? (forId ? ($(`${forId}.btn`) ?? $(forId)) : null)
    const tiny = element.getBoundingClientRect().width <= 1
    if (label && (tiny || element.type === 'checkbox' || element.type === 'radio')) return label
  }
  return element
}

function name(element: Element): string {
  const cls = typeof element.className === 'string' ? element.className : (element.getAttribute('class') ?? '')
  const text = (element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24)
  const type = element.getAttribute('type')
  return `${element.tagName.toLowerCase()}${type ? `[${type}]` : ''}${cls ? '.' + cls.trim().split(/\s+/).join('.') : ''} "${text}"`
}

/** 보이는 누르는 곳의 크기. 같은 상자는 한 번만 적는다. */
function measure(root: ParentNode = document) {
  const seen = new Set<Element>()
  const items: { what: string; width: number; height: number }[] = []
  for (const element of $$(TARGETS, root)) {
    if (element.closest('[hidden], [aria-hidden="true"]')) continue
    const box = touchBox(element)
    if (seen.has(box)) continue
    seen.add(box)
    if (!(box as HTMLElement).checkVisibility?.({ visibilityProperty: true } as CheckVisibilityOptions)) continue
    const r = box.getBoundingClientRect()
    if (r.width === 0 && r.height === 0) continue
    items.push({ what: name(box === element ? element : box) + (box === element ? '' : ` ← ${name(element)}`), width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 })
  }
  return items
}

/** 차트 점: 누르는 자리(a.chart-link)와 보이는 점(.dot) */
function dots() {
  return $$('a.chart-link').filter((link) => link.querySelector('.dot')).map((link) => {
    const r = link.getBoundingClientRect()
    const dot = link.querySelector('.dot')!.getBoundingClientRect()
    const touch = link.querySelector('.hit-touch')
    return {
      width: Math.round(r.width),
      height: Math.round(r.height),
      dot: { width: Math.round(dot.width), height: Math.round(dot.height) },
      // 넓은 누르는 자리가 그려지는지(600px 이하만)
      touch: touch !== null && getComputedStyle(touch).display !== 'none',
    }
  })
}

async function run() {
  const out: Record<string, unknown> = { mode, width: innerWidth }
  try {
    await waitFor(() => !!$(ready), `${mode}: ${ready}이 보이지 않음`)
    await sleep(300)
    if (mode === 'chat') {
      $<HTMLButtonElement>('.chatbot-open')!.click()
      await waitFor(() => !!$('.chatbot-window .faq-toggle'), '챗봇 창이 열리지 않음')
      $<HTMLButtonElement>('.faq-toggle')!.click()
      await waitFor(() => $$('.chatbot-questions button').length === 3, '질문이 보이지 않음')
      await sleep(200)
      // 창이 열린 동안은 창 안만 누를 수 있다
      out.items = measure($('.chatbot-window')!)
    } else if (mode === 'meEdit') {
      $$<HTMLButtonElement>('main .btn').find((button) => button.textContent?.includes('고치기'))!.click()
      await waitFor(() => !!$('main form input'), '내 정보 고치기 칸이 보이지 않음')
      await sleep(200)
      out.items = measure()
    } else if (mode === 'menu') {
      $<HTMLButtonElement>('.menu-toggle')!.click()
      await waitFor(() => !!$('.topbar.menu-open'), '메뉴가 열리지 않음')
      await sleep(200)
      out.items = measure()
    } else {
      out.items = measure()
    }
    if (mode === 'dash') out.dots = dots()
    if (mode === 'permissions') {
      // 권한 표: 보이는 체크 칸 크기와 줄 높이
      const box = $('.grid input[type="checkbox"]')!.getBoundingClientRect()
      out.checks = {
        input: { width: Math.round(box.width), height: Math.round(box.height) },
        rows: [...new Set($$('.grid tbody tr').map((tr) => Math.round(tr.getBoundingClientRect().height * 100) / 100))],
      }
    }
    // 넓은 화면과 견줄 요소: 입력 칸, 고르기, 차트의 누르는 원
    const field = $('.field input:not([type="checkbox"]):not([type="radio"])') ?? $('.field select')
    out.field = field ? Math.round(field.getBoundingClientRect().height * 100) / 100 : null
  } catch (error) {
    out.error = String(error)
  }
  out.missed = missed
  document.body.setAttribute('data-out', JSON.stringify(out))
}

void run()
