// 사용자 입장 QA 뒤 화면 고침 둘째 묶음(Q-192·Q-194·Q-196·Q-198·Q-199)의 화면 시험용 화면.
// tests/userQaB.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. 주소의 # 뒤 글자(#<할 일>)로 할 일을 고른다.
//   compare:     기간 비교. 값 칸의 “초과 n건 · 유효 관측 n건”, 차이 옆 “줄어듦”, 그 글자의 색. 대시보드 탭 이름은 메뉴 이름(Q-196·Q-199).
//   results:     전처리 결과 올리기 탭. period_applied면 검사 요약의 알림과 반영 확인창(“취소”는 머묾, “반영”은 반영),
//                떠나기 확인창이 뜨면 반영 확인창은 닫힘. period_applied가 false면 확인창 없이 반영(Q-192).
//   members:     회원 상세의 역할 바꾸기·계정 끄기 확인창. “취소”는 아무것도 보내지 않음. 켜기는 묻지 않음(Q-194).
//   permissions: 권한 표에서 접근이 꺼진 줄의 기능 6칸이 흐림, 설명 글, 흐린 칸도 눌러 바뀜. 화면 이름은 메뉴 이름(Q-199).
//   requests / requestsNarrow: 내 점검 요청의 안내 글, 화면 이름(메뉴 이름), 390px에서 줄마다 카드와 카드 안의 “취소” 단추(Q-198·Q-199).
// 서버는 부르지 않는다: 흉내 fetch가 답한다.
import { QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import type { MemberDetail } from '../../src/api/members.ts'
import type { Bundle } from '../../src/api/results.ts'
import { queryClient } from '../../src/lib/queryClient.ts'
import { EMPTY_SLOT } from '../../src/lib/results.ts'
import { PermissionsPage } from '../../src/pages/admin/PermissionsPage.tsx'
import { RoleChange, StatusChange } from '../../src/pages/admin/members/MemberActions.tsx'
import { UploadTab } from '../../src/pages/admin/results/UploadTab.tsx'
import type { ResultBundle } from '../../src/pages/admin/results/useResultBundle.ts'
import { ComparePage } from '../../src/pages/ComparePage.tsx'
import { RequestsPage } from '../../src/pages/RequestsPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const P = '2026-11-30 00:00:00'
const PE = '2026-12-01 00:00:00'
const Q = '2026-11-29 00:00:00'
const QE = '2026-11-30 00:00:00'
const U = '2026-12-01 09:00:00'

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
// 메뉴 이름은 처음 값과 다르게 바꾼 것으로 둔다(Q-199: 화면 이름에 지금 이름).
queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_super', display_name: '시험 최고관리자', role: 'SUPER' },
  menus: [
    { code: 'DASHBOARD', name: '현황판', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'INSPECTIONS', name: '내 요청 보기', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE'] },
    { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'UPDATE', 'STATUS'] },
    { code: 'PERMISSIONS', name: '권한 설정', path: '/admin/permissions', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'UPDATE'] },
  ],
  first_path: '/dashboard',
})
queryClient.setQueryDefaults(['me'], { staleTime: Infinity })
queryClient.setQueryData(['dashboard', 'periods'], [
  { start: P, end: PE, uploaded_at: U },
  { start: Q, end: QE, uploaded_at: U },
])
queryClient.setQueryData(['dashboard', 'zones', P], { result_state: 'OK', period: { start: P, end: PE }, uploaded_at: U, zones: [] })
for (const key of [['dashboard', 'periods'], ['dashboard', 'zones', P]]) queryClient.setQueryDefaults(key, { staleTime: Infinity })

