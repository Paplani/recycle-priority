// 새 디자인 2 실제 앱 점검 낮음 L-1·L-2·L-3·L-5 고침의 화면 시험용 화면(tests/appCheckLow.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe 여럿에서 연다).
// 주소의 # 뒤 글자(#<할 일>:<기다릴 ms>)로 할 일을 고른다. 실제 조각과 styles.css를 화면 틀(shell·topbar·main.wrap)에 넣고 잰다.
//   chat:   둥근 단추에 포커스를 두고 눌러 챗봇을 연 뒤, 창 제목의 포커스 테두리가 바로 밑 조건 줄과 겹치는지(L-1),
//           “자주 묻는 질문”을 펴면 질문 11개(뜻 5·필터 3·숫자 3)가 목록 칸 안에서 굴리지 않고 다 보이는지와 질문 단추 크기(L-5)를 적는다.
//   list:   목록 조건 줄(src/pages/bins/ListForm.tsx)의 시작 시각 칸이 고른 값 “2026-11-30 00:00:00”을 다 보일 너비인지(L-2),
//           조건 줄과 페이지가 옆으로 넓어지지 않는지를 적는다.
//           구역 칸이 고른 “이름 ID”(운정1동 행정복지센터 PZ005)를 다 보일 너비인지도 적는다(사용자 입장 QA P-32).
//   scroll: 긴 본문을 끝까지 굴렸을 때 마지막 내용이 떠 있는 챗봇 단추보다 위에 나오는지(L-3)를 적는다.
// 서버는 부르지 않는다.
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { ChatbotOpener, ChatbotPanel, useChatbot } from '../../src/components/Chatbot.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import type { ListFilter } from '../../src/lib/bins.ts'
import { ListForm } from '../../src/pages/bins/ListForm.tsx'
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
  menus: [{ code: 'CHATBOT', name: '챗봇', path: null, area: 'USER', in_nav: false, actions: ['READ'] }],
  first_path: '/dashboard',
})
queryClient.setQueryData(['chatbot', 'questions'], QUESTIONS)

function reply(body: unknown) {
  const text = JSON.stringify(body)
  return { status: 200, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input))
  if (url.pathname === '/api/auth/csrf') return reply({ csrf_token: 't1' })
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** 화면 틀(src/auth/Layout.tsx)과 같은 배치: 위쪽 띠, 가로 메뉴 줄, 가운데 본문, 오른쪽 아래 둥근 단추와 떠 있는 창 */
function Shell({ children }: { children: ReactNode }) {
  const chat = useChatbot()
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-row wrap">위쪽 띠</div>
        <div className="menu-row">
          <div className="wrap">
            <nav className="menubar" aria-label="메뉴">
              <a href="#menu" aria-current="page">
                목록
              </a>
            </nav>
          </div>
        </div>
      </header>
      <main className="main wrap">{children}</main>
      <ChatbotOpener chat={chat} />
      <ChatbotPanel chat={chat} />
    </div>
  )
}

const PERIODS = ['2026-11-30 12:00:00', '2026-11-30 00:00:00', '2026-11-29 00:00:00', '2026-11-28 00:00:00'].map((start) => ({
  start,
  end: start,
  uploaded_at: '2026-12-01 09:00:00',
}))
const ZONES = [
  { zone_id: 'Z01', zone_name: '가상 중앙구역' },
  { zone_id: 'Z02', zone_name: '가상 북부 주거구역' },
  { zone_id: 'PZ005', zone_name: '운정1동 행정복지센터' },
]

/** 목록 화면(ListView.tsx)의 조건 줄과 같은 자리: .split-list > .split-side > ListForm */
function ListPart() {
  const [draft, setDraft] = useState<ListFilter>({
    period: '2026-11-30 00:00:00',
    q: '',
    zone: 'PZ005',
    type: '',
    state: '',
    sort: '',
    order: '',
    page: '',
  })
  return (
    <div className="split split-list">
      <div className="split-side">
        <ListForm draft={draft} applied={draft} periods={PERIODS} zones={ZONES} error={null} onChange={setDraft} onSearch={() => {}} onQuick={() => {}} />
      </div>
      <div className="split-main" id="list-main">
        <div className="table-wrap table-fit card">
          <table>
            <tbody>
              <tr>
                <td>표</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/** 화면보다 긴 본문. 맨 끝에 표의 마지막 줄 같은 글이 있다. */
function LongPart() {
  return (
    <>
      <div style={{ height: 1600 }}>본문</div>
      <div className="card">
        <p id="last-line">마지막 줄 ▲ 초과</p>
      </div>
    </>
  )
}

const [mode = '', delay = '300'] = location.hash.slice(1).split(':')
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/bins?period=2026-11-30%2000%3A00%3A00']}>
        <Shell>{mode === 'list' ? <ListPart /> : mode === 'scroll' ? <LongPart /> : <div style={{ height: 1400 }}>본문</div>}</Shell>
      </MemoryRouter>
    </QueryClientProvider>
  </StrictMode>,
)

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const rect = (element: Element | null | undefined) => {
  if (!element) return null
  const box = element.getBoundingClientRect()
  return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, width: box.width, height: box.height }
}
const px = (value: string) => Number.parseFloat(value) || 0

/** 글 줄 상자(글자가 실제로 그려지는 범위) */
function textBox(element: Element) {
  const range = document.createRange()
  range.selectNodeContents(element)
  const boxes = [...range.getClientRects()].filter((box) => box.width > 0)
  return { top: Math.min(...boxes.map((box) => box.top)), bottom: Math.max(...boxes.map((box) => box.bottom)) }
}

