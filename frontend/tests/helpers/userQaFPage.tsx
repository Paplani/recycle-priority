// 사용자 입장 QA 2차 고침(P-1·P-2·P-3, 질문 1)의 화면 시험용 화면(tests/userQaF.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다).
// 주소의 # 뒤 글자(#<할 일>)로 할 일을 고른다. 실제 화면 틀(src/auth/Layout.tsx: 위쪽 띠·본문), 실제 목록 화면(BinsPage),
// 실제 내 점검 요청 표(RequestTable)와 styles.css를 넣는다.
//   narrow: 390px. 카드 안 “취소” 단추의 크기(P-1), 맨 위·굴린 채로 ☰를 열고 닫을 때 본문의 자리(P-2), 펼친 메뉴의 바탕(P-3),
//           같은 조건으로 다시 “조회”했을 때 결과 맨 위로 굴리는지(질문 1)를 적는다.
//   mid:    860px. P-2·P-3과, 같은 조건으로 “조회”해도 굴리지 않는지(600px 넘는 화면)를 적는다.
//   wide:   1280px. 띠와 메뉴 줄의 바탕이 그대로인지, 같은 조건으로 “조회”해도 굴리지 않는지를 적는다.
// 서버는 부르지 않는다: 흉내 fetch가 목록(GET /api/bins)에 150ms 늦게 답하고, 받은 횟수를 센다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import type { Inspection } from '../../src/api/inspections.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { RequestTable } from '../../src/pages/RequestsPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const P = '2026-11-30 00:00:00'
const E = '2026-12-01 00:00:00'
const U = '2026-12-01 09:00:00'
const period = { start: P, end: E }

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_admin', display_name: '시험 관리자', role: 'ADMIN' },
  menus: [
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'INSPECTIONS', name: '내 점검 요청', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ', 'UPDATE'] },
    { code: 'QUEUE', name: '대기 목록', path: '/admin/queue', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ'] },
  ],
  first_path: '/bins',
})
// 기간 목록·구역 목록은 다시 부르지 않게 둔다.
queryClient.setQueryData(['dashboard', 'periods'], [{ ...period, uploaded_at: U }])
queryClient.setQueryData(['dashboard', 'zones', P], {
  result_state: 'OK',
  period,
  uploaded_at: U,
  zones: [{ zone_id: 'PZ005', zone_name: '운정1동 행정복지센터' }],
})
for (const key of [['dashboard', 'periods'], ['dashboard', 'zones', P]]) {
  queryClient.setQueryDefaults(key, { staleTime: Infinity })
}

function row(rank: number) {
  return {
    rank,
    bin_id: `B00${rank}`,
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
    queued: false,
  }
}
const ROWS = [1, 2, 3, 4, 5, 6].map(row)
/** 목록을 받은 횟수 */
let listCalls = 0

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(chatbotKeysPage.tsx와 같은 까닭). */
function reply(status: number, body: unknown) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  if (url.pathname === '/api/presets' && method === 'GET') return reply(200, [])
  if (url.pathname === '/api/bins' && method === 'GET') {
    listCalls += 1
    await sleep(150)
    return reply(200, { result_state: 'OK', period, uploaded_at: U, items: ROWS, total: ROWS.length, page: 1, size: 20 })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** 목록 아래 여백: 결과 맨 위를 화면 위쪽까지 굴릴 수 있게 둔 것이다. */
function BinsWithRoom() {
  return (
    <>
      <BinsPage />
      <div style={{ height: 1600 }} />
    </>
  )
}

const REQUEST: Inspection = {
  id: 1,
  bin_id: 'B001',
  bin_name: '시험 수거함 1',
  zone_id: 'PZ005',
  zone_name: '운정1동 행정복지센터',
  period_start: P,
  reason: '넘침',
  status: 'RECEIVED',
  result: null,
  handle_reason: null,
  created_at: '2026-12-01 10:00:00',
  handled_at: null,
  version: 1,
} as Inspection

function Requests() {
  return <RequestTable items={[REQUEST]} cancel={{ allowed: true, busy: false, busyId: undefined, start: () => {} }} />
}

const mode = location.hash.slice(1)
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
            { path: '/bins', element: <BinsWithRoom />, handle: { menu: 'BINS' } satisfies RouteHandle },
            { path: '/requests', element: <Requests />, handle: { menu: 'INSPECTIONS' } satisfies RouteHandle },
          ],
        },
      ],
    },
  ],
  { initialEntries: [`/bins?period=${encodeURIComponent(P)}`] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const nowLine = () => document.getElementById('bin-list-now')
const top = (element: Element | null) => Math.round(element?.getBoundingClientRect().top ?? NaN)
const toggle = () => $<HTMLButtonElement>('.menu-toggle')!
const isOpen = () => $('.topbar')!.classList.contains('menu-open')
const shown = (element: Element | null) => !!element && element.getClientRects().length > 0
const box = (element: Element) => {
  const rect = element.getBoundingClientRect()
  return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) }
}
/** 본문의 자리: 굴린 양, “지금 조건” 줄의 화면 위치, 문서 높이 */
const place = () => ({ scrollY: Math.round(window.scrollY), nowTop: top(nowLine()), docH: document.documentElement.scrollHeight })
const coverPx = () => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--bar-h'), 10)

