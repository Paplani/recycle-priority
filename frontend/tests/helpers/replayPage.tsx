// 지난 자료 재생(설계 5.3절, FR-32, 검수 더-37~43·더-55)의 화면 시험용 화면.
// tests/replayScreen.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면 틀(Layout, Header)과 실제 재생 화면을 넣고, src/main.tsx처럼 401·403 처리를 등록한다. 서버는 흉내 fetch다.
// 재생의 시간은 시험이 정한다: requestAnimationFrame을 바꿔 두고 frames()를 부를 때만 그림이 나아간다.
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import master from '../../../data/재활용_수거_우선순위/샘플 CSV/master.csv?raw'
import collections from '../../../data/재활용_수거_우선순위/샘플 CSV/collections.csv?raw'
import measurements from '../../../data/재활용_수거_우선순위/샘플 CSV/measurements.csv?raw'
import { setForbiddenHandler, setLoginRequiredHandler } from '../../src/api/client.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { markSignedIn } from '../../src/auth/loginNotice.ts'
import { leaveAfter401, noteForbidden } from '../../src/auth/session.ts'
import { queryClient } from '../../src/lib/queryClient.ts'
import { LoginPage, type LoginState } from '../../src/pages/LoginPage.tsx'
import { ReplayPage } from '../../src/pages/ReplayPage.tsx'
import '../../src/styles.css'
import { sampleAnswer, testAnswer } from './replayData.ts'
import { waitFor } from './waitFor.ts'

const mode = location.hash.slice(1)

const menu = (code: string, name: string, path: string) => ({ code, name, path, area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] })
const DASHBOARD = menu('DASHBOARD', '대시보드·기간 비교', '/dashboard')
const REPLAY = menu('REPLAY', '지난 자료 재생', '/replay')
const USER = { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' }
const ME = { user: USER, menus: [DASHBOARD, REPLAY], first_path: '/dashboard' }
const ME_WITHOUT = { ...ME, menus: [DASHBOARD] }

markSignedIn()
queryClient.setQueryData(['me'], mode === 'noMenu' ? ME_WITHOUT : ME)

// ---- 흉내 서버 ----

type Answer = { status: number; body?: unknown } | 'cut'
const ok = (body: unknown): Answer => ({ status: 200, body })
const SAMPLE = ok(sampleAnswer({ master, measurements, collections }))
const NO_RAW = ok({ has_raw: false })
const SERVER_ERROR: Answer = { status: 500, body: { code: 'INTERNAL_ERROR', message: '데이터를 불러오지 못했습니다', trace_id: 'trace-7' } }
const LOGIN_REQUIRED: Answer = { status: 401, body: { code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요' } }
const FORBIDDEN: Answer = { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } }

let replayAnswer: Answer = SAMPLE
let meAnswer: Answer = ok(ME)
/** 재생 자료를 부른 주소 */
const replayCalls: string[] = []
/** 흉내 서버가 답하지 못한 주소 */
const missed: string[] = []
let hold: Promise<void> | null = null

window.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  let answer: Answer
  if (url.pathname === '/api/replay') {
    replayCalls.push(url.pathname + url.search)
    answer = replayAnswer
    if (hold) await hold
  } else if (url.pathname === '/api/auth/me') answer = meAnswer
  else if (url.pathname === '/api/auth/csrf') answer = ok({ csrf_token: 't1' })
  else {
    missed.push(`${method} ${url.pathname}`)
    answer = 'cut'
  }
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  // 진짜 Response의 blob()은 다른 프로세스를 거쳐, 1MB가 넘는 답이면 Chrome의 가상 시간이 먼저 다 흘러 버릴 수 있다. 글자를 바로 준다.
  const json = JSON.stringify(answer.body)
  return { status: answer.status, headers: new Headers(), blob: async () => ({ text: async () => json }) }
}) as unknown as typeof fetch

// ---- 시험이 정하는 시간 ----

const queue = new Map<number, FrameRequestCallback>()
let frameId = 0
let clock = 1_000
window.requestAnimationFrame = (callback) => {
  queue.set((frameId += 1), callback)
  return frameId
}
window.cancelAnimationFrame = (id) => void queue.delete(id)

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** ms 간격으로 그림을 count번 그린다. */
async function frames(count: number, ms = 50) {
  for (let index = 0; index < count; index += 1) {
    clock += ms
    const now = [...queue.values()]
    queue.clear()
    for (const callback of now) callback(clock)
    await sleep(0)
  }
}

