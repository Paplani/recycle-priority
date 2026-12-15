// 챗봇 창 키보드 시험용 화면(tests/chatbotKeys.test.ts가 vite로 묶어 헤드리스 Chrome에서 연다).
// 실제 챗봇 조각(단추와 칸)을 그리고, 열기·Esc·닫기를 차례로 해 보며 포커스가 어디 있는지 적는다(NFR-08).
// 서버는 부르지 않는다: 로그인 정보와 질문 목록은 미리 넣어 두고, 주소에 기간이 있어 기간 목록도 부르지 않는다.
// 묻기(/api/chatbot/ask)와 CSRF 토큰은 아래 흉내 fetch가 조금 늦게 답한다(묻는 중의 포커스도 보려고).
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { ChatbotOpener, ChatbotPanel, useChatbot } from '../../src/components/Chatbot.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { waitFor } from './waitFor.ts'

queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [{ code: 'CHATBOT', name: '챗봇', path: '/chatbot', area: 'USER', in_nav: false, actions: ['READ'] }],
  first_path: '/dashboard',
})
queryClient.setQueryData(['chatbot', 'questions'], [
  { id: 'N1', text: '초과 비율은?', kind: 'NUMBER' },
  { id: 'M1', text: '초과는 무슨 뜻인가요?', kind: 'MEANING' },
])

const ASK_DELAY = 150
// 글에 “모름”이 들어 있으면 모르는 질문(UNKNOWN)으로 답하고 질문 목록을 준다.
/**
 * 답. 진짜 Response는 본문을 다른 스레드에서 읽어, Chrome의 가상 시간(--virtual-time-budget)이 그보다 먼저 흘러
 * 기다림이 끝나 버린다(시험이 가끔 실패함). 그래서 client.ts가 쓰는 status·blob().text()만 가진 것을 준다.
 */
function reply(body: unknown) {
  const text = JSON.stringify(body)
  return { status: 200, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  if (url.pathname === '/api/auth/csrf') return reply({ csrf_token: 't1' })
  if (url.pathname === '/api/chatbot/ask') {
    await new Promise((done) => setTimeout(done, ASK_DELAY))
    const body = JSON.parse(String(init.body)) as { text?: string }
    return reply(
      body.text?.includes('모름')
        ? { type: 'UNKNOWN', text: '이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:', questions: [{ id: 'M1', text: '초과는 무슨 뜻인가요?', kind: 'MEANING' }] }
        : { type: 'ANSWER', text: '시험 답입니다.' },
    )
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** 화면 틀(src/auth/Layout.tsx)처럼 오른쪽 아래 둥근 “챗봇” 단추와 본문 위에 뜨는 대화창을 따로 그린다. */
function ChatbotShell() {
  const chat = useChatbot()
  return (
    <>
      <button type="button" id="before">앞 단추</button>
      <ChatbotOpener chat={chat} />
      <ChatbotPanel chat={chat} />
    </>
  )
}

const root = document.getElementById('root')!
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard?period=2026-11-30%2000%3A00%3A00']}>
        <ChatbotShell />
      </MemoryRouter>
    </QueryClientProvider>
  </StrictMode>,
)

const wait = () => new Promise((done) => setTimeout(done, 50))
const opener = () => document.querySelector<HTMLButtonElement>('.chatbot-open')
const chatWindow = () => document.querySelector<HTMLElement>('.chatbot-window')

/** 지금 포커스가 있는 곳: 창 제목, “자주 묻는 질문” 단추(FAQ), 창 안(다른 것), 챗봇 단추, 그 밖 */
function where(): string {
  const active = document.activeElement
  if (active?.id === 'chatbot-title') return 'title'
  if (active?.classList.contains('faq-toggle')) return 'window:FAQ'
  if (active && chatWindow()?.contains(active)) return `window:${active.tagName}`
  if (active && active === opener()) return 'opener'
  return active ? active.tagName : 'none'
}

function press(key: string, composing = false) {
  const target = document.activeElement ?? document.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, isComposing: composing }))
}

/** 창이 열려 있으면 “닫기”로 닫는다(앞 단계가 창을 열어 둔 채 끝났을 때). */
function closeByButton() {
  const close = [...(chatWindow()?.querySelectorAll('button') ?? [])].find((button) => button.textContent === '닫기')
  close?.click()
}

/** 키보드로 “챗봇” 단추를 누른 것과 같다(포커스한 뒤 누름). */
async function openByKeys() {
  const button = opener()!
  button.focus()
  button.click()
  await wait()
}

// 도중에 멈추면 그때까지 적은 것과 오류를 함께 남긴다.
const steps: Record<string, unknown> = {}

