// 디자인점검·오류점검 고침의 화면 시험용 화면(tests/designFix.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다).
// 주소의 # 뒤 글자(#<할 일> 또는 #<할 일>:shot)로 할 일을 고른다. 실제 화면 틀(src/auth/Layout.tsx: 위쪽 띠·본문·챗봇),
// 실제 화면(목록, 수거함 상세, 내 점검 요청, 회원 상세, 조치 요청 상세, 메뉴 관리)과 styles.css를 넣는다.
//   list:        목록 표. 챗봇 단추와 겹치지 않음(D-1), 같은 열 시각의 꺾임(D-2), “순서” 칸 너비(D-3), 숫자 열 오른쪽 맞춤(D-12).
//   listZonesFail: 구역 목록을 받지 못하면 구역 칸이 꺼짐(오류점검 R-6).
//   chat:        챗봇 창에서 “자주 묻는 질문”을 편 뒤 질문 목록·인사말이 보이는 정도(D-8).
//   bin:         수거함 상세 이름표–값(D-10), 상태 알약(D-10), 사유 501자의 글자 수 경고색(D-14), 390의 누르는 곳(D-6).
//   member:      회원 상세 이름표–값(D-10), 계정 끄기 확인창의 단추 모양(D-4)과 390의 단추 높이(D-6).
//   inspection:  조치 요청 상세 이름표–값(D-10).
//   member404 / inspection404: 없는 id 주소로 열면 목록으로 옮기고 알림(오류점검 R-4).
//   menus:       메뉴 관리 탭의 이름 칸 너비(D-7).
//   requests:    내 점검 요청 조건 줄의 “조회” 자리(D-9).
//   menu:        목록 화면 맨 위에서 ☰를 연 상태(D-15 캡처용. 잰 값은 tests/userQaF.test.ts가 봄).
// :shot을 붙이면 재지 않고 그 상태에서 멈춘다(캡처용, tools/capture-design-fix.mjs).
// 서버는 부르지 않는다: 흉내 fetch가 답한다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { InspectionDetailPage } from '../../src/pages/admin/InspectionDetailPage.tsx'
import { InspectionsPage } from '../../src/pages/admin/InspectionsPage.tsx'
import { MemberDetailPage } from '../../src/pages/admin/MemberDetailPage.tsx'
import { MembersPage } from '../../src/pages/admin/MembersPage.tsx'
import { PermissionsPage } from '../../src/pages/admin/PermissionsPage.tsx'
import { BinDetailPage } from '../../src/pages/BinDetailPage.tsx'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { RequestsPage } from '../../src/pages/RequestsPage.tsx'
import '../../src/styles.css'
import { waitFor } from './waitFor.ts'