// ---- 화면 ----

function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
    </>
  )
}

const START: Record<string, string> = {
  opened: `/replay?at=${encodeURIComponent('2026-11-28 12:03:00')}`,
  link: '/dashboard',
  records: '/replay?at=',
}
const router = createMemoryRouter(
  [
    {
      element: <Root />,
      children: [
        { path: '/login', element: <LoginPage /> },
        {
          element: <Layout />,
          children: [
            { path: '/dashboard', element: <h1>대시보드 화면</h1>, handle: { menu: 'DASHBOARD' } satisfies RouteHandle },
            { path: '/replay', element: <ReplayPage />, handle: { menu: 'REPLAY' } satisfies RouteHandle },
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/replay'] },
)
setLoginRequiredHandler(({ saves }) => {
  void leaveAfter401(saves, router.state.location.pathname, (notice) => {
    const state: LoginState | null = notice ? { notice } : null
    return router.navigate('/login', { replace: true, state })
  })
})
setForbiddenHandler(({ auto }) => noteForbidden(auto, router.state.location.pathname))

/** 화면이 주소의 시각을 고친 때와 값(이동 종류와 함께) */
const addresses: string[] = []
const addressAt: number[] = []
router.subscribe((state) => {
  if (state.navigation.state !== 'idle') return
  const text = `${state.historyAction} ${address()}`
  if (addresses.at(-1) === text) return
  addresses.push(text)
  addressAt.push(clock)
})

function start() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
}

// ---- 도우미 ----

const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]
const text = (selector: string) => $(selector)?.textContent ?? null
/** 지금 주소의 시각(`?at`). 없으면 'none' */
const address = () => new URLSearchParams(router.state.location.search).get('at') ?? 'none'
const button = (name: string) => $$<HTMLButtonElement>('main button, .menubar a').find((item) => item.textContent === name)
const range = () => $<HTMLInputElement>('.replay-range')!

async function click(name: string) {
  await waitFor(() => button(name) !== undefined, `“${name}” 단추`)
  button(name)!.click()
  await sleep(0)
}
const ready = () => waitFor(() => text('.replay-time') !== null, '재생 화면')
const timeIs = (time: string) => waitFor(() => text('.replay-time') === time, `칸 ${time}`)

/** 끌기 막대를 그 칸으로. 사람이 끌 때처럼 input이 오고, 놓으면 change가 온다. */
function dragTo(step: number) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(range(), String(step))
  range().dispatchEvent(new Event('input', { bubbles: true }))
}
const drop = () => range().dispatchEvent(new Event('change', { bubbles: true }))
/** 9/1 00:00부터의 칸 번호 */
const stepOf = (time: string) => (Date.parse(`${time.replace(' ', 'T')}:00Z`) - Date.parse('2026-09-01T00:00:00Z')) / 300_000

/** 지금 보이는 것 */
function shown() {
  return {
    path: router.state.location.pathname,
    at: address(),
    time: text('.replay-time'),
    play: text('.replay-play'),
    off: $$<HTMLButtonElement | HTMLInputElement>('.replay-player :is(button, input)').map((item) => item.disabled),
    speed: $$('.replay-speeds [aria-pressed="true"]').map((item) => item.textContent),
    counts: text('.replay-counts'),
    gaps: $$('.replay-gaps p').map((item) => item.textContent),
    notice: text('.notice'),
    state: $$('main .state > *').map((item) => item.textContent),
    meta: $$('.page-meta p').map((item) => item.textContent),
    ends: $$('.replay-ends span').map((item) => item.textContent),
    valueText: $('.replay-range')?.getAttribute('aria-valuetext') ?? null,
    menus: $$('.menubar a').map((item) => item.textContent),
  }
}

/** 누르는 것의 크기와 화면이 옆으로 넘치는지 */
function sizes() {
  const box = (item: Element) => {
    const { width, height } = item.getBoundingClientRect()
    return [item.textContent || item.className, Math.round(width), Math.round(height)]
  }
  return {
    boxes: $$('.replay-player :is(button, input)').map(box),
    // 손잡이의 크기는 getComputedStyle로 읽히지 않아 스타일 규칙에서 본다.
    thumb: [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.selectorText === '.replay-range::-webkit-slider-thumb')
      .flatMap((rule) => [rule.style.width, rule.style.height]),
    wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
}

/** 화면에 보이는가(좁은 화면의 접힌 칸, 넓은 화면의 요약 줄은 보이지 않음) */
const visible = (item: Element) => item.getClientRects().length > 0
const cellOf = (id: string) => $$<HTMLButtonElement>('.bin-cell').find((item) => $('.bin-id', item)!.textContent === id)!
const summaryOf = (zoneId: string) => $$<HTMLButtonElement>('.zone-summary button').find((item) => item.textContent!.includes(zoneId))!
const size = (item: Element) => {
  const { width, height } = item.getBoundingClientRect()
  return [Math.round(width), Math.round(height)]
}

/** 구역 줄마다 보이는 것 */
function zoneRows() {
  return $$('.zone-row').map((row) => {
    const cells = $$('.bin-cell', row).filter(visible)
    return {
      id: $('.zone-name span', row)!.textContent,
      heads: $$('.zone-name, .zone-summary button, .zone-over', row).filter(visible).map((item) => item.textContent),
      expanded: $('.zone-summary button', row)!.getAttribute('aria-expanded'),
      labels: cells.map((item) => item.getAttribute('aria-label')),
      /** 칸이 놓인 줄 수 */
      lines: new Set(cells.map((item) => Math.round(item.getBoundingClientRect().top))).size,
    }
  })
}

/** 칸 하나에 그린 것: 글자, 막대 너비, 기준선 자리, 빈 통 그림 */
function cellFace(id: string) {
  const cell = cellOf(id)
  const bar = $('.bin-bar > :first-child', cell)
  return {
    label: cell.getAttribute('aria-label'),
    texts: [...cell.children].map((item) => item.textContent).filter(Boolean),
    bar: bar && [bar.className, bar.style.width],
    limit: $('.bin-limit', cell)?.style.left ?? null,
    empty: $('svg', cell) !== null,
  }
}

/** 연 작은 칸. 화면 가장자리까지의 남은 자리(room)가 음수면 잘린 것이다. */
function popover() {
  const box = $('.bin-popover')
  if (!box) return null
  const { left, top, right, bottom } = box.getBoundingClientRect()
  return {
    role: box.getAttribute('role'),
    title: document.getElementById(box.getAttribute('aria-labelledby')!)!.textContent,
    facts: $$('dt', box).map((item) => `${item.textContent}: ${item.nextElementSibling!.textContent!.trim()}`),
    links: $$('a', box).length,
    room: [left, top, window.innerWidth - right, window.innerHeight - bottom].map(Math.round),
    focusInside: box.contains(document.activeElement),
  }
}
async function openCell(id: string) {
  const cell = cellOf(id)
  cell.scrollIntoView({ block: 'center' })
  cell.click()
  await waitFor(() => popover()?.title?.startsWith(id) === true && popover()!.focusInside, `작은 칸 ${id}`)
  return popover()
}
/** 닫힌 뒤의 포커스. 칸이면 수거함 번호 */
async function closed() {
  await waitFor(() => popover() === null, '작은 칸이 닫힘')
  await sleep(20)
  const focus = document.activeElement!
  if (focus.matches('.bin-cell')) return $('.bin-id', focus)!.textContent
  return focus.matches('main, body') ? focus.localName : focus.textContent || focus.className
}
/** 마우스로 누름. 브라우저처럼 포커스를 받을 수 있는 가장 가까운 것(본문이면 main)으로 포커스를 옮기고, 없으면 거둔다. */
function press(item: Element) {
  pointerDown(item)
  mouseDown(item)
}
const pointerDown = (item: Element) => item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
function mouseDown(item: Element) {
  item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
  const target = item.closest<HTMLElement>('button:enabled, input:enabled, a[href], [tabindex]')
  if (target) target.focus()
  else (document.activeElement as HTMLElement | null)?.blur()
}
const escape = (item: Element) => item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))

type Out = Record<string, unknown>

// ---- 할 일 ----

async function runOpen(out: Out) {
  let release = () => {}
  hold = new Promise((done) => (release = done))
  start()
  await waitFor(() => $('main .state') !== null, '불러오는 중')
  out.loading = shown()
  release()
  hold = null
  await ready()
  out.first = shown()
  out.sizes = sizes()
  // 칸을 옮겨도 서버를 부르지 않음
  dragTo(stepOf('2026-11-28 12:00'))
  await timeIs('2026-11-28 12:00')
  out.dragging = shown()
  drop()
  await waitFor(() => address() !== 'none', '주소의 시각')
  out.dropped = shown()
  for (const time of ['2026-09-26 00:00', '2026-11-30 07:00', '2026-11-30 07:05']) {
    dragTo(stepOf(time))
    await timeIs(time)
    out[time] = shown().gaps
  }
}

async function runPlay(out: Out) {
  start()
  await ready()
  document.body.style.minHeight = '3000px'
  window.scrollTo(0, 120)
  await click('재생')
  out.started = shown()
  await frames(1)
  addresses.length = 0
  addressAt.length = 0
  await frames(60) // 3초
  await timeIs('2026-09-01 03:00')
  out.playing = shown()
  out.writes = [...addresses]
  out.writeGaps = addressAt.map((time, at) => time - (addressAt[at - 1] ?? time - 1_000))
  await frames(2)
  // 속도를 바꾸면 지금 칸에서 이어 감
  await click('1초에 1일')
  out.faster = shown()
  await frames(20)
  await timeIs('2026-09-02 03:05')
  await frames(5)
  await click('멈춤')
  out.paused = shown()
  await frames(10)
  out.still = shown()
  out.waiting = queue.size
  out.scroll = window.scrollY
}

async function runEnd(out: Out) {
  start()
  await ready()
  dragTo(stepOf('2026-11-30 11:55'))
  drop()
  await timeIs('2026-11-30 11:55')
  await click('재생')
  await frames(10)
  await timeIs('2026-11-30 12:00')
  out.end = shown()
  out.waiting = queue.size
  await click('재생')
  await frames(1)
  await timeIs('2026-09-01 00:00')
  out.again = shown()
  await frames(20)
  await timeIs('2026-09-01 01:00')
  out.moved = shown()
}

async function runDrag(out: Out) {
  start()
  await ready()
  await click('재생')
  await frames(21)
  await timeIs('2026-09-01 01:00')
  // 손잡이를 잡으면 멈춤
  range().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  await sleep(0)
  out.held = shown()
  // 끄는 동안에는 주소를 고치지 않고, 놓을 때 한 번
  addresses.length = 0
  for (const step of [20, 30, 40]) {
    dragTo(step)
    await sleep(0)
  }
  out.dragging = { ...shown(), writes: [...addresses] }
  drop()
  await sleep(0)
  out.dropped = { ...shown(), writes: [...addresses] }
  // 화살표를 누르고 있으면 키를 뗄 때 한 번
  addresses.length = 0
  range().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  for (const step of [41, 42, 43]) {
    dragTo(step)
    drop()
    await sleep(0)
  }
  out.keys = { ...shown(), writes: [...addresses] }
  range().dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }))
  await sleep(0)
  out.keyUp = { ...shown(), writes: [...addresses] }
  // 재생 중 화살표로 옮겨도 멈춤
  await click('재생')
  await frames(2)
  dragTo(100)
  await sleep(0)
  out.playDrag = shown()
}

