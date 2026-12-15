// 화면 QA 재확인2 고침의 화면 시험용 화면(tests/screenQa5.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe 여럿에서 연다).
// 주소의 # 뒤 글자(#<할 일>:<기다릴 ms>)로 할 일을 고른다.
//   chat: 실제 챗봇 조각을 화면 틀(styles.css의 shell·topbar·main.wrap, 2026-12-08 새 디자인 2)에 넣고, 긴 본문에서 둥근 단추로 창을 연 뒤·
//         “자주 묻는 질문”을 편 뒤·질문을 눌러 답을 받은 뒤 창·질문 목록·질문 칸·답이 화면 안에 있는지, 창 크기와 본문을 밀었는지 적는다
//         (재확인2 화면-5를 새 설계로: 600px 이하는 전체 화면, 넓으면 380×600 떠 있는 창).
//   style: 위쪽 띠 전환 칸과 가로 메뉴 줄의 색·포커스 테두리(화면-6, M-12), 단추 줄 안내 글의 세로 자리(화면-7),
//          창 너비에 따른 대시보드 차트 열 수(1080px 이하 한 열), “대기 목록에 담기” 단추의 줄바꿈과 칸 여백을 적는다.
// 서버는 부르지 않는다(chatbotKeysPage.tsx와 같은 흉내).
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { ChatbotOpener, ChatbotPanel, useChatbot } from '../../src/components/Chatbot.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import '../../src/styles.css'
import { waitFor } from './waitFor.ts'

queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [{ code: 'CHATBOT', name: '챗봇', path: '/chatbot', area: 'USER', in_nav: false, actions: ['READ'] }],
  first_path: '/dashboard',
})
queryClient.setQueryData(['chatbot', 'questions'], [
  { id: 'N1', text: '초과 비율은?', kind: 'NUMBER' },
  { id: 'N2', text: '가장 많이 넘은 구역은?', kind: 'NUMBER' },
  { id: 'M1', text: '초과는 무슨 뜻인가요?', kind: 'MEANING' },
  { id: 'M2', text: '평균 적재율은 무엇인가요?', kind: 'MEANING' },
])

function reply(body: unknown) {
  const text = JSON.stringify(body)
  return { status: 200, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input))
  if (url.pathname === '/api/auth/csrf') return reply({ csrf_token: 't1' })
  if (url.pathname === '/api/chatbot/ask') {
    await new Promise((done) => setTimeout(done, 100))
    return reply({ type: 'ANSWER', text: '2026-11-30 00:00 ~ 12:00 기간의 초과 비율입니다.\n전체 유효 관측 중 기준을 넘은 관측의 비율입니다.', value: '20.00', unit: '%' })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** 화면 틀(src/auth/Layout.tsx)과 같은 배치: 위쪽 띠, 가운데 본문(화면보다 긺), 오른쪽 아래 둥근 단추와 떠 있는 창. */
function ChatShell() {
  const chat = useChatbot()
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-row wrap">위쪽 띠</div>
      </header>
      <main className="main wrap">
        <div style={{ height: 1400 }}>본문</div>
      </main>
      <ChatbotOpener chat={chat} />
      <ChatbotPanel chat={chat} />
    </div>
  )
}