async function runChat(out: Record<string, unknown>) {
  const opener = document.querySelector<HTMLButtonElement>('.chatbot-open')!
  const panel = () => document.querySelector<HTMLElement>('.chatbot-window')
  // 키보드로 연 것처럼: 단추에 포커스를 두고 누른다(스크립트로 누르면 포커스 테두리가 보이는 상태로 제목에 간다).
  opener.focus()
  opener.click()
  await waitFor(() => panel() !== null && document.activeElement?.id === 'chatbot-title', '챗봇 창이 열리지 않음', 5_000)
  await wait(50)
  const title = document.getElementById('chatbot-title')!
  const condition = title.parentElement!.querySelector('p')!
  const style = getComputedStyle(title)
  // 테두리가 그려지는 바깥 끝 = 상자 + (outline-offset + outline 굵기)
  const reach = px(style.outlineOffset) + px(style.outlineWidth)
  const titleBox = rect(title)!
  out.title = {
    focusVisible: title.matches(':focus-visible'),
    outline: `${style.outlineStyle} ${style.outlineWidth}`,
    // 테두리 안쪽 끝(이 안의 제목 글자는 테두리에 가리지 않음)과 제목 글자 상자
    outlineInnerTop: titleBox.top - px(style.outlineOffset),
    outlineInnerBottom: titleBox.bottom + px(style.outlineOffset),
    titleText: textBox(title),
    outlineBottom: titleBox.bottom + reach,
    conditionTop: rect(condition)!.top,
    conditionText: textBox(condition),
  }

  // “자주 묻는 질문”을 펴면 11개가 목록 칸 안에서 굴리지 않고 다 보인다.
  panel()!.querySelector<HTMLButtonElement>('.faq-toggle')!.click()
  await waitFor(() => (panel()?.querySelector('.chatbot-group li')?.getClientRects().length ?? 0) > 0, '질문 목록이 펴지지 않음', 5_000)
  await wait(50)
  const list = panel()!.querySelector<HTMLElement>('#chatbot-faq')!
  const listBox = rect(list)!
  const windowBox = rect(panel())!
  const chips = [...list.querySelectorAll<HTMLElement>('.chip')]
  out.faq = {
    groups: [...list.querySelectorAll('.chatbot-group')].map((group) => ({
      name: (group.querySelector('h3')?.textContent ?? '').trim(),
      count: group.querySelectorAll('.chip').length,
    })),
    scrollHeight: list.scrollHeight,
    clientHeight: list.clientHeight,
    // 목록 칸 안·창 안에 다 보이는 질문 단추 수
    inside: chips.filter((chip) => {
      const box = chip.getBoundingClientRect()
      return box.top >= listBox.top - 0.5 && box.bottom <= listBox.bottom + 0.5 && box.bottom <= windowBox.bottom
    }).length,
    chipHeights: chips.map((chip) => Math.round(chip.getBoundingClientRect().height * 10) / 10),
    chipFont: getComputedStyle(chips[0]!).fontSize,
    // 질문 단추가 놓인 줄 수
    rows: new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size,
    // 질문 목록을 편 뒤 남는 대화 영역 높이
    lines: rect(panel()!.querySelector('.chatbot-lines'))!.height,
    window: windowBox,
  }
}

/** 고르는 칸에 보이는 글(고른 항목의 글)과 그 폭, 칸 안에서 글자가 쓸 수 있는 폭 */
function measureSelect(name: string) {
  const select = document.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!
  const style = getComputedStyle(select)
  const text = select.selectedOptions[0]?.textContent ?? ''
  // 고른 글의 폭을 같은 글꼴로 잰다.
  const probe = document.createElement('span')
  probe.textContent = text
  probe.style.font = style.font
  probe.style.whiteSpace = 'pre'
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  document.body.appendChild(probe)
  const textWidth = probe.getBoundingClientRect().width
  probe.remove()
  return {
    value: text,
    textWidth,
    // 칸 안에서 글자가 쓸 수 있는 폭(안쪽 여백을 뺀 폭). Chrome은 이 안에 화살표 자리(약 16px)를 더 둔다.
    room: select.clientWidth - px(style.paddingLeft) - px(style.paddingRight),
  }
}

function runList(out: Record<string, unknown>) {
  const form = document.querySelector<HTMLElement>('.split-side')!
  out.period = measureSelect('period_start')
  out.zone = measureSelect('zone_id')
  out.form = { scrollWidth: form.scrollWidth, clientWidth: form.clientWidth }
  out.page = { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }
}

async function runScroll(out: Record<string, unknown>) {
  const scroller = document.scrollingElement!
  scroller.scrollTop = scroller.scrollHeight
  await wait(50)
  out.scrolled = scroller.scrollTop > 0
  out.last = rect(document.getElementById('last-line'))
  out.opener = rect(document.querySelector('.chatbot-open'))
}

const drawn = () =>
  document.querySelector('.chatbot-open') !== null &&
  (mode !== 'list' || document.querySelector('select[name="period_start"] option') !== null) &&
  (mode !== 'scroll' || document.getElementById('last-line') !== null)

async function run() {
  // 정해 둔 시간은 iframe마다 차례로 재려고 띄운 것이다(포커스는 창마다 하나). 그 뒤 화면이 다 그려질 때까지 기다린다(10초까지).
  await wait(Number(delay))
  const out: Record<string, unknown> = { width: innerWidth, height: innerHeight, mode }
  try {
    await waitFor(drawn, '잴 조각이 없음')
    if (mode === 'chat') await runChat(out)
    else if (mode === 'list') runList(out)
    else await runScroll(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