/** 주소의 시각으로 연 화면(더-40) */
async function runOpened(out: Out) {
  start()
  await ready()
  out.middle = shown()
  out.entries = addresses.map((item) => item)
  const go = async (at: string) => {
    const before = replayCalls.length
    await router.navigate(`/replay?at=${encodeURIComponent(at)}`)
    await waitFor(() => replayCalls.length > before && text('.replay-time') !== null, at)
    await sleep(0)
    return shown()
  }
  out.before = await go('2026-08-31 23:00:00')
  out.after = await go('2026-12-02 00:00:00')
  out.justAfter = await go('2026-11-30 12:03:00')
  out.bad = await go('abc')
  // 속도를 바꾸는 것은 시각을 옮긴 것이 아니라 알림이 남음
  await click('1초에 6시간')
  out.badSpeed = shown()
  await click('재생')
  out.badPlayed = shown()
  await click('멈춤')
  const outOfRange = await go('2026-08-31 23:00:00')
  dragTo(5)
  await sleep(0)
  out.dragged = [outOfRange.notice, shown().notice]
  // 보던 중 메뉴 줄의 “지난 자료 재생”을 누르면 새로 연 것: 첫 칸, 처음 속도, 한 번 더 부름
  const calls = replayCalls.length
  await click('지난 자료 재생')
  await waitFor(() => replayCalls.length > calls && text('.replay-time') !== null, '다시 엶')
  out.reopened = { ...shown(), calls: replayCalls.length - calls }
  out.real = text('h1')
}

