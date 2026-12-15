// 목록 화면 고침(Q-195·Q-201, 사용자 입장 QA P-32)의 화면 시험용 화면(tests/listNow.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다).
// 주소의 # 뒤 글자(#<할 일>)로 할 일을 고른다. 실제 목록 화면(BinsPage)과 styles.css를 실제 화면 틀(src/auth/Layout.tsx: 위쪽 띠·본문)에 넣는다.
//   wide:   1280px. “지금 조건” 줄과 수거 순서 줄, “수거 권장”·“미확인” 단추의 켜짐(aria-pressed, 색), 대기 중인 줄의 “대기 중”,
//           담은 뒤 목록을 다시 불러 그 줄이 “대기 중”이 되는지, 내림차순이면 수거 순서 줄이 없는지를 적는다.
//   narrow: 390px. 조건 칸을 바꿔 “조회”하면 결과 맨 위(“지금 조건” 줄)가 위에 붙은 띠의 첫 줄 바로 아래로 오는지를 적는다(Q-197·Q-198).
// 서버는 부르지 않는다: 흉내 fetch가 목록(GET /api/bins)과 담기(POST /api/admin/queue)에 답한다. 목록은 150ms 늦게 답한다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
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
    { code: 'PRESETS', name: '조회 조건 저장', path: null, area: 'USER', in_nav: false, actions: ['READ', 'CREATE'] },
    { code: 'QUEUE', name: '대기 목록', path: '/admin/queue', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE'] },
  ],
  first_path: '/bins',
})
// 기간 목록·구역 목록은 다시 부르지 않게 둔다(가장 최근 기간 = P라서 “수거 권장”에서 담기 칸이 보인다).
queryClient.setQueryData(['dashboard', 'periods'], [{ ...period, uploaded_at: U }])
queryClient.setQueryData(['dashboard', 'zones', P], {
  result_state: 'OK',
  period,
  uploaded_at: U,
  zones: [
    { zone_id: 'PZ001', zone_name: '가' },
    { zone_id: 'PZ005', zone_name: '운정1동 행정복지센터' },
  ],
})
for (const key of [['dashboard', 'periods'], ['dashboard', 'zones', P]]) {
  queryClient.setQueryDefaults(key, { staleTime: Infinity })
}

function row(rank: number, binId: string, state: 'OVER' | 'UNKNOWN') {
  return {
    rank,
    bin_id: binId,
    bin_name: `시험 수거함 ${rank}`,
    zone_id: 'PZ005',
    zone_name: '운정1동 행정복지센터',
    bin_type: '종이팩',
    fill_pct: state === 'OVER' ? '90.00' : null,
    threshold_pct: '80.00',
    over_by: state === 'OVER' ? '10.00' : null,
    measured_at: state === 'OVER' ? '2026-11-30 23:00:00' : null,
    days_ago: 0,
    last_collected_at: null,
    state,
  }
}
const ROWS = [row(1, 'B001', 'OVER'), row(2, 'B002', 'OVER'), row(3, 'B003', 'UNKNOWN')]
/** 대기 목록에 있는 수거함. B002는 처음부터, B001은 담은 뒤에 들어간다. */
const queued = new Set(['B002'])
const posted: unknown[] = []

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
  if (url.pathname === '/api/admin/queue' && method === 'POST') {
    const body = JSON.parse(String(init.body)) as { bin_id: string }
    posted.push(body)
    queued.add(body.bin_id)
    return reply(201, { id: posted.length, ...body, status: 'WAITING' })
  }
  if (url.pathname === '/api/bins' && method === 'GET') {
    await sleep(150)
    const state = url.searchParams.get('state')
    const type = url.searchParams.get('bin_type')
    const items = ROWS.filter((one) => (!state || one.state === state) && (!type || one.bin_type === type)).map((one) => ({
      ...one,
      queued: queued.has(one.bin_id),
    }))
    return reply(200, { result_state: 'OK', period, uploaded_at: U, items, total: items.length, page: 1, size: 20 })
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
          children: [{ path: '/bins', element: <BinsWithRoom />, handle: { menu: 'BINS' } satisfies RouteHandle }],
        },
      ],
    },
  ],
  { initialEntries: [mode === 'wide' ? `/bins?period=${encodeURIComponent(P)}&zone=PZ005` : `/bins?period=${encodeURIComponent(P)}`] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const nowLine = () => document.getElementById('bin-list-now')
const nowText = () => nowLine()?.textContent ?? ''
const quick = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.quick .btn')].find((button) => (button.textContent ?? '').includes(label))!
const rulePresent = () => [...document.querySelectorAll('.list-now .sub')].some((one) => (one.textContent ?? '').startsWith('수거 순서: '))

/** 줄마다 대기 목록 칸의 글(카드가 아닌 표의 마지막 칸) */
function queueCells(): Record<string, string> {
  const cells: Record<string, string> = {}
  for (const tr of document.querySelectorAll('.split-main tbody tr')) {
    const id = /B\d{3}/.exec(tr.textContent ?? '')?.[0]
    const last = tr.querySelector('td:last-child')
    if (id && last) cells[id] = `${last.querySelector('button') ? '단추:' : last.querySelector('.queued') ? '글자:' : ''}${(last.textContent ?? '').trim()}`
  }
  return cells
}

/** React가 받는 방법으로 칸 값을 바꾼다. */
function setValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}
const field = (name: string) => document.querySelector<HTMLSelectElement>(`#bin-list-form [name="${name}"], select[name="${name}"]`)!
const listForm = () => document.querySelector<HTMLFormElement>('#bin-list-form')!

