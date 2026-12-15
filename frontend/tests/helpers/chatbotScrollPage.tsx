// 챗봇 대화창이 새 말이 올 때 굴리는 위치의 시험용 화면(tests/chatbotScroll.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe 여럿에서 연다).
// 설계 5.3절 챗봇 대화창(2026-12-08 사용자 결정): 새 답이 오면 내 질문이 대화 칸 위쪽에 오게 굴린다.
//   답이 짧으면 맨 아래까지 다 보이고, 길면 답의 첫 줄부터 보이며 아래는 굴려 본다.
// 실제 챗봇 조각과 styles.css를 넣고, 차례로 물으며 대화 칸(.chatbot-lines) 안에 무엇이 보이는지 적는다.
//   처음(인사만) / 숫자 질문 단추(짧은 답) / 모르는 질문(“이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:”와 질문 단추 11개, 긴 답)과 답을 기다리는 동안 /
//   다시 숫자 질문 단추(짧은 답) / 조회 실패와 다시 시도
// 주소의 # 뒤 글자(#<기다릴 ms>)만큼 쉬었다 시작한다. 서버는 부르지 않는다. 아래 흉내 fetch가 질문 번호와 글 낱말로 답을 고른다.
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { ChatbotOpener, ChatbotPanel, useChatbot } from '../../src/components/Chatbot.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import '../../src/styles.css'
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

queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', in_nav: true, actions: ['READ'] },
    { code: 'CHATBOT', name: '챗봇', path: null, area: 'USER', in_nav: false, actions: ['READ'] },
  ],
  first_path: '/dashboard',
})
queryClient.setQueryData(['chatbot', 'questions'], QUESTIONS)

const ASK_DELAY = 150
let failedOnce = false