async function runNoRaw(out: Out) {
  replayAnswer = NO_RAW
  start()
  await waitFor(() => button('새로고침') !== undefined, '새로고침 단추')
  out.empty = shown()
  out.refreshHeight = button('새로고침')!.getBoundingClientRect().height
  // 새로고침이 실패하면 처음 불러오기 실패와 같음
  replayAnswer = SERVER_ERROR
  await click('새로고침')
  await waitFor(() => button('다시 시도') !== undefined, '다시 시도 단추')
  out.failed = shown()
  // 원본을 넣은 뒤. 모든 기록이 범위 뒤여도 그대로 연다(Q-303)
  replayAnswer = ok(testAnswer(['B001', 'B002'], [['B001', '2026-12-01 00:00:00', '10']]))
  await click('다시 시도')
  await ready()
  out.late = shown()
}

async function runFail(out: Out) {
  replayAnswer = SERVER_ERROR
  start()
  await waitFor(() => button('다시 시도') !== undefined, '다시 시도 단추')
  out.server = shown()
  replayAnswer = 'cut'
  await click('다시 시도')
  await waitFor(() => $('main .state p')?.textContent === '서버에 연결할 수 없습니다', '연결 끊김')
  out.cut = shown()
  replayAnswer = SAMPLE
  await click('다시 시도')
  await ready()
  out.back = shown()
}

