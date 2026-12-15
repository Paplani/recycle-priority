// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 E(결과 반영 화면·챗봇 마무리)의 화면 시험용 화면.
// tests/recheckE.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
//   dropLatest: 통과한 최신 상태 칸에 다시 올렸는데 답을 못 받음 → 지금 상태 확인 → 새 파일이 오류, 앞 파일은 버려짐(DISCARDED로 옴)(Q-228)
//   dropHourly: 통과한 시간대 칸에 다시 올렸는데 답을 못 받음 → 지금 상태 확인 → 새 파일이 오류, 앞 파일은 묶음에서 빠짐(Q-228)
//   replaced:   통과한 최신 상태 칸에 다시 올렸는데 답을 못 받음 → 지금 상태 확인 → 새 파일이 통과(앞 파일은 REPLACED). 버렸다는 글 없음
//   firstError: 통과한 파일이 없는 칸에 처음 올렸는데 답을 못 받음 → 지금 상태 확인 → 새 파일이 오류. 버렸다는 글 없음
//   chat:       챗봇. 기간 목록이 500으로 실패한 채 글로 숫자 질문 → 서버가 Q-224 답이면 그 글, 옛 결과 없음이면 Q-173 실패 문구
// 실제 화면(결과 관리 ResultsPage, 챗봇 ChatbotOpener·ChatbotPanel)을 넣는다. 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, MemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { ChatbotOpener, ChatbotPanel, useChatbot } from '../../src/components/Chatbot.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { ResultsPage } from '../../src/pages/admin/ResultsPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const mode = location.hash.slice(1)
const U = '2026-12-01 09:00:00'
const PERIOD = { start: '2026-11-30 00:00:00', end: '2026-11-30 12:00:00' }
type Kind = 'bin_latest' | 'bin_hourly'

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
const ADMIN_ME = {
  user: { id: 1, login_id: 'qa_admin', display_name: '관리자', role: 'ADMIN' },
  menus: [
    {
      code: 'RESULTS',
      name: '전처리 결과 관리',
      path: '/admin/results',
      area: 'ADMIN',
      in_nav: true,
      actions: ['ACCESS', 'READ', 'CREATE', 'APPLY', 'DOWNLOAD'],
    },
  ],
  first_path: '/admin/results',
}
const USER_ME = {
  user: { id: 2, login_id: 'qa_user', display_name: '사용자', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', in_nav: true, actions: ['READ'] },
    { code: 'CHATBOT', name: '챗봇', path: null, area: 'USER', in_nav: false, actions: ['READ'] },
  ],
  first_path: '/dashboard',
}
const ME = mode === 'chat' ? USER_ME : ADMIN_ME
queryClient.setQueryData(['me'], ME)
queryClient.setQueryData(['chatbot', 'questions'], [
  { id: 'NUMBER_OVER_COUNT', kind: 'NUMBER', text: '초과 건수는 몇 건인가요?' },
])

type Answer = { status: number; body?: unknown } | 'cut'
/** 받은 요청(방법 주소) */
const sent: string[] = []
/** 챗봇에 보낸 본문 */
const asked: unknown[] = []
let uploads = 0

function file(id: number, kind: Kind, status: 'CHECKED' | 'ERROR' | 'REPLACED' | 'DISCARDED', extra: Record<string, unknown> = {}) {
  const row =
    kind === 'bin_latest'
      ? { period_start: PERIOD.start, period_end: PERIOD.end, zone_id: 'PZ001', zone_name: '운정1동', bin_id: 'B001', bin_name: '수거함 1', bin_type: '종이팩', measured_at: '2026-11-30 11:00:00', last_collected_at: null, fill_pct: '90.5', threshold_pct: '80', is_over_threshold: 1 }
      : { period_start: PERIOD.start, period_end: PERIOD.end, zone_id: 'PZ001', zone_name: '운정1동', bin_id: 'B001', bin_name: '수거함 1', hour_start: PERIOD.start, measurement_count: 4, over_count: 1, avg_fill_pct: '61.25' }
  const passed = status !== 'ERROR'
  return {
    file_id: id,
    kind,
    pin: kind,
    original_name: id === 1 ? `${kind}.xlsx` : `${kind}_2.xlsx`,
    uploaded_at: U,
    status,
    row_count: passed ? 120 : null,
    preview: passed ? [row] : null,
    warnings: null,
    error_count: passed ? 0 : 1,
    error_codes: passed ? [] : ['ROW_INVALID'],
    ...extra,
  }
}