// 권한 표: 중간관리자의 회원 관리는 접근이 꺼져 있고(조회는 켜짐), 대기 목록은 접근이 켜져 있다.
const PERMISSION_TABLE = {
  roles: ['SUPER', 'MIDDLE', 'GENERAL', 'USER'],
  actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS'],
  menus: [
    { code: 'MEMBERS', name: '회원 관리' },
    { code: 'QUEUE', name: '수거 작업 대기 목록' },
  ],
  cells: [
    { role: 'MIDDLE', menu: 'MEMBERS', action: 'ACCESS', granted: false, can_change: true },
    { role: 'MIDDLE', menu: 'MEMBERS', action: 'READ', granted: true, can_change: true },
    { role: 'MIDDLE', menu: 'MEMBERS', action: 'UPDATE', granted: false, can_change: true },
    { role: 'MIDDLE', menu: 'QUEUE', action: 'ACCESS', granted: true, can_change: true },
    { role: 'MIDDLE', menu: 'QUEUE', action: 'READ', granted: true, can_change: true },
  ],
}

function inspection(id: number, status: string) {
  return {
    id,
    bin_id: `B00${id}`,
    bin_name: `시험 수거함 ${id}`,
    zone_id: 'PZ005',
    zone_name: '운정1동 행정복지센터',
    period_start: P,
    reason: '넘쳐 보임',
    status,
    result: null,
    handle_reason: null,
    created_at: '2026-12-01 10:00:00',
    handled_at: null,
    version: 1,
    requested: { period: { start: P, end: PE }, state: 'OVER', measured_at: null, fill_pct: '90.00', threshold_pct: '80.00' },
  }
}

/** 보낸 요청(GET 말고) */
const sent: string[] = []

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(status: number, body: unknown) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  const path = url.pathname
  if (path === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  if (method !== 'GET') sent.push(`${method} ${path}`)
  if (path === '/api/dashboard/compare') {
    const side = (start: string, end: string, over: number, count: number) => ({
      period: { start, end },
      uploaded_at: U,
      has_data: true,
      over_count: over,
      measurement_count: count,
      over_rate: null,
    })
    return reply(200, {
      result_state: 'OK',
      period: { start: P, end: PE },
      uploaded_at: U,
      zone: null,
      base: side(P, PE, 9, 343),
      compare: side(Q, QE, 12, 360),
      diff: { over_count: -3 },
    })
  }
  if (path === '/api/admin/results/current') return reply(200, { items: [] })
  if (path === '/api/admin/permissions' && method === 'GET') return reply(200, PERMISSION_TABLE)
  if (path === '/api/inspections' && method === 'GET') {
    const items = [inspection(1, 'RECEIVED'), inspection(2, 'DONE')]
    return reply(200, { items, total: items.length, page: 1, size: 20 })
  }
  if (/^\/api\/inspections\/\d+\/cancel$/.test(path)) return reply(200, inspection(1, 'CANCELLED'))
  if (/^\/api\/admin\/members\/\d+\/(role|status)$/.test(path)) return reply(200, {})
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const mode = location.hash.slice(1)

// ── 전처리 결과: 화면(ResultsPage)이 들고 있는 묶음 대신 흉내 묶음을 준다 ──

let applied = 0
function fakeWork(bundle: Bundle): ResultBundle {
  const nothing = () => undefined
  return {
    slots: [EMPTY_SLOT, EMPTY_SLOT],
    patchSlot: nothing,
    bundle,
    fileCodes: {},
    dirty: true,
    busy: null,
    notice: null,
    openError: null,
    checkError: null,
    applyError: null,
    cancelError: null,
    slotChecks: {},
    applyCheck: null,
    checkFailed: false,
    open: nothing,
    upload: nothing,
    apply: () => {
      applied += 1
    },
    cancel: nothing,
    check: nothing,
    discardNow: async () => undefined,
    forget: nothing,
  } as ResultBundle
}

function bundle(periodApplied: boolean): Bundle {
  const file = (id: number, kind: 'bin_latest' | 'bin_hourly') => ({
    file_id: id,
    kind,
    pin: kind,
    original_name: `${kind}.xlsx`,
    uploaded_at: U,
    status: 'CHECKED' as const,
    row_count: 120,
    preview: [],
    warnings: null,
    error_count: 0,
  })
  return {
    id: 7,
    status: 'READY',
    period: { start: P, end: PE },
    files: [file(1, 'bin_latest'), file(2, 'bin_hourly')],
    missing_kinds: [],
    period_applied: periodApplied,
  }
}

/** 반영 확인창과 떠나기 확인창이 겹치지 않는지 보려고, 떠나기 확인창이 떴다고 알릴 수 있게 둔다. */
let setLeaving: (value: boolean) => void = () => undefined
function ResultsHarness() {
  const [leaving, set] = useState(false)
  const [periodApplied, setApplied] = useState(true)
  setLeaving = set
  ;(window as unknown as { setPeriodApplied: (value: boolean) => void }).setPeriodApplied = setApplied
  return <UploadTab bundle={fakeWork(bundle(periodApplied))} can={() => true} leaving={leaving} />
}

// ── 회원 상세 ──

function member(status: 'ACTIVE' | 'INACTIVE', id: number): MemberDetail {
  return {
    id,
    login_id: `user${id}`,
    display_name: '홍길동',
    email: null,
    phone: null,
    role: 'GENERAL',
    status,
    join_route: 'ADMIN',
    created_at: U,
    updated_at: U,
    deleted_at: null,
    can_update: true,
    can_change_status: true,
    can_change_role: true,
  } as MemberDetail
}
function memberProps(one: MemberDetail) {
  return {
    member: one,
    afterSave: async () => undefined,
    onFail: () => false,
    startAction: () => undefined,
    reload: async () => one,
  }
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <main className="main wrap">{children}</main>
    </div>
  )
}