async function runLogin(out: Out) {
  replayAnswer = SERVER_ERROR
  start()
  await waitFor(() => button('다시 시도') !== undefined, '다시 시도 단추')
  replayAnswer = LOGIN_REQUIRED
  meAnswer = LOGIN_REQUIRED
  await click('다시 시도')
  await waitFor(() => router.state.location.pathname === '/login' && $('.notice') !== null, '로그인 화면')
  out.login = shown()
}

/** 다시 시도가 403: 메뉴가 없어짐(Q-220) */
async function runRetry403(out: Out) {
  replayAnswer = SERVER_ERROR
  start()
  await waitFor(() => button('다시 시도') !== undefined, '다시 시도 단추')
  replayAnswer = FORBIDDEN
  meAnswer = ok(ME_WITHOUT)
  await click('다시 시도')
  await waitFor(() => !shown().menus.includes('지난 자료 재생'), '메뉴가 빠짐')
  out.lost = shown()
}

/** 화면에 남은 옛 메뉴 줄의 링크로 들어옴(Q-220) */
async function runLink(out: Out) {
  replayAnswer = FORBIDDEN
  meAnswer = ok(ME_WITHOUT)
  start()
  await click('지난 자료 재생')
  await waitFor(() => !shown().menus.includes('지난 자료 재생'), '메뉴가 빠짐')
  out.lost = shown()
}

/** 권한이 없는 사람이 주소로 들어옴 */
async function runNoMenu(out: Out) {
  start()
  await waitFor(() => document.body.textContent!.includes('권한이 없습니다'), '권한 없음')
  out.body = $('#root')!.textContent
  out.calls = replayCalls.length
}