/** 굴린 위치를 정하고 띠의 굴림 표시(data-scrolled)가 맞을 때까지 기다린다. */
async function scrollTo(y: number) {
  window.scrollTo({ top: y })
  await waitFor(() => Math.round(window.scrollY) === y, `scrollY ${y}가 되지 않음`, 3_000)
  await waitUntil(() => $('.topbar')!.hasAttribute('data-scrolled') === y > 0, 2_000)
  await sleep(100)
}

/** 맨 위에서 열면 띠 두 줄(첫 줄과 둘째 줄) 아래에 펼친다(본문은 메뉴만큼 내려간다. 디자인점검 D-15). */
async function menuAtTop() {
  await scrollTo(0)
  const before = place()
  toggle().click()
  await waitFor(isOpen, '맨 위에서 메뉴가 열리지 않음')
  await sleep(150)
  const menu = box($('.menu-row')!)
  const open = {
    ...place(),
    over: $('.topbar')!.hasAttribute('data-menu-over'),
    rowBottom: top($('.topbar-row')) + Math.round($('.topbar-row')!.getBoundingClientRect().height),
    menu,
    infoTop: top($('.topbar-info')),
    infoBottom: Math.round($('.topbar-info')!.getBoundingClientRect().bottom),
    cover: coverPx(),
    mainHeight: Math.round($('.topbar-main')!.getBoundingClientRect().height),
    expanded: toggle().getAttribute('aria-expanded'),
  }
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await waitFor(() => !isOpen(), '맨 위에서 Esc로 닫히지 않음')
  await sleep(150)
  return { before, open, closed: { ...place(), expanded: toggle().getAttribute('aria-expanded') } }
}

/** 굴린 채로 열면 펼친 메뉴는 첫 줄 아래에 겹쳐 뜨고, 열고 닫아도 본문의 자리가 그대로다. 펼친 메뉴와 첫 줄의 바탕을 잰다. */
async function menuScrolled(close: 'esc' | 'outside') {
  await scrollTo(900)
  const before = place()
  const closedBg = getComputedStyle($('.topbar-main')!).backgroundColor
  toggle().click()
  await waitFor(isOpen, '굴린 채로 메뉴가 열리지 않음')
  await sleep(150)
  const menuRow = $('.menu-row')!
  const menu = box(menuRow)
  // 메뉴 항목 가운데를 눌렀을 때 맨 위에 있는 것(본문 글이 아니라 메뉴 항목)
  const link = menuRow.querySelector('.menubar a')!
  const linkBox = link.getBoundingClientRect()
  const hit = document.elementFromPoint(linkBox.left + 4, linkBox.top + linkBox.height / 2)
  const open = {
    ...place(),
    over: $('.topbar')!.hasAttribute('data-menu-over'),
    rowBottom: Math.round($('.topbar-row')!.getBoundingClientRect().bottom),
    mainBottom: Math.round($('.topbar-main')!.getBoundingClientRect().bottom),
    menu,
    cover: coverPx(),
    expanded: toggle().getAttribute('aria-expanded'),
    mainBg: getComputedStyle($('.topbar-main')!).backgroundColor,
    menuBg: getComputedStyle(menuRow).backgroundColor,
    hitInMenu: !!hit && menuRow.contains(hit),
  }
  if (close === 'esc') {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  } else {
    // 메뉴 아래 본문을 누름
    const target = document.elementFromPoint(20, Math.min(innerHeight - 10, menu.bottom + 20)) ?? document.body
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  }
  await waitFor(() => !isOpen(), `굴린 채로 ${close}로 닫히지 않음`)
  await sleep(150)
  return {
    before,
    open,
    closed: {
      ...place(),
      expanded: toggle().getAttribute('aria-expanded'),
      active: document.activeElement?.className ?? '',
      mainBg: getComputedStyle($('.topbar-main')!).backgroundColor,
      closedBg,
      cover: coverPx(),
      mainHeight: Math.round($('.topbar-main')!.getBoundingClientRect().height),
    },
  }
}