async function run() {
  await wait()
  // Chrome이 바쁘면 50ms 안에 그려지지 않는다. 챗봇 단추가 나타날 때까지 기다린다(5초까지). 포커스는 옮기지 않는다.
  await waitFor(() => opener() !== null, '챗봇 단추가 없음', 5_000)
  steps.firstFocus = where()
  steps.hasOpener = opener() !== null
  await openByKeys()
  steps.afterOpen = where()
  steps.open = chatWindow() !== null
  press('Escape')
  await wait()
  steps.afterEsc = { open: chatWindow() !== null, focus: where() }

  await openByKeys()
  document.querySelector<HTMLInputElement>('#chatbot-text')!.focus()
  press('Escape', true)
  await wait()
  steps.afterComposingEsc = { open: chatWindow() !== null, focus: where() }
  press('Escape')
  await wait()
  steps.afterEscInInput = { open: chatWindow() !== null, focus: where() }

  await openByKeys()
  const close = [...chatWindow()!.querySelectorAll('button')].find((button) => button.textContent === '닫기')!
  close.focus()
  close.click()
  await wait()
  steps.afterClose = { open: chatWindow() !== null, focus: where() }

  // 창 밖(앞 단추)에서 누른 Esc는 창을 닫지 않는다(모달이 아님).
  await openByKeys()
  document.getElementById('before')!.focus()
  press('Escape')
  await wait()
  steps.escOutside = { open: chatWindow() !== null }

  // 질문 목록의 질문 단추로 묻기(7단계 재확인 qa 실패 1): 목록이 접혀도 포커스가 창 안에 남고, Esc로 닫힌다.
  // 질문 목록은 처음에 접혀 있어 “자주 묻는 질문” 단추로 먼저 편다(설계 5.3절 챗봇 대화창).
  closeByButton()
  await wait()
  await openByKeys()
  await openFaq()
  steps.questionButton = await askBy(() => questionButtons()[0])
  press('Escape')
  await wait()
  steps.afterQuestionEsc = { open: chatWindow() !== null, focus: where() }

  // 글 질문을 보내기 단추로: 묻는 동안 단추가 꺼져도 포커스가 창 안에 남는다.
  await openByKeys()
  await typeText('초과')
  // 보내기는 둥근 화살표 단추(이름 “보내기”)
  steps.askButton = await askBy(() => chatWindow()!.querySelector<HTMLButtonElement>('.chatbot-form button[aria-label="보내기"]')!)
  press('Escape')
  await wait()
  steps.afterAskButtonEsc = { open: chatWindow() !== null, focus: where() }

  // 글 질문을 질문 칸에서 Enter로: 포커스는 질문 칸에 그대로.
  await openByKeys()
  await typeText('초과')
  const input = document.querySelector<HTMLInputElement>('#chatbot-text')!
  // Q-193: 질문 칸은 200자에서 더 써지지 않는다.
  steps.maxLength = input.maxLength
  input.focus()
  input.form!.requestSubmit()
  steps.enterBusy = where()
  await waitAnswer()
  steps.enterAfter = where()
  press('Escape')
  await wait()
  steps.afterEnterEsc = { open: chatWindow() !== null, focus: where() }

  // 물은 뒤에도 사용자가 질문 목록을 다시 펼 수 있고, 펼친 목록의 단추로 또 물으면 목록이 다시 접히고 포커스는 창 안에 남는다.
  await openByKeys()
  await openFaq()
  await askBy(() => questionButtons()[0])
  faqToggle()!.click()
  await wait()
  steps.reopen = { faqOpen: faqOpen(), buttonsShown: questionButtons().filter((one) => one.getClientRects().length > 0).length }
  steps.reopenedQuestion = await askBy(() => questionButtons()[1])
  steps.reopenedStillOpen = faqOpen()

  // 모르는 질문의 답에 붙은 질문 단추로 묻기
  await typeText('모름')
  const input2 = document.querySelector<HTMLInputElement>('#chatbot-text')!
  input2.focus()
  input2.form!.requestSubmit()
  await waitAnswer()
  steps.unknownQuestion = await askBy(() => [...chatWindow()!.querySelectorAll<HTMLButtonElement>('.chatbot-lines .chat-bot button')].at(-1)!)
  press('Escape')
  await wait()
  steps.afterUnknownEsc = { open: chatWindow() !== null, focus: where() }

  document.body.setAttribute('data-out', JSON.stringify(steps))
}

/** “자주 묻는 질문” 목록과 그 여닫는 단추 */
const faq = () => chatWindow()?.querySelector<HTMLElement>('#chatbot-faq') ?? null
const faqToggle = () => chatWindow()?.querySelector<HTMLButtonElement>('.faq-toggle') ?? null
const faqOpen = () => (faq() ? !faq()!.hidden : null)
const questionButtons = () => [...(faq()?.querySelectorAll<HTMLButtonElement>('button') ?? [])]

/** “자주 묻는 질문”을 눌러 질문 목록을 펴고 단추가 보일 때까지 기다린다. */
async function openFaq() {
  if (!faqOpen()) faqToggle()!.click()
  await waitFor(() => questionButtons().some((one) => one.getClientRects().length > 0), '질문 목록이 펴지지 않음', 5_000)
}

/** React가 다루는 질문 칸에 글을 넣는다. */
async function typeText(value: string) {
  const input = document.querySelector<HTMLInputElement>('#chatbot-text')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  return wait()
}

/** 답이 들어와 묻는 중 표시가 사라질 때까지 기다린다. */
async function waitAnswer() {
  for (let left = 40; left > 0; left -= 1) {
    await wait()
    if (!chatWindow()?.querySelector('.chatbot-form button:disabled')) return
  }
  throw new Error(`답이 오지 않음: ${chatWindow()?.querySelector('.chatbot-lines')?.textContent ?? '창 없음'}`)
}

/** 단추에 포커스를 두고 눌러 묻는다. 묻는 중과 답이 온 뒤의 포커스를 적는다. */
async function askBy(pick: () => HTMLButtonElement) {
  const button = pick()
  button.focus()
  const before = where()
  button.click()
  await new Promise((done) => setTimeout(done, 30))
  const busy = where()
  await waitAnswer()
  return { before, busy, after: where(), faqOpen: faqOpen() }
}

run().catch((error) => document.body.setAttribute('data-out', JSON.stringify({ ...steps, error: String(error) })))
