// 챗봇 대화창 동작 시험용 화면(tests/chatbotWindow.test.ts가 vite로 묶어 헤드리스 Chrome에서 연다).
// 2026-12-08 새 디자인 2(설계 5.2절 챗봇, 5.3절 챗봇 대화창)의 동작을 차례로 해 보고 화면에 보인 것을 적는다.
//   처음엔 인사 말풍선만 / “자주 묻는 질문”으로 질문 11개(뜻 5·필터 3·숫자 3)를 펴고 접음 / 질문 단추로 물으면 내 말·“…”·답, 목록이 접힘 /
//   숫자 답의 값·단위·기간 / 모르는 질문·결과 없음·조회 실패(다시 시도)·403 말풍선 / Esc·닫기와 포커스 / 닫았다 열면 인사만 /
//   실제 화면 틀(src/auth/Layout.tsx)에서 관리자 화면에는 챗봇 단추가 없고 사용자 화면에는 있음.
// 서버는 부르지 않는다. 아래 흉내 fetch가 질문 번호와 글 낱말로 답을 고른다.
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, MemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { ChatbotOpener, ChatbotPanel, useChatbot } from '../../src/components/Chatbot.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { waitFor } from './waitFor.ts'

/** 서버의 질문 11개(backend/app/services/chatbot.py QUESTIONS와 같은 번호·묶음·글) */
const QUESTIONS = [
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
]

const userMe = {
  user: { id: 1, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', in_nav: true, actions: ['READ'] },
    { code: 'CHATBOT', name: '챗봇', path: null, area: 'USER', in_nav: false, actions: ['READ'] },
  ],
  first_path: '/dashboard',
}
/** 챗봇 권한이 있는 최고관리자(NFR-13: 챗봇은 모든 회원). 관리자 화면에서는 단추가 없어야 한다. */
const adminMe = {
  user: { id: 2, login_id: 'test_super', display_name: '시험 관리자', role: 'SUPER' },
  menus: [
    ...userMe.menus,
    { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ['READ'] },
  ],
  first_path: '/dashboard',
}
let me: typeof userMe = userMe
queryClient.setQueryData(['me'], me)
queryClient.setQueryData(['chatbot', 'questions'], QUESTIONS)

const ASK_DELAY = 150
/** 받은 질문 본문(마지막 것) */
const asked: unknown[] = []
let failedOnce = false

/** 답. client.ts가 쓰는 status·blob().text()만 가진 것을 준다(chatbotKeysPage.tsx와 같은 까닭). */
function reply(body: unknown, status = 200) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  if (url.pathname === '/api/auth/csrf') return reply({ csrf_token: 't1' })
  if (url.pathname === '/api/auth/me') return reply(me)
  if (url.pathname === '/api/chatbot/ask') {
    await new Promise((done) => setTimeout(done, ASK_DELAY))
    const body = JSON.parse(String(init.body)) as { question_id?: string; text?: string; period_start?: string }
    asked.push(body)
    const text = body.text ?? ''
    if (body.question_id === 'NUMBER_OVER_RATE') {
      return reply({
        type: 'ANSWER',
        text: '초과 비율입니다.',
        value: '17.3578',
        unit: '%',
        period: { start: '2026-11-30 00:00:00', end: '2026-11-30 12:00:00' },
      })
    }
    if (body.question_id) return reply({ type: 'ANSWER', text: `${body.question_id} 답입니다.` })
    if (text.includes('모름')) return reply({ type: 'UNKNOWN', text: '이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:', questions: QUESTIONS })
    if (text.includes('없음')) return reply({ type: 'NO_DATA', text: '조건에 맞는 데이터가 없습니다' })
    // 처음 한 번은 서버 오류(500), 다시 시도하면 답한다.
    if (text.includes('실패')) {
      if (!failedOnce) {
        failedOnce = true
        return reply({ code: 'INTERNAL_ERROR', message: '서버 안의 글', trace_id: 'trace-500' }, 500)
      }
      return reply({ type: 'ANSWER', text: '다시 물어 받은 답입니다.' })
    }
    if (text.includes('권한')) return reply({ code: 'FORBIDDEN', message: '권한이 없습니다', trace_id: 'trace-403' }, 403)
    return reply({ type: 'ANSWER', text: '시험 답입니다.' })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

function ChatbotShell() {
  const chat = useChatbot()
  return (
    <>
      <ChatbotOpener chat={chat} />
      <ChatbotPanel chat={chat} />
    </>
  )
}

let root: Root = createRoot(document.getElementById('root')!)
root.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard?period=2026-11-30%2000%3A00%3A00']}>
        <ChatbotShell />
      </MemoryRouter>
    </QueryClientProvider>
  </StrictMode>,
)