/** 답. client.ts가 쓰는 status·blob().text()만 가진 것을 준다(chatbotWindowPage.tsx와 같은 까닭). */
function reply(body: unknown, status = 200) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  if (url.pathname === '/api/auth/csrf') return reply({ csrf_token: 't1' })
  if (url.pathname === '/api/chatbot/ask') {
    await new Promise((done) => setTimeout(done, ASK_DELAY))
    const body = JSON.parse(String(init.body)) as { question_id?: string; text?: string }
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
    if (text.includes('수거함 초과')) return reply({ type: 'UNKNOWN', text: '이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:', questions: QUESTIONS })
    // 처음 한 번은 서버 오류(500), 다시 시도하면 답한다.
    if (text.includes('실패')) {
      if (!failedOnce) {
        failedOnce = true
        return reply({ code: 'INTERNAL_ERROR', message: '서버 안의 글', trace_id: 'trace-500' }, 500)
      }
      return reply({ type: 'ANSWER', text: '다시 물어 받은 답입니다.' })
    }
    return reply({ type: 'ANSWER', text: '시험 답입니다.' })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

function ChatbotShell() {
  const chat = useChatbot()
  return (
    <>
      <div style={{ height: 1400 }}>본문</div>
      <ChatbotOpener chat={chat} />
      <ChatbotPanel chat={chat} />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard?period=2026-11-30%2000%3A00%3A00']}>
        <ChatbotShell />
      </MemoryRouter>
    </QueryClientProvider>
  </StrictMode>,
)

const wait = (ms = 50) => new Promise((done) => setTimeout(done, ms))
const chatWindow = () => document.querySelector<HTMLElement>('.chatbot-window')
const lines = () => chatWindow()!.querySelector<HTMLElement>('.chatbot-lines')!
const bots = () => [...lines().querySelectorAll<HTMLElement>(':scope > .chat-bot')]
const mine = () => [...lines().querySelectorAll<HTMLElement>(':scope > .chat-me')]
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const busyNow = () => chatWindow()?.querySelector('.chatbot-form button:disabled') != null

/** 요소가 대화 칸 안에 다 보이는지(위·아래 끝이 칸 안) */
function inside(element: Element | null | undefined): boolean {
  if (!element) return false
  const box = lines().getBoundingClientRect()
  const one = element.getBoundingClientRect()
  return one.top >= box.top - 0.5 && one.bottom <= box.bottom + 0.5
}

/** 지금 대화 칸의 굴림 상태와 보이는 것 */
function view() {
  const box = lines()
  const lastMine = mine().at(-1)
  const lastBot = bots().at(-1)!.querySelector<HTMLElement>('.bubble')!
  const maxScroll = box.scrollHeight - box.clientHeight
  return {
    scrollTop: Math.round(box.scrollTop),
    maxScroll,
    atBottom: maxScroll - box.scrollTop <= 1,
    // 내용이 칸보다 긴지
    overflows: maxScroll > 1,
    mine: text(lastMine),
    mineShown: inside(lastMine),
    // 내 마지막 질문 말풍선 위 끝이 대화 칸 위 끝에서 얼마나 아래인지(px)
    mineOffset: lastMine ? Math.round(lastMine.getBoundingClientRect().top - box.getBoundingClientRect().top) : null,
    // 내 마지막 질문부터 끝까지가 대화 칸보다 긴지(길면 내 질문이 위쪽에 오고 아래는 굴려 봄)
    tallerThanBox: lastMine ? box.scrollHeight - (lastMine.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop) > box.clientHeight : false,
    // 마지막 챗봇 말풍선의 첫 글과 맨 아래
    lead: text(lastBot.querySelector('p')),
    leadShown: inside(lastBot.querySelector('p')),
    lastBotBottomShown: lastBot.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 0.5,
    typing: lines().querySelector('.typing-bubble') !== null,
    typingShown: inside(lines().querySelector('.typing-bubble')),
    buttons: lastBot.querySelectorAll('button').length,
  }
}

async function waitAnswer() {
  await waitFor(() => !busyNow() && lines().querySelector('.typing-bubble') === null, '답이 오지 않음', 5_000)
  await wait(30)
}

/** 질문 칸에 글을 넣고 보낸다. 답을 기다리는 동안의 모습을 돌려준다. */
async function typeAndSend(value: string) {
  const input = document.querySelector<HTMLInputElement>('#chatbot-text')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await wait()
  input.form!.requestSubmit()
  await waitFor(() => lines().querySelector('.typing-bubble') !== null, '“…”이 나오지 않음', 5_000)
  const busy = view()
  await waitAnswer()
  return busy
}

/** 마지막 챗봇 말풍선의 질문 단추를 누른다. */
async function pressAnswerButton(label: string) {
  const button = [...bots().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === label)
  if (!button) throw new Error(`단추 없음: ${label}`)
  button.click()
  await waitFor(() => lines().querySelector('.typing-bubble') !== null, '“…”이 나오지 않음', 5_000)
  await waitAnswer()
}

async function run(out: Record<string, unknown>) {
  await waitFor(() => document.querySelector('.chatbot-open') !== null, '챗봇 단추가 없음')
  document.querySelector<HTMLButtonElement>('.chatbot-open')!.click()
  await waitFor(() => chatWindow() !== null, '창이 열리지 않음', 5_000)
  await wait()
  out.windowHeight = Math.round(chatWindow()!.getBoundingClientRect().height)
  out.linesHeight = Math.round(lines().clientHeight)

  // 처음: 인사 말풍선만. 인사 첫 글이 보인다.
  out.start = view()

  // 숫자 질문 단추(짧은 답): 자주 묻는 질문 목록을 펴서 누른다.
  chatWindow()!.querySelector<HTMLButtonElement>('.faq-toggle')!.click()
  await wait()
  const chip = [...chatWindow()!.querySelectorAll<HTMLButtonElement>('#chatbot-faq button')].find((one) => text(one) === '초과 비율은 몇 %인가요?')!
  chip.click()
  await waitFor(() => lines().querySelector('.typing-bubble') !== null, '“…”이 나오지 않음', 5_000)
  await waitAnswer()
  out.number = view()

  // 모르는 질문(긴 답): 답을 기다리는 동안과 답이 온 뒤
  out.unknownBusy = await typeAndSend('무슨 수거함 초과야')
  out.unknown = view()

  // 긴 답 뒤에 다시 짧은 답(모르는 질문 답의 단추로 물음)
  await pressAnswerButton('초과 비율은 몇 %인가요?')
  out.numberAgain = view()

  // 조회 실패(짧은 경고 말풍선)와 다시 시도(내 말을 다시 적지 않음)
  out.failedBusy = await typeAndSend('실패')
  out.failed = view()
  const retry = [...bots().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === '다시 시도')
  if (!retry) throw new Error('다시 시도 단추 없음')
  retry.click()
  await waitFor(() => lines().querySelector('.typing-bubble') !== null, '“…”이 나오지 않음', 5_000)
  await waitAnswer()
  out.retried = view()
}

async function main() {
  await wait(Number(location.hash.slice(1)) || 300)
  const out: Record<string, unknown> = { width: innerWidth, height: innerHeight }
  try {
    await run(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void main()