function pressedLook(button: HTMLButtonElement) {
  const style = getComputedStyle(button)
  const mark = button.querySelector('.over-text')
  return {
    pressed: button.getAttribute('aria-pressed'),
    background: style.backgroundColor,
    color: style.color,
    mark: mark ? getComputedStyle(mark).color : null,
  }
}

async function runWide(out: Record<string, unknown>) {
  await waitFor(() => nowText() !== '' && queueCells().B001 !== undefined, '처음 목록이 없음')
  out.first = {
    now: nowText(),
    rule: rulePresent(),
    over: pressedLook(quick('수거 권장')),
    unknown: pressedLook(quick('미확인')),
    cells: queueCells(),
  }

  // “수거 권장”: 상태가 초과로 걸리고 단추가 켜진다. 대기 목록 칸이 보인다.
  quick('수거 권장').click()
  await waitFor(() => nowText().includes('상태 초과') && Object.keys(queueCells()).length === 2, '수거 권장 목록이 없음')
  await waitUntil(() => queueCells().B001?.startsWith('단추:') ?? false, 3_000)
  out.over = {
    now: nowText(),
    rule: rulePresent(),
    over: pressedLook(quick('수거 권장')),
    unknown: pressedLook(quick('미확인')),
    cells: queueCells(),
  }

  // B001을 담는다. 담은 뒤 목록을 다시 불러 “대기 중”이 된다.
  const button = [...document.querySelectorAll<HTMLButtonElement>('.split-main tbody tr')]
    .find((tr) => (tr.textContent ?? '').includes('B001'))!
    .querySelector<HTMLButtonElement>('td:last-child button')!
  button.click()
  await waitFor(() => document.querySelector('[aria-labelledby="queue-add"] form') !== null, '담기 칸이 없음')
  const addForm = document.querySelector<HTMLFormElement>('[aria-labelledby="queue-add"] form')!
  setValue(addForm.querySelector<HTMLInputElement>('input[name="assignee"]')!, '김담당')
  setValue(addForm.querySelector<HTMLInputElement>('input[name="due_date"]')!, addForm.querySelector<HTMLInputElement>('input[name="due_date"]')!.min)
  await sleep(50)
  addForm.requestSubmit()
  await waitUntil(() => queueCells().B001 === '글자:대기 중', 5_000)
  out.added = { posted: posted.length, cells: queueCells(), form: document.querySelector('[aria-labelledby="queue-add"]')?.textContent ?? null }

  // 내림차순으로 조회하면 수거 순서 줄이 없다. 상태는 그대로 초과라 “수거 권장”은 켜져 있다.
  setValue(field('order'), 'desc')
  await sleep(50)
  listForm().requestSubmit()
  await waitFor(() => nowText().includes('내림차순'), '내림차순 목록이 없음')
  await sleep(100)
  out.desc = { now: nowText(), rule: rulePresent(), over: quick('수거 권장').getAttribute('aria-pressed') }

  // “미확인”: 그 단추만 켜진다.
  quick('미확인').click()
  await waitFor(() => nowText().includes('상태 미확인'), '미확인 목록이 없음')
  out.unknown = {
    now: nowText(),
    rule: rulePresent(),
    over: quick('수거 권장').getAttribute('aria-pressed'),
    unknown: pressedLook(quick('미확인')),
  }
}

async function runNarrow(out: Record<string, unknown>) {
  await waitFor(() => nowText() !== '' && document.querySelectorAll('.split-main tbody tr').length > 0, '처음 목록이 없음')
  // 조건 줄의 “조회” 단추까지 굴려 둔 사람(단추가 화면 가운데쯤)
  const submit = listForm().querySelector<HTMLButtonElement>('.filter-actions button')!
  window.scrollTo({ top: submit.getBoundingClientRect().top + window.scrollY - 300 })
  await sleep(100)
  const before = { scrollY: Math.round(window.scrollY), nowTop: Math.round(nowLine()!.getBoundingClientRect().top), innerHeight }
  setValue(field('bin_type'), '종이팩')
  await sleep(50)
  submit.click()
  await waitFor(() => nowText().includes('유형 종이팩'), '조회한 목록이 없음')
  // 860px 이하에서는 위쪽 띠의 첫 줄(.topbar-main)이 화면 위에 붙는다. 그 아래를 결과 자리로 본다.
  const bar = document.querySelector('.topbar-main')!.getBoundingClientRect().bottom
  await waitUntil(() => Math.abs(nowLine()!.getBoundingClientRect().top - bar - 8) <= 2, 3_000)
  out.narrow = {
    width: innerWidth,
    before,
    after: { scrollY: Math.round(window.scrollY), nowTop: Math.round(nowLine()!.getBoundingClientRect().top), bar: Math.round(bar) },
  }
}

async function run() {
  const out: Record<string, unknown> = { width: innerWidth, mode }
  try {
    if (mode === 'wide') await runWide(out)
    else await runNarrow(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