const wait = (ms = 50) => new Promise((done) => setTimeout(done, ms))
const opener = () => document.querySelector<HTMLButtonElement>('.chatbot-open')
const chatWindow = () => document.querySelector<HTMLElement>('.chatbot-window')
const faq = () => chatWindow()?.querySelector<HTMLElement>('#chatbot-faq') ?? null
const faqToggle = () => chatWindow()?.querySelector<HTMLButtonElement>('.faq-toggle') ?? null
const lines = () => chatWindow()!.querySelector<HTMLElement>('.chatbot-lines')!
const bots = () => [...lines().querySelectorAll<HTMLElement>(':scope > .chat-bot')]
const mine = () => [...lines().querySelectorAll<HTMLElement>(':scope > .chat-me')]
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const busyNow = () => chatWindow()?.querySelector('.chatbot-form button:disabled') != null

/** 지금 대화창 모습: 말풍선 수, 목록이 접혔는지, “…”가 있는지 */
function snapshot() {
  return {
    bots: bots().length,
    mine: mine().map(text),
    faqHidden: faq()?.hidden ?? null,
    faqExpanded: faqToggle()?.getAttribute('aria-expanded') ?? null,
    typing: lines().querySelector('.typing-bubble') !== null,
    typingText: text(lines().querySelector('.typing-bubble .typing')),
  }
}

/** 마지막 챗봇 말풍선 */
function lastBot() {
  const bubble = bots().at(-1)!.querySelector<HTMLElement>('.bubble')!
  return {
    text: text(bubble),
    // 말풍선 첫 글(서버가 준 글). 화면이 뒤에 쌍점·마침표를 더 붙이지 않는지 본다.
    lead: text(bubble.querySelector('p')),
    alert: bubble.getAttribute('role') === 'alert',
    warn: bubble.classList.contains('bubble-warn'),
    value: text(bubble.querySelector('.answer-box .chat-value')),
    period: text(bubble.querySelector('.answer-box .cell-sub')),
    buttons: [...bubble.querySelectorAll('button')].map(text),
  }
}

async function open() {
  const button = opener()!
  button.focus()
  button.click()
  await waitFor(() => chatWindow() !== null && faqToggle() !== null, '창이 열리지 않음', 5_000)
}

async function waitAnswer() {
  await waitFor(() => !busyNow() && lines().querySelector('.typing-bubble') === null, '답이 오지 않음', 5_000)
}

/** 질문 칸에 글을 넣고 보낸다. */
async function typeAndSend(value: string) {
  const input = document.querySelector<HTMLInputElement>('#chatbot-text')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await wait()
  input.form!.requestSubmit()
  await wait(20)
  await waitAnswer()
}