const P = '2026-11-30 00:00:00'
const E = '2026-12-01 00:00:00'
const U = '2026-12-01 09:00:00'
const period = { start: P, end: E }
const [mode, shot] = location.hash.slice(1).split(':')
const ADMIN_MODES = ['member', 'inspection', 'member404', 'inspection404', 'menus']
const admin = ADMIN_MODES.includes(mode!)

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
queryClient.setQueryData(
  ['me'],
  admin
    ? {
        user: { id: 1, login_id: 'test_super', display_name: '시험 최고관리자', role: 'SUPER' },
        menus: [
          { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
          { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'STATUS'] },
          { code: 'PERMISSIONS', name: '권한 설정', path: '/admin/permissions', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'UPDATE'] },
          { code: 'ACTIONS', name: '조치 요청 처리', path: '/admin/inspections', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'UPDATE'] },
        ],
        first_path: '/admin/members',
      }
    : {
        user: { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
        menus: [
          { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
          { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
          { code: 'INSPECTIONS', name: '내 점검 요청', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE'] },
          { code: 'CHATBOT', name: '챗봇', path: '/chatbot', area: 'USER', in_nav: false, actions: ['READ'] },
        ],
        first_path: '/dashboard',
      },
)
queryClient.setQueryData(['dashboard', 'periods'], [{ ...period, uploaded_at: U }])
const keep: unknown[][] = [['me'], ['dashboard', 'periods'], ['chatbot', 'questions']]
if (mode !== 'listZonesFail') {
  queryClient.setQueryData(['dashboard', 'zones', P], {
    result_state: 'OK',
    period,
    uploaded_at: U,
    zones: [{ zone_id: 'PZ005', zone_name: '운정1동 행정복지센터' }],
  })
  keep.push(['dashboard', 'zones', P])
}
// 운영 질문 11개(뜻 5·필터 3·숫자 3, chatbotWindowPage.tsx와 같음)
queryClient.setQueryData(['chatbot', 'questions'], [
  { id: 'MEANING_OVER', kind: 'MEANING', text: '초과는 무슨 뜻인가요?' },
  { id: 'MEANING_OVER_COUNT', kind: 'MEANING', text: '초과 건수는 무슨 뜻인가요?' },
  { id: 'MEANING_OVER_RATE', kind: 'MEANING', text: '초과 비율은 무슨 뜻인가요?' },
  { id: 'MEANING_OVER_BINS', kind: 'MEANING', text: '현재 초과 수거함은 무슨 뜻인가요?' },
  { id: 'MEANING_UNKNOWN', kind: 'MEANING', text: '미확인은 무슨 뜻인가요?' },
  { id: 'FILTER_PERIOD', kind: 'FILTER', text: '기간은 어떻게 고르나요?' },
  { id: 'FILTER_CONDITIONS', kind: 'FILTER', text: '구역·유형·상태로 어떻게 거르나요?' },
  { id: 'FILTER_COMPARE', kind: 'FILTER', text: '두 기간은 어떻게 비교하나요?' },
  { id: 'NUMBER_OVER_BINS', kind: 'NUMBER', text: '현재 초과 수거함은 몇 개인가요?' },
  { id: 'NUMBER_OVER_COUNT', kind: 'NUMBER', text: '초과 건수는 몇 건인가요?' },
  { id: 'NUMBER_OVER_RATE', kind: 'NUMBER', text: '초과 비율은 몇 %인가요?' },
])
for (const key of keep) queryClient.setQueryDefaults(key, { staleTime: Infinity })

const STATES = ['OVER', 'NORMAL', 'UNKNOWN'] as const
/** 시각은 줄마다 다른 숫자(1과 0·8은 폭이 다른 글꼴이 많다)로 둔다(D-2). */
function row(rank: number) {
  const state = STATES[rank % 3]!
  return {
    rank,
    bin_id: `B00${rank}`,
    bin_name: `시험 수거함 ${rank}`,
    zone_id: 'PZ005',
    zone_name: '운정1동 행정복지센터',
    bin_type: rank % 2 ? '종이팩' : '투명페트병',
    fill_pct: state === 'UNKNOWN' ? null : rank % 2 ? '91.11' : '48.08',
    threshold_pct: '80.00',
    over_by: state === 'OVER' ? '11.11' : null,
    measured_at: state === 'UNKNOWN' ? null : `2026-11-${rank % 2 ? '11' : '28'} ${rank % 2 ? '11:11' : '08:08'}:00`,
    days_ago: state === 'UNKNOWN' ? null : 1,
    last_collected_at: `2026-11-${rank % 2 ? '18' : '20'} ${rank % 2 ? '10:11' : '20:08'}:00`,
    state,
    queued: false,
  }
}
const ROWS = [1, 2, 3, 4, 5, 6].map(row)

function person(id: number, name: string) {
  return { id, login_id: `user${id}`, display_name: name }
}
const SNAPSHOT = { period, state: 'OVER', measured_at: '2026-11-30 23:00:00', fill_pct: '90.00', threshold_pct: '80.00' }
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
  { code: 'BINS', name: '수거함 목록과 상세 정보 보기', path: '/bins', area: 'USER', sort_order: 2, is_active: true, is_fixed: false, in_nav: true },
  { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', sort_order: 3, is_active: true, is_fixed: true, in_nav: true },
]
const list = <T,>(items: T[]) => ({ items, total: items.length, page: 1, size: 20 })

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(status: number, body: unknown) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}
/** 받은 GET 주소(물음표 앞)마다 횟수, 답하지 못한 주소 */
const got: Record<string, number> = {}
const missed: string[] = []
window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  const path = url.pathname
  if (path === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  got[`${method} ${path}`] = (got[`${method} ${path}`] ?? 0) + 1
  if (method === 'GET') {
    if (path === '/api/presets') return reply(200, [])
    if (path === '/api/bins') return reply(200, { result_state: 'OK', period, uploaded_at: U, items: ROWS, total: ROWS.length, page: 1, size: 20 })
    if (path === '/api/bins/B001') {
      const points = [0, 6, 12, 18].map((hour) => ({ hour_start: `2026-11-30 ${String(hour).padStart(2, '0')}:00:00`, measurement_count: 4, over_count: 1, avg_fill_pct: '70.00' }))
      return reply(200, { result_state: 'OK', period, uploaded_at: U, ...ROWS[0], points, is_latest_period: true, my_request: null })
    }
    if (path === '/api/inspections') return reply(200, list([{ ...INSPECTION, requester: undefined }]))
    if (path === '/api/admin/members') return reply(200, list([MEMBER]))
    if (path === '/api/admin/members/5') return reply(200, MEMBER)
    if (path === '/api/admin/members/5/logs') return reply(200, list([]))
    // 서버의 없는 회원 id 문구(backend MSG_NOT_FOUND_RELOAD). 화면은 서버 문구를 그대로 보인다(Q-205 R-30).
    if (path === '/api/admin/members/999') return reply(404, { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다. 목록을 다시 불러옵니다' })
    if (path === '/api/admin/inspections') return reply(200, list([INSPECTION]))
    if (path === '/api/admin/inspections/7') return reply(200, { ...INSPECTION, current: SNAPSHOT, logs: [] })
    if (path === '/api/admin/inspections/999') return reply(404, { code: 'NOT_FOUND', message: '조치 요청을 찾을 수 없습니다.' })
    if (path === '/api/admin/menus') return reply(200, MENUS)
  }
  missed.push(`${method} ${path}`)
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const user = (path: string, menu: string, element: React.ReactNode) => ({ path, element, handle: { menu } as RouteHandle })
const adminRoute = (path: string, menu: string, element: React.ReactNode) => ({ path, element, handle: { menu, area: 'ADMIN' } as RouteHandle })
const START: Record<string, string> = {
  list: `/bins?period=${encodeURIComponent(P)}`,
  listZonesFail: `/bins?period=${encodeURIComponent(P)}`,
  chat: `/bins?period=${encodeURIComponent(P)}`,
  bin: `/bins/B001?period=${encodeURIComponent(P)}`,
  requests: '/requests',
  member: '/admin/members/5',
  member404: '/admin/members/999',
  inspection: '/admin/inspections/7',
  inspection404: '/admin/inspections/999',
  menus: '/admin/permissions?tab=menus',
  menu: `/bins?period=${encodeURIComponent(P)}`,
}
const router = createMemoryRouter(
  [
    {
      element: <Outlet />,
      children: [
        {
          element: <Layout />,
          children: [
            user('/bins', 'BINS', <BinsPage />),
            user('/bins/:id', 'BINS', <BinDetailPage />),
            user('/requests', 'INSPECTIONS', <RequestsPage />),
            adminRoute('/admin/members', 'MEMBERS', <MembersPage />),
            adminRoute('/admin/members/:id', 'MEMBERS', <MemberDetailPage />),
            adminRoute('/admin/inspections', 'ACTIONS', <InspectionsPage />),
            adminRoute('/admin/inspections/:id', 'ACTIONS', <InspectionDetailPage />),
            adminRoute('/admin/permissions', 'PERMISSIONS', <PermissionsPage />),
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode!] ?? '/bins'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]
const rect = (element: Element) => {
  const r = element.getBoundingClientRect()
  return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }
}
const css = (element: Element, name: string) => getComputedStyle(element).getPropertyValue(name)
const byText = (selector: string, text: string) => $$(selector).find((element) => element.textContent?.includes(text))

/** 이름표–값 목록(dl.facts)의 값 시작 x와 줄 간격(앞 이름표와의 위 차이) */
function facts(dl: HTMLElement) {
  const dts = $$('dt', dl)
  const dds = $$('dd', dl)
  return {
    labels: dts.map((dt) => dt.textContent),
    ddLeft: [...new Set(dds.map((dd) => rect(dd).left))],
    dtWidth: dts.length ? rect(dts[0]!).width : 0,
    // 줄 간격: 다음 이름표와의 위 차이(소수 둘째 자리). 값이 한 줄인 줄만 따로 표시한다(측정 시각 아래 “n일 전” 등은 두 줄).
    pitch: dts.slice(0, -1).map((dt, index) => {
      const dd = dds[index]!
      const single = dd.getBoundingClientRect().height < parseFloat(css(dd, 'line-height')) * 1.5
      return { label: dt.textContent, pitch: Math.round((dts[index + 1]!.getBoundingClientRect().top - dt.getBoundingClientRect().top) * 100) / 100, single }
    }),
  }
}

/** React가 관리하는 입력 칸에 글을 넣는다. */
function typeInto(element: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

async function runList(out: Record<string, unknown>) {
  await waitFor(() => $$('tbody tr').length === ROWS.length, '목록 표가 보이지 않음')
  await sleep(200)
  const wrap = $('.table-wrap')!
  const table = $('table', wrap)!
  const opener = $('.chatbot-open')
  const rows = $$('tbody tr', table)
  const heads = $$('thead th', table)
  out.table = {
    scrollWidth: wrap.scrollWidth,
    clientWidth: wrap.clientWidth,
    right: rect(wrap).right,
    // 마지막 줄은 아래 선이 없어 1px 낮으므로 뺀다
    rowHeights: [...new Set(rows.slice(0, -1).map((tr) => Math.round(tr.getBoundingClientRect().height * 100) / 100))],
    // 줄마다 칸 내용의 높이(어느 칸이 줄을 높이는지 볼 때)
    cellHeights: rows.map((tr) =>
      $$('td', tr).map((td) => {
        const range = document.createRange()
        range.selectNodeContents(td)
        return Math.round(range.getBoundingClientRect().height * 100) / 100
      }),
    ),
    headTops: [...new Set(heads.map((th) => rect(th).height))],
    markRight: Math.max(...$$('td .mark', table).map((mark) => rect(mark).right)),
  }
  out.opener = opener ? rect(opener) : null
  // 숫자 열(D-12)
  const numericHeads = heads.filter((th) => th.classList.contains('num'))
  out.numeric = {
    heads: numericHeads.map((th) => th.textContent),
    headAlign: [...new Set(numericHeads.map((th) => css(th, 'text-align')))],
    cellAlign: [...new Set($$('td.num', table).map((td) => css(td, 'text-align')))],
    cells: $$('td.num', table).length,
  }
  // 정렬·순서 칸(D-3)
  const fields = $$('.filter-line > .field').map((field) => ({ label: $('label', field)?.textContent ?? '', ...rect(field) }))
  out.fields = fields
}

async function runZonesFail(out: Record<string, unknown>) {
  await waitFor(() => !!$('select[name="zone_id"]'), '구역 칸이 보이지 않음')
  await waitFor(() => !!$<HTMLSelectElement>('select[name="zone_id"]')?.disabled, '구역 칸이 꺼지지 않음', 5_000).catch(() => undefined)
  await sleep(200)
  const select = $<HTMLSelectElement>('select[name="zone_id"]')!
  out.zone = { disabled: select.disabled, options: $$('option', select).map((option) => option.textContent), cursor: css(select, 'cursor') }
}

async function runChat(out: Record<string, unknown>) {
  await waitFor(() => !!$('.chatbot-open'), '챗봇 단추가 보이지 않음')
  $<HTMLButtonElement>('.chatbot-open')!.click()
  await waitFor(() => !!$('.chatbot-window') && !!$('.faq-toggle'), '챗봇 창이 열리지 않음')
  $<HTMLButtonElement>('.faq-toggle')!.click()
  await waitFor(() => $$('.chatbot-questions button').length === 11, '질문 11개가 보이지 않음')
  await sleep(300)
  if (shot) return
  const panel = $('.chatbot-questions')!
  const box = rect(panel)
  const buttons = $$('.chatbot-questions button').map(rect)
  const lines = $('.chatbot-lines')!
  const greeting = $('.chatbot-lines .bubble')!
  out.chat = {
    window: rect($('.chatbot-window')!),
    panel: box,
    panelScroll: { scrollHeight: panel.scrollHeight, clientHeight: panel.clientHeight },
    whole: buttons.filter((one) => one.top >= box.top - 1 && one.bottom <= box.bottom + 1).length,
    lines: rect(lines),
    linesScroll: { scrollTop: lines.scrollTop, scrollHeight: lines.scrollHeight, clientHeight: lines.clientHeight },
    greeting: rect(greeting),
  }
}

async function runBin(out: Record<string, unknown>) {
  await waitFor(() => !!$('dl.facts dd'), '수거함 상세가 보이지 않음')
  await waitFor(() => !!$('textarea[name="reason"]'), '점검 요청 사유 칸이 보이지 않음')
  await sleep(200)
  const dl = $('dl.facts')!
  const mark = $('.mark', dl)!
  out.facts = facts(dl)
  out.mark = { text: mark.textContent, background: css(mark, 'background-color'), radius: css(mark, 'border-radius'), padding: css(mark, 'padding') }
  // 사유 500자·501자(D-14)
  const reason = $<HTMLTextAreaElement>('textarea[name="reason"]')!
  const counter = () => $('.count-over')
  typeInto(reason, '가'.repeat(500))
  await sleep(100)
  const at500 = !!counter()
  typeInto(reason, '가'.repeat(501))
  await waitFor(() => !!counter(), '501자의 글자 수 경고가 보이지 않음', 3_000).catch(() => undefined)
  const over = counter()
  out.reason = { at500, over: over ? { text: over.textContent, color: css(over, 'color'), weight: css(over, 'font-weight') } : null }
  // 390의 누르는 곳(D-6)
  const logout = $('.logout')!
  const account = $('.who-narrow .account') ?? $('.account')!
  const back = $('.page-tools .btn')
  out.touch = { logout: rect(logout), account: rect(account), back: back ? rect(back) : null }
}

async function runMember(out: Record<string, unknown>) {
  await waitFor(() => !!$('dl.facts dd'), '회원 상세가 보이지 않음')
  await sleep(200)
  out.facts = facts($('dl.facts')!)
  const turnOff = byText('.btn', '끄기')
  if (!turnOff) throw new Error('계정 끄기 단추가 없음')
  turnOff.click()
  await waitFor(() => !!$('dialog[open]'), '확인창이 열리지 않음')
  await sleep(150)
  const dialog = $('dialog[open]')!
  out.dialog = $$('button', dialog).map((button) => ({ text: button.textContent, className: button.className, ...rect(button), background: css(button, 'background-color'), radius: css(button, 'border-radius') }))
}

async function runInspection(out: Record<string, unknown>) {
  await waitFor(() => !!$('dl.facts dd'), '조치 요청 상세가 보이지 않음')
  await sleep(200)
  out.facts = facts($('dl.facts')!)
}

async function runNotFound(out: Record<string, unknown>, listPath: string, detailPath: string) {
  await waitFor(() => router.state.location.pathname === listPath, '목록으로 옮기지 않음')
  await waitFor(() => !!$('.notice'), '알림이 보이지 않음')
  await sleep(200)
  out.notFound = {
    path: router.state.location.pathname,
    notice: $('.notice')?.textContent ?? '',
    detailCalls: got[`GET ${detailPath}`] ?? 0,
    listCalls: got[`GET ${listPath.replace('/admin', '/api/admin')}`] ?? 0,
  }
}

async function runMenus(out: Record<string, unknown>) {
  await waitFor(() => $$('.menu-grid .name-input').length === MENUS.length, '메뉴 이름 칸이 보이지 않음')
  await sleep(200)
  out.names = $$<HTMLInputElement>('.menu-grid .name-input').map((input) => {
    const td = input.closest('td')!
    const pad = parseFloat(css(td, 'padding-left')) + parseFloat(css(td, 'padding-right'))
    return { value: input.value, width: rect(input).width, cell: Math.round(td.clientWidth - pad), scrollWidth: input.scrollWidth, clientWidth: input.clientWidth }
  })
}

async function runMenu(out: Record<string, unknown>) {
  await waitFor(() => $$('tbody tr').length === ROWS.length, '목록 표가 보이지 않음')
  $<HTMLButtonElement>('.menu-toggle')!.click()
  await waitFor(() => !!$('.topbar.menu-open'), '메뉴가 열리지 않음')
  await sleep(200)
  out.menu = rect($('.menu-row')!)
}

async function runRequests(out: Record<string, unknown>) {
  await waitFor(() => !!$('form.filter-bar select'), '내 점검 요청 조건 줄이 보이지 않음')
  await sleep(200)
  const form = $('form.filter-bar')!
  out.requests = { select: rect($('select', form)!), submit: rect($('button', form)!), form: rect(form) }
}

async function run() {
  const out: Record<string, unknown> = { mode, width: innerWidth }
  try {
    if (mode === 'list') await runList(out)
    else if (mode === 'listZonesFail') await runZonesFail(out)
    else if (mode === 'chat') await runChat(out)
    else if (mode === 'bin') await runBin(out)
    else if (mode === 'member') await runMember(out)
    else if (mode === 'inspection') await runInspection(out)
    else if (mode === 'member404') await runNotFound(out, '/admin/members', '/api/admin/members/999')
    else if (mode === 'inspection404') await runNotFound(out, '/admin/inspections', '/api/admin/inspections/999')
    else if (mode === 'menus') await runMenus(out)
    else if (mode === 'requests') await runRequests(out)
    else if (mode === 'menu') await runMenu(out)
    else throw new Error(`모르는 할 일 ${mode}`)
  } catch (error) {
    out.error = String(error)
  }
  out.missed = missed
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
