// 오류·디자인 점검 뒤 사용자 결정(2026-12-09) 화면 B2의 화면 시험용 화면: 관리자 “수거 작업 대기 목록”과 목록의 “대기 목록에 담기”.
// tests/errorFix2B2Screen.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면(src/pages/admin/QueuePage.tsx, src/pages/BinsPage.tsx)을 실제 화면 틀(src/auth/Layout.tsx)에 넣는다.
// 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { TitleFocus } from '../../src/components/TitleFocus.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { todayKst } from '../../src/lib/queue.ts'
import { QueuePage } from '../../src/pages/admin/QueuePage.tsx'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const mode = location.hash.slice(1)

const P = '2026-11-30 00:00:00'
const E = '2026-12-01 00:00:00'
const U = '2026-12-01 09:00:00'
const enc = encodeURIComponent
const DUE = `${todayKst(Date.now() + 10 * 86_400_000)} 00:00:00`

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})

const ME = {
  user: { id: 1, login_id: 'test_admin', display_name: '시험 관리자', role: 'ADMIN' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드·기간 비교', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    {
      code: 'QUEUE',
      name: '수거 작업 대기 목록',
      path: '/admin/queue',
      area: 'ADMIN',
      in_nav: true,
      actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE'],
    },
  ],
  first_path: '/dashboard',
}
queryClient.setQueryData(['me'], ME)

const ITEM = {
  id: 5,
  bin_id: 'B001',
  bin_name: '시험 수거함 1',
  zone_id: 'PZ005',
  zone_name: '운정1동 행정복지센터',
  period_start: P,
  assignee: '김수거',
  due_date: DUE,
  status: 'WAITING',
  overdue: false,
  created_at: '2026-12-09 10:00:00',
  done_at: null as string | null,
}

function row(rank: number, binId: string, queued: boolean) {
  return {
    rank,
    bin_id: binId,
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
    queued,
  }
}

type Answer = { status: number; body?: unknown } | 'cut'
/** 저장 요청의 답. 할 일이 단계마다 바꾼다. */
let saveAnswer: Answer = 'cut'
/** 대기 목록 GET의 답: 'cut'이면 답을 못 받음, 아니면 그 id의 지금 값 */
let queueNow: 'cut' | typeof ITEM = ITEM
/** 다른 창이 이미 B001을 담음(DUPLICATE_QUEUE 뒤 목록은 B001을 대기 중으로 준다) */
let otherQueued = false
/** 받은 요청(방법 주소, 물음표 앞)마다 횟수 */
const got: Record<string, number> = {}

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(answer: Answer): Response {
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

function answerFor(method: string, url: URL): Answer {
  const path = url.pathname
  const page = Number(url.searchParams.get('page') ?? '1')
  if (method !== 'GET') {
    if (path === '/api/admin/queue' && saveAnswer !== 'cut' && (saveAnswer.body as { code?: string })?.code === 'DUPLICATE_QUEUE') {
      otherQueued = true
    }
    return saveAnswer
  }
  if (path === '/api/admin/queue') {
    if (mode === 'paging') {
      const items = page <= 3 ? [ITEM] : []
      return { status: 200, body: { items, total: 45, page, size: 20 } }
    }
    if (queueNow === 'cut') return 'cut'
    return { status: 200, body: { items: [queueNow], total: 1, page: 1, size: 20 } }
  }
  if (path === '/api/periods') return { status: 200, body: [{ start: P, end: E, uploaded_at: U }] }
  if (path === '/api/zones') {
    return {
      status: 200,
      body: { result_state: 'OK', period: { start: P, end: E }, uploaded_at: U, zones: [{ zone_id: 'PZ005', zone_name: '운정1동 행정복지센터' }] },
    }
  }
  if (path === '/api/presets') return { status: 200, body: [] }
  if (path === '/api/bins') {
    const items = [row(1, 'B001', otherQueued), row(2, 'B002', false)]
    return { status: 200, body: { result_state: 'OK', period: { start: P, end: E }, uploaded_at: U, items, total: 2, page, size: 20 } }
  }
  return 'cut'
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') return reply({ status: 200, body: { csrf_token: 't1' } })
  const key = `${method} ${url.pathname}`
  got[key] = (got[key] ?? 0) + 1
  // 같은 조회를 끝없이 다시 부르면 Chrome이 멈추지 않으므로 거기서 결과를 적고 끝낸다.
  if (got[key] > 40 && !document.body.hasAttribute('data-out')) {
    document.body.setAttribute('data-out', JSON.stringify({ mode, error: `${key}를 ${got[key]}번 다시 부름(끝없이 다시 부름)`, got }))
  }
  if (got[key] > 40) return new Promise<Response>(() => {})
  return reply(answerFor(method, url))
}) as typeof fetch

/** src/router.tsx의 Root와 같다. */
function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
      <TitleFocus />
    </>
  )
}

const START: Record<string, string> = {
  edit: '/admin/queue',
  editDate: '/admin/queue',
  done: '/admin/queue',
  paging: '/admin/queue?page=9',
  add: `/bins?period=${enc(P)}&state=OVER`,
}