function press(key: string) {
  const target = document.activeElement ?? document.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

const steps: Record<string, unknown> = {}

async function run() {
  await waitFor(() => opener() !== null, '챗봇 단추가 없음', 5_000)
  steps.openerName = opener()!.getAttribute('aria-label')
  await open()

  // 처음: 인사 말풍선만, 질문 목록은 숨음
  steps.first = { ...snapshot(), greeting: text(bots()[0]) }

  // “자주 묻는 질문”을 누르면 11개가 뜻·필터·숫자 묶음으로
  faqToggle()!.click()
  await wait()
  steps.faqOpened = {
    ...snapshot(),
    groups: [...faq()!.querySelectorAll('.chatbot-group')].map((group) => ({
      name: text(group.querySelector('h3')),
      count: group.querySelectorAll('button').length,
    })),
    shown: [...faq()!.querySelectorAll('button')].filter((one) => one.getClientRects().length > 0).length,
  }
  // 다시 누르면 접힘
  faqToggle()!.click()
  await wait()
  steps.faqClosed = { ...snapshot(), shown: [...faq()!.querySelectorAll('button')].filter((one) => one.getClientRects().length > 0).length }

  // 숫자 질문 단추를 누르면: 내 말풍선, “…”, 목록이 접힘 → 답(값·단위·기준 기간)
  faqToggle()!.click()
  await wait()
  const number = [...faq()!.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === '초과 비율은 몇 %인가요?')!
  number.click()
  await wait(30)
  steps.numberBusy = snapshot()
  await waitAnswer()
  steps.numberAnswer = { ...snapshot(), bot: lastBot(), body: asked.at(-1) }

  // 뜻 질문도 같은 차례(목록을 다시 펴서 누름)
  faqToggle()!.click()
  await wait()
  ;[...faq()!.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === '미확인은 무슨 뜻인가요?')!.click()
  await wait(30)
  await waitAnswer()
  steps.meaningAnswer = { ...snapshot(), bot: lastBot() }

  // 모르는 질문: “이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:”(요구사항 6절)와 질문 11개 단추
  await typeAndSend('모름')
  steps.unknown = { ...snapshot(), bot: lastBot() }

  // 결과 없음: 요구사항 6절 문구와 지금 조건
  await typeAndSend('없음')
  steps.noData = lastBot()

  // 조회 실패(500): “데이터를 불러오지 못했습니다”, 추적 ID, 다시 시도. 다시 시도하면 내 말을 다시 적지 않고 답을 받는다.
  await typeAndSend('실패')
  steps.failed = { ...lastBot(), mine: mine().length }
  const retry = [...bots().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === '다시 시도')!
  retry.click()
  await wait(30)
  await waitAnswer()
  steps.retried = { ...lastBot(), mine: mine().length }

  // 403: 문구만, 다시 시도 없음
  await typeAndSend('권한')
  steps.forbidden = lastBot()

  // Esc로 닫으면 포커스가 둥근 단추로
  chatWindow()!.querySelector<HTMLElement>('#chatbot-title')!.focus()
  press('Escape')
  await wait()
  steps.afterEsc = { open: chatWindow() !== null, focusOpener: document.activeElement === opener(), expanded: opener()!.getAttribute('aria-expanded') }

  // 닫았다 열면 대화가 지워져 인사만, 목록은 접힘
  await open()
  steps.reopened = snapshot()

  // “닫기”로 닫아도 포커스가 둥근 단추로
  const close = [...chatWindow()!.querySelectorAll('button')].find((button) => text(button) === '닫기')!
  close.focus()
  close.click()
  await wait()
  steps.afterClose = { open: chatWindow() !== null, focusOpener: document.activeElement === opener() }

  // 실제 화면 틀: 관리자 화면에는 챗봇 단추가 없고, 같은 사람이 사용자 화면으로 가면 있다(설계 5.2절, 기획서 160줄).
  root.unmount()
  me = adminMe
  queryClient.setQueryData(['me'], me)
  const routes = [
    {
      element: <Layout />,
      children: [
        { path: '/dashboard', element: <p id="body-user">사용자 본문</p>, handle: { menu: 'DASHBOARD' } satisfies RouteHandle },
        { path: '/admin/members', element: <p id="body-admin">관리자 본문</p>, handle: { menu: 'MEMBERS', area: 'ADMIN' } satisfies RouteHandle },
      ],
    },
  ]
  const router = createMemoryRouter(routes, { initialEntries: ['/admin/members'] })
  root = createRoot(document.getElementById('root')!)
  root.render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await waitFor(() => document.getElementById('body-admin') !== null, '관리자 화면이 그려지지 않음', 5_000)
  await wait(100)
  steps.admin = { shellAdmin: document.querySelector('.shell-admin') !== null, opener: document.querySelectorAll('.chatbot-open').length }
  await router.navigate('/dashboard')
  await waitFor(() => document.getElementById('body-user') !== null, '사용자 화면이 그려지지 않음', 5_000)
  await wait(100)
  steps.user = { shellAdmin: document.querySelector('.shell-admin') !== null, opener: document.querySelectorAll('.chatbot-open').length }

  document.body.setAttribute('data-out', JSON.stringify(steps))
}

run().catch((error) => document.body.setAttribute('data-out', JSON.stringify({ ...steps, error: String(error) })))