/** 구역 줄과 칸(더-43). 390px에서는 요약 줄과 펼침 */
async function runCells(out: Out) {
  start()
  await ready()
  out.unmeasured = cellFace('B001')
  dragTo(stepOf('2026-11-28 12:00'))
  drop()
  await timeIs('2026-11-28 12:00')
  out.rows = zoneRows()
  out.faces = ['B001', 'B049', 'B053'].map(cellFace)
  summaryOf('PZ007').click()
  await waitFor(() => summaryOf('PZ007').getAttribute('aria-expanded') === 'true', 'PZ007 펼침')
  out.one = zoneRows()
  summaryOf('PZ001').click()
  await waitFor(() => summaryOf('PZ001').getAttribute('aria-expanded') === 'true', 'PZ001 펼침')
  out.two = zoneRows()
  const pressed = $$('.zone-grid button').filter(visible)
  out.sizes = pressed.map((item) => [item.getAttribute('aria-label') ?? item.textContent, ...size(item)])
  // 글자가 칸 밖으로 넘치지 않음
  out.spilled = pressed
    .flatMap((item) => [item, ...$$('span', item)])
    .filter((item) => visible(item) && item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).display !== 'inline')
    .map((item) => item.textContent)
  out.wide = document.documentElement.scrollWidth - document.documentElement.clientWidth
  // 펼친 칸도 재생에 따라 바뀜
  await click('재생')
  await frames(49)
  await click('멈춤')
  out.later = { time: text('.replay-time'), counts: text('.replay-counts'), rows: zoneRows() }
  summaryOf('PZ007').click()
  await waitFor(() => summaryOf('PZ007').getAttribute('aria-expanded') === 'false', 'PZ007 접음')
  out.folded = zoneRows()
}

/** 칸을 누르면 작은 칸(더-38·39) */
async function runPopover(out: Out) {
  start()
  await ready()
  if (mode === 'popoverNarrow') for (const item of $$('.zone-summary button')) item.click()
  await click('재생')
  await frames(21)
  await timeIs('2026-09-01 01:00')
  out.playing = await openCell('B001')
  out.paused = shown()
  // 재생·끌기를 하면 닫힘. 포커스는 누른 곳에 둠
  button('재생')!.focus()
  button('재생')!.click()
  out.byPlay = await closed()
  await click('멈춤')
  await openCell('B001')
  range().focus()
  dragTo(stepOf('2026-11-28 12:00'))
  out.byDrag = await closed()
  drop()
  await timeIs('2026-11-28 12:00')
  out.normal = await openCell('B001')
  out.close = size($('.bin-popover-close')!)
  // 다른 칸을 누르면 그 칸으로 바뀜
  press(cellOf('B053'))
  out.unknown = await openCell('B053')
  out.count = $$('.bin-popover').length
  escape(document.activeElement!)
  out.byEscape = await closed()
  await openCell('B049')
  $('.bin-popover-close')!.click()
  out.byButton = await closed()
  await openCell('B049')
  press($('.bin-popover dl')!)
  await sleep(20)
  out.inside = popover() !== null
  escape(document.activeElement!)
  await closed()
  // 빈 곳을 누르면 그 칸으로. 본문의 main은 tabindex="-1"이라 누르면 포커스를 받는다. 누를 수 있는 것을 누르면 그곳에 둔다.
  out.mainTakesFocus = $('main')!.getAttribute('tabindex')
  const outside: unknown[] = []
  for (const selector of ['h1', '.page-meta p', '.replay-time', '.replay-counts', '.zone-grid', 'main', '.topbar', '.replay-speeds button', '.skip-link']) {
    await openCell('B049')
    press($(selector)!)
    outside.push([selector, await closed()])
  }
  out.byOutside = outside
  // 터치: 손을 뗀 뒤에야 mousedown이 오고 포커스가 옮겨짐
  await openCell('B049')
  pointerDown($('h1')!)
  await closed()
  mouseDown($('h1')!)
  out.byTouch = await closed()
  // 누른 채 굴리면 mousedown이 오지 않음. 그 뒤에 누른 단추의 포커스는 빼앗지 않음
  await openCell('B049')
  pointerDown($('h1')!)
  out.byScroll = await closed()
  press($('.replay-speeds button')!)
  out.afterScroll = await closed()
  // 연 칸을 다시 누르면 닫힘
  const again = cellOf('B049')
  await openCell('B049')
  press(again)
  again.focus()
  again.click()
  out.bySame = await closed()
  // 화면 네 귀퉁이에서도 잘리지 않음
  const rooms: unknown[] = []
  for (const id of ['B001', 'B004', 'B008', 'B060', 'B113', 'B117', 'B120']) rooms.push([id, ...(await openCell(id))!.room])
  out.rooms = rooms
  escape(document.activeElement!)
  await closed()
  dragTo(stepOf('2026-10-01 00:00'))
  await timeIs('2026-10-01 00:00')
  out.october = await openCell('B120')
  out.path = router.state.location.pathname
  out.boxWide = document.documentElement.scrollWidth - document.documentElement.clientWidth
}