const BASE = { id: 7, period: PERIOD, period_applied: false }
const kind: Kind = mode === 'dropHourly' ? 'bin_hourly' : 'bin_latest'
const missing = (has: Kind): Kind[] => (['bin_latest', 'bin_hourly'] as Kind[]).filter((one) => one !== has)

/** 결과 관리 화면에서 묶음 GET의 답. 첫 올리기 뒤에는 통과한 파일 1, 답을 못 받은 둘째 올리기 뒤에는 할 일마다 다른 묶음 */
function bundleAnswer(): Answer {
  const firstSent = mode === 'firstError' ? 1 : 2
  if (uploads < firstSent) {
    return { status: 200, body: { ...BASE, status: 'WAITING', missing_kinds: missing(kind), files: [file(1, kind, 'CHECKED')] } }
  }
  const error = { ...BASE, period: null, status: 'ERROR', missing_kinds: missing(kind) }
  if (mode === 'dropLatest') return { status: 200, body: { ...error, files: [file(1, kind, 'DISCARDED'), file(11, kind, 'ERROR')] } }
  if (mode === 'dropHourly') return { status: 200, body: { ...error, files: [file(11, kind, 'ERROR')] } }
  if (mode === 'firstError') return { status: 200, body: { ...error, files: [file(11, kind, 'ERROR')] } }
  // replaced: 새 파일이 통과해 앞 파일을 바꿈
  return { status: 200, body: { ...BASE, status: 'WAITING', missing_kinds: missing(kind), files: [file(1, kind, 'REPLACED'), file(12, kind, 'CHECKED')] } }
}

/** 올리기의 답. 처음 한 번은 받고(firstError는 처음부터) 그다음은 답을 못 받는다(연결 끊김 → RESULT_UNKNOWN). */
function uploadAnswer(): Answer {
  uploads += 1
  if (mode === 'firstError' || uploads >= 2) return 'cut'
  return { status: 201, body: {} }
}

const Q224 = '반영된 결과가 없습니다. 관리자가 결과를 반영하면 볼 수 있습니다.'
const OLD_NO_DATA = '조건에 맞는 데이터가 없습니다'

function chatAnswer(body: { text?: string }): Answer {
  asked.push(body)
  const text = body.text ?? ''
  // 서버가 숫자 질문으로 골랐고 반영된 결과가 하나도 없음(Q-224). 기간 없이 물었으므로 period 없음
  if (text.includes('건수')) return { status: 200, body: { type: 'NO_DATA', text: Q224, period: null } }
  // 옛 결과 없음(반영된 결과는 있으나 기간을 모름): Q-173 실패 문구 그대로
  if (text.includes('수거함')) return { status: 200, body: { type: 'NO_DATA', text: OLD_NO_DATA, period: null } }
  return { status: 200, body: { type: 'ANSWER', text: '뜻 답입니다.' } }
}