const routes: Record<string, { path: string; element: ReactNode; at: string }> = {
  compare: { path: '/compare', element: <ComparePage />, at: `/compare?period=${encodeURIComponent(P)}&compare=${encodeURIComponent(Q)}` },
  results: { path: '/admin/results', element: <ResultsHarness />, at: '/admin/results' },
  members: {
    path: '/admin/members/:id',
    element: (
      <>
        <RoleChange {...memberProps(member('ACTIVE', 3))} />
        <StatusChange {...memberProps(member('ACTIVE', 3))} />
        <div id="inactive">
          <StatusChange {...memberProps(member('INACTIVE', 4))} />
        </div>
      </>
    ),
    at: '/admin/members/3',
  },
  permissions: { path: '/admin/permissions', element: <PermissionsPage />, at: '/admin/permissions?tab=permissions&role=MIDDLE' },
  requests: { path: '/requests', element: <RequestsPage />, at: '/requests' },
  requestsNarrow: { path: '/requests', element: <RequestsPage />, at: '/requests' },
}
const route = routes[mode]!
const router = createMemoryRouter(
  [{ element: (<Shell><Outlet /></Shell>), children: [{ path: route.path, element: route.element }] }],
  { initialEntries: [route.at] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

/** React가 받는 방법으로 칸 값을 바꾼다. */
function setValue(element: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('change', { bubbles: true }))
}
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === label)
const openDialogs = () => [...document.querySelectorAll<HTMLDialogElement>('dialog')].filter((one) => one.open)
const dialogOut = () => openDialogs().map((one) => ({ title: text(one.querySelector('h2')), text: text(one.querySelector('p')), buttons: [...one.querySelectorAll('button')].map(text) }))

async function runCompare(out: Record<string, unknown>) {
  await waitFor(() => document.querySelectorAll('.compare-value').length === 3, '비교 결과가 없음')
  const values = [...document.querySelectorAll('.compare-value')]
  out.values = values.map(text)
  out.countColor = getComputedStyle(document.querySelector('.compare-count')!).color
  out.diffColor = getComputedStyle(values[2]!.querySelector('strong')!).color
  out.tabs = [...document.querySelectorAll('.tabs-seg a')].map(text)
  out.title = text(document.querySelector('h1'))
}