/** 위에 붙은 띠(860px 이하는 첫 줄)의 아래 끝 */
const barBottom = () => Math.max(...$$('.topbar, .topbar-main').filter(visible).map((item) => item.getBoundingClientRect().bottom))

/**
 * 세로가 짧은 창의 작은 칸(Q-243). 칸을 가운데로 굴리지 않고, 칸의 위 끝을 띠 아래부터 화면 아래까지 옮겨 가며 누른다.
 * places: 자리마다 [칸, 칸의 위 끝, 띠와 작은 칸의 사이, 작은 칸 아래에 남은 자리, 아래로 굴린 뒤 남은 자리]
 * behind: 띠 뒤로 들어갈 자리인데도 칸의 위에 둔 것. covers: 띠와 겹치게 굴렸을 때 띠가 위에 보이는지
 */
async function runPopoverShort(out: Out) {
  start()
  await ready()
  for (const item of $$('.zone-summary button')) item.click()
  dragTo(stepOf('2026-11-28 12:00'))
  drop()
  await timeIs('2026-11-28 12:00')
  const places: unknown[] = []
  const behind: unknown[] = []
  const covers: unknown[] = []
  for (const id of ['B001', 'B053', 'B060', 'B117', 'B120']) {
    const cell = cellOf(id)
    for (let want = Math.ceil(barBottom()) + 4; ; want += 16) {
      window.scrollBy(0, cell.getBoundingClientRect().top - want)
      const { top, bottom } = cell.getBoundingClientRect()
      if (bottom > window.innerHeight) break
      // 끝 줄은 위로 더 굴릴 수 없음
      if (Math.abs(top - want) > 1) continue
      cell.click()
      await waitFor(() => popover()?.title?.startsWith(id) === true && popover()!.focusInside, `작은 칸 ${id} ${want}`)
      const box = $('.bin-popover')!
      const bar = barBottom()
      const first = box.getBoundingClientRect()
      const isAbove = first.bottom <= cell.getBoundingClientRect().top
      if (isAbove && top - 6 - first.height < bar) behind.push([id, want])
      window.scrollBy(0, Math.max(0, first.bottom - window.innerHeight))
      const scrolled = box.getBoundingClientRect()
      places.push([id, want, first.top - bar, window.innerHeight - first.bottom, window.innerHeight - scrolled.bottom].map((item) => (typeof item === 'number' ? Math.round(item) : item)))
      // 작은 칸의 위를 화면 맨 위까지 굴리면 띠가 작은 칸 위에 보인다
      window.scrollBy(0, box.getBoundingClientRect().top)
      const over = box.getBoundingClientRect()
      if (over.top < bar - 8) covers.push(document.elementFromPoint(over.left + 20, bar - 4)?.closest('.topbar') !== null)
      escape(document.activeElement!)
      await closed()
    }
  }
  out.places = places
  out.behind = behind
  out.covers = covers
}

/** 시험 원본(더-55). 값이 빈 주소(`?at=`, Q-304)로 연다. */
async function runRecords(out: Out) {
  replayAnswer = ok(
    testAnswer(
      ['B001', 'B002'],
      [['B001', '2026-08-31 12:00:00', '10'], ['B001', '2026-09-01 00:00:00', '20'], ['B001', '2026-09-01 08:00:00', '30']],
      [['B002', '2026-09-01 00:00:00']],
    ),
  )
  start()
  await ready()
  out.first = shown()
  dragTo(1)
  await timeIs('2026-09-01 00:05')
  out.second = shown()
  out.collectedOnly = [cellFace('B002'), await openCell('B002')]
}

const jobs: Record<string, (out: Out) => Promise<void>> = {
  open: runOpen,
  narrow: runOpen,
  play: runPlay,
  end: runEnd,
  drag: runDrag,
  opened: runOpened,
  noRaw: runNoRaw,
  fail: runFail,
  login: runLogin,
  retry403: runRetry403,
  link: runLink,
  noMenu: runNoMenu,
  cells: runCells,
  cellsNarrow: runCells,
  popover: runPopover,
  popoverNarrow: runPopover,
  popoverShort: runPopoverShort,
  records: runRecords,
}

async function run() {
  const out: Out = {}
  try {
    await jobs[mode]!(out)
  } catch (error) {
    out.error = `${String(error)} / ${JSON.stringify(shown())}`
  }
  out.calls = replayCalls
  out.missed = missed
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