/** 위쪽 띠의 전환 칸과 가로 메뉴 줄(Header.tsx와 같은 모양)과 시험할 조각들 */
function StyleParts() {
  const switches = (admin: boolean) => (
    <div className={admin ? 'shell shell-admin' : 'shell'} id={admin ? 'admin' : 'user'} style={{ minHeight: 0 }}>
      <header className="topbar" style={{ position: 'static' }}>
        <div className="topbar-row wrap">
          <div className="top-right">
            <nav className="area-switch switch-top" aria-label="화면 전환">
              <a href="#menu" aria-current={admin ? undefined : 'true'}>사용자 화면</a>
              <a href="#menu" aria-current={admin ? 'true' : undefined}>관리자 화면</a>
            </nav>
          </div>
        </div>
        <div className="menu-row">
          <div className="wrap">
            <nav className="menubar" aria-label="메뉴">
              <a href="#menu" aria-current="page">{admin ? '회원 관리' : '대시보드'}</a>
              <a href="#menu">{admin ? '권한·메뉴 관리' : '목록'}</a>
            </nav>
          </div>
        </div>
      </header>
    </div>
  )
  return (
    <>
      {switches(false)}
      {switches(true)}
      {/* 권한 탭의 단추 줄(PermissionTab.tsx)과 같은 모양 */}
      <div className="buttons" id="permission-buttons">
        <button type="button" className="btn btn-main">저장</button>
        <button type="button" className="btn">되돌리기</button>
        <span className="caption">바꾼 칸 3개 (모든 역할 합계)</span>
      </div>
      {/* 대시보드 차트 두 칸(Dashboard.tsx). 창 너비 1080px 이하면 위아래(설계 5.3절) */}
      <main className="main wrap" id="main-charts" style={{ minHeight: 0 }}>
        <div className="two charts">
          <section className="card">시간대 차트</section>
          <section className="card">구역 차트</section>
        </div>
      </main>
      {/* 목록 표의 “대기 목록에 담기” 칸(ListView.tsx·DataTable.tsx) */}
      <div className="split split-list">
        <div className="table-wrap table-fit">
          <table>
            <tbody>
              <tr>
                <td id="queue-cell">
                  <button type="button" className="btn btn-small queue-add">
                    <span>
                      <span className="nobr">대기 목록에</span> 담기
                    </span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

// #<할 일>:<기다릴 ms>. 포커스는 창마다 하나라 다른 iframe이 포커스를 옮기면 이 iframe의 포커스가 풀린다. 그래서 iframe마다 차례로 잰다.
const [mode = '', delay = '300'] = location.hash.slice(1).split(':')
const root = document.getElementById('root')!
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard?period=2026-11-30%2000%3A00%3A00']}>{mode === 'chat' ? <ChatShell /> : <StyleParts />}</MemoryRouter>
    </QueryClientProvider>
  </StrictMode>,
)

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const rect = (element: Element | null | undefined) => {
  if (!element) return null
  const box = element.getBoundingClientRect()
  return {
    top: Math.round(box.top),
    bottom: Math.round(box.bottom),
    height: Math.round(box.height),
    left: Math.round(box.left),
    right: Math.round(box.right),
    width: Math.round(box.width),
  }
}

async function runChat(out: Record<string, unknown>) {
  const main = document.querySelector('main.main')!
  const opener = document.querySelector<HTMLButtonElement>('.chatbot-open')!
  out.before = { main: rect(main), opener: rect(opener) }
  opener.focus()
  opener.click()
  await wait(200)
  const panel = () => document.querySelector('.chatbot-window')
  // 창·제목·“자주 묻는 질문” 단추·질문 칸이 다 그려질 때까지 기다린다(5초까지).
  await waitFor(
    () =>
      panel() !== null &&
      document.getElementById('chatbot-title') !== null &&
      panel()!.querySelector('.faq-toggle') !== null &&
      panel()!.querySelector('.chatbot-form') !== null,
    '챗봇 창이 열리지 않음',
    5_000,
  )
  out.opened = {
    scrollY: Math.round(scrollY),
    focus: document.activeElement?.id || document.activeElement?.tagName,
    panel: rect(panel()),
    title: rect(document.getElementById('chatbot-title')),
    faqToggle: rect(panel()?.querySelector('.faq-toggle')),
    form: rect(panel()?.querySelector('.chatbot-form')),
    main: rect(main),
    // 열린 창 아래에 둥근 단추가 그대로 보이는지(넓은 화면에서 다시 눌러 닫는 단추)
    opener: rect(document.querySelector('.chatbot-open')),
  }
  // “자주 묻는 질문”을 펴면 질문 목록의 마지막 질문과 질문 칸이 화면 안
  panel()!.querySelector<HTMLButtonElement>('.faq-toggle')!.click()
  await waitFor(() => (panel()?.querySelector('.chatbot-group li')?.getClientRects().length ?? 0) > 0, '질문 목록이 펴지지 않음', 5_000)
  out.faq = {
    questions: rect([...(panel()?.querySelectorAll('.chatbot-group li') ?? [])].at(-1)),
    form: rect(panel()?.querySelector('.chatbot-form')),
  }
  panel()?.querySelector<HTMLButtonElement>('.chatbot-group button')!.click()
  await wait(500)
  // 답이 들어와 묻는 중 표시가 사라질 때까지 기다린다(5초까지).
  await waitFor(
    () => panel()?.querySelector('.chat-bot') != null && panel()?.querySelector('.chatbot-form button:disabled') == null,
    '챗봇 답이 오지 않음',
    5_000,
  )
  out.answered = {
    panel: rect(panel()),
    answer: rect([...(panel()?.querySelectorAll('.chatbot-lines .chat-bot') ?? [])].at(-1)),
    form: rect(panel()?.querySelector('.chatbot-form')),
    scrollY: Math.round(scrollY),
  }
}

/** 보이는 바탕색: 자기 바탕이 투명이면 바깥 상자의 바탕 */
function seenBackground(element: Element): string {
  for (let at: Element | null = element; at; at = at.parentElement) {
    const color = getComputedStyle(at).backgroundColor
    if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color
  }
  return 'rgba(0, 0, 0, 0)'
}

function runStyle(out: Record<string, unknown>) {
  const cells = (selector: string, currentValue: string) => {
    const links = [...document.querySelectorAll<HTMLAnchorElement>(selector)]
    return links.map((link) => {
      link.focus()
      const style = getComputedStyle(link)
      const one = {
        current: link.getAttribute('aria-current') === currentValue,
        background: seenBackground(link),
        color: style.color,
        outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
      }
      link.blur()
      return one
    })
  }
  out.user = cells('#user .switch-top a', 'true')
  out.admin = cells('#admin .switch-top a', 'true')
  out.userMenu = cells('#user .menubar a', 'page')
  out.adminMenu = cells('#admin .menubar a', 'page')
  const middle = (element: Element | null) => {
    const box = element!.getBoundingClientRect()
    return (box.top + box.bottom) / 2
  }
  const row = document.getElementById('permission-buttons')!
  out.buttonsRow = {
    save: middle(row.querySelector('.btn')),
    undo: middle(row.querySelectorAll('.btn')[1] ?? null),
    caption: middle(row.querySelector('.caption')),
  }
  out.charts = getComputedStyle(document.querySelector('#main-charts .charts')!).gridTemplateColumns.split(' ').length
  const cell = document.getElementById('queue-cell')!
  out.queue = {
    nobr: getComputedStyle(cell.querySelector('.nobr')!).whiteSpace,
    padding: getComputedStyle(cell).paddingLeft,
  }
}

/** 할 일마다 잴 요소가 다 그려졌는지 */
const drawn = () =>
  mode === 'chat'
    ? document.querySelector('.chatbot-open') !== null
    : document.querySelectorAll('.area-switch a').length === 4 &&
      document.querySelectorAll('.menubar a').length === 4 &&
      document.getElementById('permission-buttons') !== null &&
      document.querySelectorAll('.charts').length === 1 &&
      document.getElementById('queue-cell') !== null

async function run() {
  // 정해 둔 시간은 iframe마다 차례로 재려고 띄운 것이라 그대로 기다린다. 그 뒤 화면이 다 그려질 때까지 더 기다린다(10초까지).
  await wait(Number(delay))
  const out: Record<string, unknown> = { width: innerWidth, height: innerHeight, mode }
  try {
    await waitFor(drawn, mode === 'chat' ? '챗봇 단추가 없음' : '잴 조각이 없음')
    if (mode === 'chat') await runChat(out)
    else runStyle(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