function answerFor(method: string, path: string, init: RequestInit): Answer {
  if (path === '/api/auth/me') return { status: 200, body: ME }
  if (path === '/api/periods') return { status: 500, body: { code: 'INTERNAL_ERROR', message: '서버 오류', trace_id: 'p500' } }
  if (method === 'POST' && path === '/api/chatbot/ask') return chatAnswer(JSON.parse(String(init.body)) as { text?: string })
  if (path === '/api/admin/results/current') return { status: 200, body: { items: [] } }
  if (method === 'POST' && path === '/api/admin/results/bundles') return { status: 201, body: { id: 7, status: 'WAITING' } }
  if (method === 'POST' && path === '/api/admin/results/bundles/7/files') return uploadAnswer()
  if (method === 'GET' && path === '/api/admin/results/bundles/7') return bundleAnswer()
  if (method === 'DELETE') return { status: 204 }
  return 'cut'
}

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(errorFix2Page.tsx와 같은 까닭). */
window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') {
    const text = JSON.stringify({ csrf_token: 't1' })
    return { status: 200, blob: async () => ({ text: async () => text }) } as unknown as Response
  }
  sent.push(`${method} ${url.pathname}`)
  const answer = answerFor(method, url.pathname, init)
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}) as typeof fetch

function Shell() {
  return (
    <div className="shell">
      <main className="main wrap">
        <Outlet />
      </main>
    </div>
  )
}
function ChatbotShell() {
  const chat = useChatbot()
  return (
    <>
      <ChatbotOpener chat={chat} />
      <ChatbotPanel chat={chat} />
    </>
  )
}