async function runResults(out: Record<string, unknown>) {
  await waitFor(() => button(document, '반영') !== undefined, '반영 단추가 없음')
  out.summary = text(document.querySelector('.check-summary'))
  out.noticeColor = getComputedStyle(document.querySelector('.replace-notice')!).color
  // 반영을 누르면 확인창. “취소”는 머문다.
  button(document, '반영')!.click()
  await waitFor(() => openDialogs().length === 1, '반영 확인창이 없음')
  out.asked = dialogOut()
  button(openDialogs()[0]!, '취소')!.click()
  await waitUntil(() => openDialogs().length === 0, 2_000)
  out.afterCancel = { dialogs: openDialogs().length, applied }
  // 다시 눌러 “반영”
  button(document.querySelector('.apply-bar')!, '반영')!.click()
  await waitFor(() => openDialogs().length === 1, '두 번째 반영 확인창이 없음')
  button(openDialogs()[0]!, '반영')!.click()
  await waitUntil(() => openDialogs().length === 0, 2_000)
  out.afterApply = { dialogs: openDialogs().length, applied }
  // 확인창이 떠 있을 때 떠나기 확인창이 뜨면 반영 확인창은 닫힌다.
  button(document.querySelector('.apply-bar')!, '반영')!.click()
  await waitFor(() => openDialogs().length === 1, '세 번째 반영 확인창이 없음')
  setLeaving(true)
  await waitUntil(() => openDialogs().length === 0, 2_000)
  out.whenLeaving = { dialogs: openDialogs().length, applied }
  setLeaving(false)
  await sleep(100)
  out.afterStay = { dialogs: openDialogs().length }
  // 새 기간(period_applied false): 알림이 없고 확인창 없이 반영
  ;(window as unknown as { setPeriodApplied: (value: boolean) => void }).setPeriodApplied(false)
  await waitUntil(() => document.querySelector('.replace-notice') === null, 2_000)
  out.newPeriod = { notice: document.querySelector('.replace-notice') !== null }
  button(document.querySelector('.apply-bar')!, '반영')!.click()
  await sleep(100)
  out.newPeriod = { ...(out.newPeriod as object), dialogs: openDialogs().length, applied }
}

async function runMembers(out: Record<string, unknown>) {
  await waitFor(() => document.querySelector('#member-role') !== null, '역할 바꾸기가 없음')
  const roleSection = document.querySelector('[aria-labelledby="member-role"]')!
  setValue(roleSection.querySelector('select')!, 'MIDDLE')
  await sleep(50)
  button(roleSection, '역할 바꾸기')!.click()
  await waitFor(() => openDialogs().length === 1, '역할 확인창이 없음')
  out.role = dialogOut()
  button(openDialogs()[0]!, '취소')!.click()
  await waitUntil(() => openDialogs().length === 0, 2_000)
  out.roleCancel = { dialogs: openDialogs().length, sent: [...sent] }
  // “취소”하면 새 역할 칸이 원래 값으로 돌아간다(2026-12-09 Q-210). 다시 골라 보낸다.
  out.roleAfterCancel = roleSection.querySelector('select')!.value
  setValue(roleSection.querySelector('select')!, 'MIDDLE')
  await sleep(50)
  button(roleSection, '역할 바꾸기')!.click()
  await waitFor(() => openDialogs().length === 1, '두 번째 역할 확인창이 없음')
  button(openDialogs()[0]!, '바꾸기')!.click()
  await waitUntil(() => sent.length === 1, 3_000)
  out.roleSent = [...sent]

  const statusSection = [...document.querySelectorAll('[aria-labelledby="member-status"]')].find((one) => !one.closest('#inactive'))!
  button(statusSection, '계정 끄기')!.click()
  await waitFor(() => openDialogs().length === 1, '끄기 확인창이 없음')
  out.off = dialogOut()
  button(openDialogs()[0]!, '취소')!.click()
  await waitUntil(() => openDialogs().length === 0, 2_000)
  out.offCancel = { dialogs: openDialogs().length, sent: [...sent] }
  button(statusSection, '계정 끄기')!.click()
  await waitFor(() => openDialogs().length === 1, '두 번째 끄기 확인창이 없음')
  button(openDialogs()[0]!, '끄기')!.click()
  await waitUntil(() => sent.length === 2, 3_000)
  out.offSent = [...sent]

  // 켜기는 묻지 않고 바로 보낸다.
  button(document.querySelector('#inactive')!, '계정 켜기')!.click()
  await waitUntil(() => sent.length === 3, 3_000)
  out.on = { dialogs: openDialogs().length, sent: [...sent] }
}