const router = createMemoryRouter(
  [
    {
      element: <Root />,
      children: [
        {
          element: <Layout />,
          children: [
            { path: '/bins', element: <BinsPage />, handle: { menu: 'BINS' } as RouteHandle },
            { path: '/admin/queue', element: <QueuePage />, handle: { menu: 'QUEUE', area: 'ADMIN' } as RouteHandle },
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/admin/queue'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

// ---- 도우미 ----

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)]
const where = () => `${router.state.location.pathname}${decodeURIComponent(router.state.location.search).replaceAll('+', ' ')}`
const params = () => Object.fromEntries(new URLSearchParams(router.state.location.search))
const field = (name: string) => $<HTMLInputElement>(`[name="${name}"]`)!
/** React가 받는 방식으로 칸에 글을 넣는다. */
function type(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
}
const mainText = () => document.querySelector('main')?.textContent ?? ''
/** 경고 알림마다 그 안의 조각 글 */
const alerts = () =>
  $$('.notice-warn').map((one) => (one.children.length > 0 ? [...one.children].map((part) => part.textContent) : [one.textContent]))
const statusNotices = () => $$('.notice[role="status"]').map((one) => one.textContent)
const errorTexts = () => $$('p.field-error').map((one) => one.textContent)
const activeName = () => {
  const element = document.activeElement as HTMLInputElement | null
  if (!element || element === document.body) return 'body'
  return element.getAttribute('name') ?? element.tagName.toLowerCase()
}
const buttonByText = (text: string) => $$<HTMLButtonElement>('button').find((one) => one.textContent === text)
const saveCount = () => Object.entries(got).filter(([key]) => !key.startsWith('GET')).reduce((sum, [, n]) => sum + n, 0)
const queueGets = () => got['GET /api/admin/queue'] ?? 0

/** 보내고 끝날 때까지 기다린다. */
async function send(form: HTMLFormElement | null | undefined, answer: Answer) {
  saveAnswer = answer
  const count = saveCount()
  form!.requestSubmit()
  await waitFor(() => saveCount() > count, '저장 요청을 보내지 않음')
  await waitFor(() => !form!.querySelector<HTMLButtonElement>('button:not([type])')?.disabled, '저장이 끝나지 않음')
  await sleep(150)
}

/** “지금 상태 확인”을 누르고 대기 목록 GET이 끝날 때까지 기다린다. */
async function check(answer: 'cut' | typeof ITEM) {
  queueNow = answer
  const count = queueGets()
  const button = buttonByText('지금 상태 확인')
  if (!button) throw new Error('“지금 상태 확인” 단추가 없음')
  button.click()
  await waitFor(() => queueGets() > count, '지금 상태를 묻지 않음')
  await sleep(400)
}

/** 지금 화면에서 볼 것 */
function look() {
  const box = $('.notice-warn')
  const button = box?.querySelector('button')
  const failedLine = box?.querySelector('.check-failed')
  return {
    alerts: alerts(),
    warnBoxes: $$('.notice-warn').length,
    status: statusNotices(),
    editOpen: $('#queue-edit') !== null,
    assignee: $('#queue-edit') ? field('assignee').value : null,
    hasNetwork: mainText().includes('서버에 연결할 수 없습니다'),
    hasRefreshFailed: mainText().includes('새로고침하지 못했습니다'),
    // “지금 상태를 불러오지 못했습니다”가 단추 아래 줄인지
    failedBelow:
      button && failedLine ? failedLine.getBoundingClientRect().top >= button.getBoundingClientRect().bottom - 1 : null,
  }
}

async function openEdit() {
  await waitFor(() => buttonByText('고치기') !== undefined, '고치기 단추가 없음')
  buttonByText('고치기')!.click()
  await waitFor(() => $('#queue-edit') !== null, '고치기 칸이 열리지 않음')
}
const editForm = () => $('#queue-edit')?.parentElement?.querySelector('form')

// ---- 할 일 ----

/** 고치기의 답을 못 받음 → 지금 상태 확인(실패 / 안 들어감 / 들어감) (Q-203 R-13·R-21·R-22) */
async function runEdit(out: Record<string, unknown>) {
  await openEdit()
  type(field('assignee'), '박수거')
  await send(editForm(), 'cut')
  out.unknown = look()
  // 확인도 실패: 저장 경고와 단추를 그대로 두고 그 아래 한 줄. 다른 경고는 겹치지 않음
  await check('cut')
  out.checkFailed = look()
  // 보낸 값이 들어가지 않음: 경고를 지우고 “저장되지 않았습니다…”, 쓴 글은 그대로
  await check(ITEM)
  out.notSaved = look()
  // 다시 보냈는데 또 답을 못 받음 → 이번에는 들어감: 경고를 지우고 “저장됐습니다”
  await send(editForm(), 'cut')
  out.unknownAgain = look()
  await check({ ...ITEM, assignee: '박수거' })
  out.saved = look()
}

/** 고치기의 예정일 칸 문구(Q-209 R-17)와 첫 틀린 칸 포커스 */
async function runEditDate(out: Record<string, unknown>) {
  await openEdit()
  const bad = {
    status: 400,
    body: { code: 'INVALID_DATETIME', message: 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.', field: 'due_date' },
  }
  await send(editForm(), bad)
  await sleep(100)
  out.format = { errors: errorTexts(), alerts: alerts(), focus: activeName(), assignee: field('assignee').value }
  const many = {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '필수 항목입니다',
      field: 'assignee',
      errors: [
        { field: 'assignee', message: '필수 항목입니다' },
        { field: 'due_date', message: 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.' },
      ],
    },
  }
  await send(editForm(), many)
  await sleep(100)
  out.many = { errors: errorTexts(), alerts: alerts(), focus: activeName() }
  const past = { status: 400, body: { code: 'VALIDATION_ERROR', message: '예정일은 오늘부터 고를 수 있습니다', field: 'due_date' } }
  await send(editForm(), past)
  out.past = { errors: errorTexts() }
  const empty = { status: 400, body: { code: 'VALIDATION_ERROR', message: '필수 항목입니다', field: 'due_date' } }
  await send(editForm(), empty)
  out.empty = { errors: errorTexts() }
}

/** 완료의 답을 못 받음 → 지금 상태 확인(완료로 들어감) (Q-203) */
async function runDone(out: Record<string, unknown>) {
  await waitFor(() => buttonByText('완료') !== undefined, '완료 단추가 없음')
  buttonByText('완료')!.click()
  await waitFor(() => $('dialog[open]') !== null, '확인창이 없음')
  saveAnswer = 'cut'
  const count = saveCount()
  const confirm = $$<HTMLButtonElement>('dialog[open] button').find((one) => one.textContent === '완료')
  confirm!.click()
  await waitFor(() => saveCount() > count, '완료를 보내지 않음')
  await waitFor(() => buttonByText('지금 상태 확인') !== undefined, '“지금 상태 확인” 단추가 없음')
  out.unknown = look()
  await check('cut')
  out.checkFailed = look()
  await check({ ...ITEM, status: 'DONE', done_at: '2026-12-09 11:00:00' })
  out.saved = look()
}

/** 대기 목록 주소의 쪽 번호(lib/paging.ts, Q-206). 45건이라 마지막 쪽은 3 */
async function runPaging(out: Record<string, unknown>) {
  await waitFor(() => params().page === '3', '마지막 쪽보다 큰 쪽이 마지막 쪽으로 옮기지 않음')
  out.beyond = { params: params(), action: router.state.historyAction }
  for (const [name, path] of [
    ['zero', '/admin/queue?page=0'],
    ['text', '/admin/queue?page=x'],
    ['minus', '/admin/queue?status=WAITING&page=-2'],
    ['good', '/admin/queue?page=2'],
  ] as const) {
    await router.navigate(path)
    await sleep(600)
    await waitUntil(() => !mainText().includes('불러오는 중'), 3_000)
    out[name] = params()
  }
}

/** 목록의 “대기 목록에 담기”: 409 DUPLICATE_QUEUE 뒤 그 줄의 대기 중 표시만 다시 부르고 쓴 글은 둠(Q-207 R-40), 예정일 문구(Q-209 R-17) */
async function runAdd(out: Record<string, unknown>) {
  await waitFor(() => $$('.queue-add').length === 2, '담기 단추가 없음')
  $$<HTMLButtonElement>('.queue-add')[0]!.click()
  await waitFor(() => $('#queue-add') !== null, '담기 칸이 열리지 않음')
  const form = () => $('#queue-add')?.parentElement?.querySelector('form')
  type(field('assignee'), '최수거')
  type(field('due_date'), DUE.slice(0, 10))
  const binsBefore = got['GET /api/bins'] ?? 0
  await send(form(), { status: 409, body: { code: 'DUPLICATE_QUEUE', message: '이미 대기 목록에 있습니다' } })
  await waitUntil(() => $('.queued') !== null, 3_000)
  await sleep(200)
  out.dup = {
    alerts: alerts(),
    assignee: field('assignee').value,
    due: field('due_date').value,
    binsGets: (got['GET /api/bins'] ?? 0) - binsBefore,
    queued: $$('.queued').map((one) => one.closest('tr')?.textContent?.includes('B001') ?? false),
    addButtons: $$('.queue-add').length,
    formOpen: $('#queue-add') !== null,
  }
  await send(form(), {
    status: 400,
    body: { code: 'INVALID_DATETIME', message: 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.', field: 'due_date' },
  })
  await sleep(100)
  out.date = { errors: errorTexts(), alerts: alerts(), focus: activeName() }
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'edit') await runEdit(out)
    else if (mode === 'editDate') await runEditDate(out)
    else if (mode === 'done') await runDone(out)
    else if (mode === 'paging') await runPaging(out)
    else if (mode === 'add') await runAdd(out)
    else out.error = `모르는 할 일 ${mode}`
  } catch (error) {
    out.error = `${String(error)} (주소 ${where()}, 포커스 ${activeName()})`
  }
  out.got = got
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