const root = createRoot(document.getElementById('root')!)
if (mode === 'chat') {
  // 내 정보처럼 기간이 없는 화면이라 챗봇이 기간 목록을 받는다.
  root.render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/me']}>
        <ChatbotShell />
      </MemoryRouter>
    </QueryClientProvider>,
  )
} else {
  const router = createMemoryRouter(
    [{ element: <Shell />, children: [{ path: '/admin/results', element: <ResultsPage /> }] }],
    { initialEntries: ['/admin/results'] },
  )
  root.render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const button = (scope: ParentNode, label: string) =>
  [...scope.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === label)
const slots = () => [...document.querySelectorAll<HTMLFieldSetElement>('fieldset.slot')]
const top = (element: Element) => Math.round(element.getBoundingClientRect().top)
const bottom = (element: Element) => Math.round(element.getBoundingClientRect().bottom)
const idle = () => waitUntil(() => document.querySelector('[role=status]')?.textContent?.includes('중') !== true, 3_000)
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** React가 받는 방법으로 고르기 칸 값을 바꾼다. */
function choose(select: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}
/** 파일 칸에 파일을 넣는다(사람이 고른 것과 같은 change). */
function pick(input: HTMLInputElement, name: string) {
  const data = new DataTransfer()
  data.items.add(new File(['x'], name))
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
}
async function fill(name: string) {
  const slot = slots()[0]!
  const [kindSelect, pinSelect] = [...slot.querySelectorAll('select')]
  if (kindSelect!.value !== kind) {
    choose(kindSelect!, kind)
    await waitFor(() => kindSelect!.value === kind, '종류를 고르지 못함')
  }
  choose(pinSelect!, kind)
  await waitFor(() => pinSelect!.value === kind, 'Pin을 고르지 못함')
  pick(slot.querySelector<HTMLInputElement>('input[type=file]')!, name)
  await waitFor(() => text(slot.querySelector('.file-name')) === name, '고른 파일 이름이 보이지 않음')
}
async function uploadNow() {
  await waitFor(() => button(document, '올리기')?.disabled === false, '올리기 단추가 켜지지 않음')
  button(document, '올리기')!.click()
}

async function runResults(out: Record<string, unknown>) {
  await waitFor(() => sent.includes('POST /api/admin/results/bundles'), '묶음을 만들지 않음')
  const slot = slots()[0]!
  if (mode !== 'firstError') {
    // 먼저 통과한 파일을 올린다.
    await fill(`${kind}.xlsx`)
    await uploadNow()
    await waitFor(() => text(slot.querySelector('.slot-state')).startsWith('검사를 통과한 파일'), '통과한 파일 줄이 없음')
    await idle()
    out.first = { state: text(slot.querySelector('.slot-state')) }
  }
  // 같은 종류를 다시 올리는데 답을 못 받는다.
  await fill(`${kind}_2.xlsx`)
  await uploadNow()
  await waitFor(() => button(slot, '지금 상태 확인') !== undefined, '지금 상태 확인 단추가 없음')
  await idle()
  button(slot, '지금 상태 확인')!.click()
  await waitFor(() => slot.querySelector('.slot-checked') !== null, '확인 결론이 없음')
  await waitFor(() => text(slot.querySelector('.slot-state')).includes(`${kind}_2.xlsx`), '새 파일 줄이 없음')
  await idle()
  const checked = slot.querySelector('.slot-checked')!
  const dropped = slot.querySelector('.slot-checked-dropped')
  out.after = {
    checked: text(checked),
    checkedRole: checked.getAttribute('role'),
    checkedWarn: checked.classList.contains('notice-warn'),
    dropped: dropped ? text(dropped) : null,
    droppedWarn: dropped?.classList.contains('notice-warn') ?? null,
    droppedRole: dropped?.getAttribute('role') ?? null,
    // “올라갔습니다” 바로 아래에 있는지(위치와 문서 순서)
    below: dropped ? top(dropped) >= bottom(checked) - 1 && checked.nextElementSibling === dropped : null,
    // 오류 문구 위의 버렸다는 글(올리기 답이 400일 때의 자리)은 따로 나오지 않는다.
    oldDropped: slot.querySelector('.slot-dropped') !== null,
    unknownWarn: [...document.querySelectorAll('.notice-warn, [role=alert]')].some((one) => text(one).startsWith('저장됐는지 알 수 없습니다')),
    state: text(slot.querySelector('.slot-state')),
    preview: document.querySelector('.preview-card') !== null,
  }
  // 사람이 칸을 바꾸면 “올라갔습니다”와 함께 사라진다.
  pick(slot.querySelector<HTMLInputElement>('input[type=file]')!, `${kind}_3.xlsx`)
  await waitFor(() => slot.querySelector('.slot-checked') === null, '확인 결론이 남음')
  out.afterEdit = { dropped: slot.querySelector('.slot-checked-dropped') !== null }
  out.sent = [...sent]
}

async function runChat(out: Record<string, unknown>) {
  await waitFor(() => document.querySelector('.chatbot-open') !== null, '챗봇 단추가 없음')
  document.querySelector<HTMLButtonElement>('.chatbot-open')!.click()
  const chatWindow = () => document.querySelector<HTMLElement>('.chatbot-window')
  await waitFor(() => chatWindow() !== null, '창이 열리지 않음')
  await waitFor(() => sent.includes('GET /api/periods'), '기간 목록을 묻지 않음')
  await wait(100)
  const bots = () => [...chatWindow()!.querySelectorAll<HTMLElement>('.chatbot-lines > .chat-bot')]
  const busy = () => chatWindow()?.querySelector('.chatbot-form button:disabled') != null
  async function typeAndSend(value: string) {
    const count = bots().length
    const input = document.querySelector<HTMLInputElement>('#chatbot-text')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await wait(50)
    input.form!.requestSubmit()
    await waitFor(() => bots().length > count && !busy() && chatWindow()!.querySelector('.typing-bubble') === null, '답이 오지 않음')
    const bubble = bots().at(-1)!.querySelector<HTMLElement>('.bubble')!
    return {
      lead: text(bubble.querySelector('p')),
      warn: bubble.classList.contains('bubble-warn'),
      alert: bubble.getAttribute('role') === 'alert',
      subs: [...bubble.querySelectorAll('.cell-sub')].map(text),
      buttons: [...bubble.querySelectorAll('button')].map(text),
    }
  }
  out.q224 = await typeAndSend('초과 건수 몇 건?')
  out.old = await typeAndSend('초과 수거함 몇 개야?')
  out.asked = [...asked]
  out.periodsAsked = sent.filter((one) => one === 'GET /api/periods').length
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'chat') await runChat(out)
    else await runResults(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