async function runPermissions(out: Record<string, unknown>) {
  await waitFor(() => document.querySelectorAll('table.grid tbody tr').length === 2, '권한 표가 없음')
  out.title = text(document.querySelector('h1'))
  const rows = () => [...document.querySelectorAll('table.grid tbody tr')]
  const look = (tr: Element) =>
    [...tr.querySelectorAll('td')].map((td) => ({
      dim: td.classList.contains('dim'),
      opacity: td.firstElementChild ? getComputedStyle(td.firstElementChild).opacity : null,
    }))
  out.members = look(rows()[0]!)
  out.queue = look(rows()[1]!)
  const read = rows()[0]!.querySelector<HTMLInputElement>('input[aria-label="회원 관리 조회"]')!
  const describedBy = read.getAttribute('aria-describedby')
  out.note = describedBy ? text(document.getElementById(describedBy)) : null
  out.caption = text(document.querySelector('.card .caption'))
  // 흐린 칸도 눌러 바꿀 수 있다.
  out.readBefore = { checked: read.checked, disabled: read.disabled }
  read.click()
  await sleep(100)
  out.readAfter = { checked: read.checked, changed: read.closest('td')!.classList.contains('changed') }
  // 접근을 켜면(저장 전) 흐림이 풀린다.
  rows()[0]!.querySelector<HTMLInputElement>('input[aria-label="회원 관리 접근"]')!.click()
  await sleep(100)
  out.afterAccess = look(rows()[0]!).filter((one) => one.dim).length
}

async function runRequests(out: Record<string, unknown>) {
  await waitFor(() => document.querySelectorAll('tbody tr').length === 2, '요청 표가 없음')
  out.title = text(document.querySelector('h1'))
  out.guide = text(document.querySelector('.page-top + .caption'))
  const tr = document.querySelector('tbody tr')!
  const cancel = button(tr, '취소')!
  const box = cancel.getBoundingClientRect()
  const row = tr.getBoundingClientRect()
  out.layout = {
    width: innerWidth,
    rowDisplay: getComputedStyle(tr).display,
    labels: [...tr.querySelectorAll('td')].map((td) => getComputedStyle(td, '::before').content),
    button: { left: Math.round(box.left), right: Math.round(box.right), height: Math.round(box.height) },
    row: { left: Math.round(row.left), right: Math.round(row.right) },
    inside: box.left >= row.left && box.right <= row.right && box.right <= innerWidth,
    pageWidth: document.documentElement.scrollWidth,
  }
  // 단추 가운데를 누르면 그 단추가 받는다(다른 것에 가리지 않음).
  cancel.scrollIntoView({ block: 'center' })
  await sleep(50)
  const now = cancel.getBoundingClientRect()
  out.hit = document.elementFromPoint(now.left + now.width / 2, now.top + now.height / 2) === cancel
  cancel.click()
  await waitUntil(() => sent.length === 1, 3_000)
  out.sent = [...sent]
}

async function run() {
  const out: Record<string, unknown> = { width: innerWidth, mode }
  try {
    if (mode === 'compare') await runCompare(out)
    else if (mode === 'results') await runResults(out)
    else if (mode === 'members') await runMembers(out)
    else if (mode === 'permissions') await runPermissions(out)
    else await runRequests(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