/** 조건을 바꾸지 않고 “조회”를 누른다. 목록을 다시 받은 뒤 굴린 자리를 적는다. */
async function sameSearch(startY: (submit: HTMLButtonElement) => number) {
  const submit = $<HTMLFormElement>('#bin-list-form')!.querySelector<HTMLButtonElement>('.filter-actions button')!
  const y = Math.max(0, Math.round(startY(submit)))
  window.scrollTo({ top: y })
  await waitFor(() => Math.abs(window.scrollY - y) <= 1, `scrollY ${y}가 되지 않음`, 3_000)
  await sleep(100)
  const before = { ...place(), calls: listCalls }
  submit.click()
  await waitFor(() => listCalls > before.calls, '목록을 다시 받지 않음')
  await sleep(400)
  const bar = Math.round($('.topbar-main')!.getBoundingClientRect().bottom)
  return { before, after: { ...place(), calls: listCalls, bar } }
}

async function runNarrow(out: Record<string, unknown>) {
  await waitFor(() => (nowLine()?.textContent ?? '') !== '' && document.querySelectorAll('.split-main tbody tr').length > 0, '처음 목록이 없음')
  // 질문 1: 같은 조건으로 다시 “조회”. “조회” 단추를 화면 가운데쯤에 둔 사람
  out.same = await sameSearch((submit) => submit.getBoundingClientRect().top + window.scrollY - 300)
  // 결과 맨 위로 굴리는 것은 결과를 받은 뒤라 조금 늦을 수 있다.
  const bar = $('.topbar-main')!.getBoundingClientRect().bottom
  await waitUntil(() => Math.abs(top(nowLine()) - bar - 8) <= 2, 3_000)
  ;(out.same as Record<string, Record<string, number>>).after.nowTop = top(nowLine())
  out.atTop = await menuAtTop()
  out.scrolledEsc = await menuScrolled('esc')
  out.scrolledOutside = await menuScrolled('outside')
  // P-1: 내 점검 요청 카드의 “취소” 단추
  await router.navigate('/requests')
  await waitFor(() => [...document.querySelectorAll('td .btn')].some((one) => one.textContent === '취소'), '취소 단추가 없음')
  await sleep(100)
  const cancel = [...document.querySelectorAll<HTMLElement>('td .btn')].find((one) => one.textContent === '취소')!
  out.cancel = { ...box(cancel), font: getComputedStyle(cancel).fontSize, card: getComputedStyle(cancel.closest('tr')!).display }
}

async function runMid(out: Record<string, unknown>) {
  await waitFor(() => (nowLine()?.textContent ?? '') !== '' && document.querySelectorAll('.split-main tbody tr').length > 0, '처음 목록이 없음')
  out.same = await sameSearch((submit) => submit.getBoundingClientRect().top + window.scrollY - 300)
  out.atTop = await menuAtTop()
  out.scrolledEsc = await menuScrolled('esc')
}

async function runWide(out: Record<string, unknown>) {
  await waitFor(() => (nowLine()?.textContent ?? '') !== '' && document.querySelectorAll('.split-main tbody tr').length > 0, '처음 목록이 없음')
  out.same = await sameSearch((submit) => submit.getBoundingClientRect().top + window.scrollY - 300)
  await scrollTo(400)
  out.bar = {
    toggleShown: shown(toggle()) && getComputedStyle(toggle()).display !== 'none',
    headerBg: getComputedStyle($('.topbar')!).backgroundColor,
    headerPosition: getComputedStyle($('.topbar')!).position,
    mainBg: getComputedStyle($('.topbar-main')!).backgroundColor,
    menuBg: getComputedStyle($('.menu-row')!).backgroundColor,
    menuPosition: getComputedStyle($('.menu-row')!).position,
  }
}

async function run() {
  const out: Record<string, unknown> = { width: innerWidth, mode }
  try {
    if (mode === 'narrow') await runNarrow(out)
    else if (mode === 'mid') await runMid(out)
    else await runWide(out)
  } catch (error) {
    out.error = `${String(error)} (scrollY ${Math.round(window.scrollY)})`
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
