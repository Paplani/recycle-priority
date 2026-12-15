import { useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { useLocation } from 'react-router'
import { askChatbot, fetchQuestions, type ChatAnswer, type ChatQuestion } from '../api/chatbot.ts'
import { isLoginRequired, toApiError, type ApiError } from '../api/errors.ts'
import { recheckMe, useCan } from '../auth/session.ts'
import {
  answerPeriodText,
  answerValueText,
  askText,
  chatAsk,
  chatPeriods,
  chatPeriodStart,
  closesOnKey,
  conditionText,
  groupQuestions,
  QUESTION_MAX,
  screenCondition,
  showsCondition,
  type ChatAsk,
  type ChatPeriods,
  type ScreenCondition,
} from '../lib/chatbot.ts'
import { periodsQuery } from '../pages/dashboard/queries.ts'
import { Icon } from './Icon.tsx'
import { Loading, ShortLoadError, TraceId } from './states.tsx'

type Asked = ChatAsk & { label: string }

/** 대화 한 줄. 저장하지 않는다(FR-26). 창을 닫으면 사라진다. */
type Line =
  | { who: 'me'; text: string }
  | { who: 'bot'; answer: ChatAnswer; condition: string }
  | { who: 'error'; error: ApiError; asked: Asked }
  // 숫자 질문인데 기간 목록을 받지 못함. 다시 시도는 기간 목록을 다시 받은 뒤 묻는다(Q-173).
  | { who: 'periods'; error: ApiError; asked: Asked }

/** 오른쪽 아래 둥근 “챗봇” 단추와 떠 있는 대화창이 함께 쓰는 상태. */
export interface ChatbotControl {
  /** CHATBOT 조회 권한이 있는지 */
  can: boolean
  open: boolean
  toggle: () => void
  close: () => void
  opener: RefObject<HTMLButtonElement | null>
}

/**
 * 챗봇 창을 여닫는 상태 (설계 5.2절 화면 틀, 기획서 160줄). CHATBOT 조회 권한이 있을 때만 열린다.
 * 키보드(NFR-08): 열면 포커스가 창 제목으로 가고, Esc나 “닫기”로 닫으면 둥근 “챗봇” 단추로 돌아온다.
 */
export function useChatbot(): ChatbotControl {
  const can = useCan('CHATBOT')('READ')
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  // 사람이 닫았을 때만 단추로 포커스를 돌린다(처음 그릴 때는 옮기지 않는다).
  const giveBack = useRef(false)
  useEffect(() => {
    if (open || !giveBack.current) return
    giveBack.current = false
    opener.current?.focus()
  }, [open])

  function close() {
    giveBack.current = true
    setOpen(false)
  }

  return { can, open: can && open, toggle: () => (open ? close() : setOpen(true)), close, opener }
}

/** 오른쪽 아래에 떠 있는 둥근 “챗봇” 단추(사용자 화면만). 창이 열려 있으면 다시 눌러 닫는다. */
export function ChatbotOpener({ chat }: { chat: ChatbotControl }) {
  if (!chat.can) return null
  return (
    <button
      ref={chat.opener}
      type="button"
      className="chatbot-open"
      aria-expanded={chat.open}
      aria-controls={chat.open ? 'chatbot-window' : undefined}
      aria-label="챗봇"
      onClick={chat.toggle}
    >
      {chat.open ? (
        <Icon name="x" />
      ) : (
        <>
          <Icon name="chat" />
          <span className="chatbot-open-label" aria-hidden="true">
            챗봇
          </span>
        </>
      )}
    </button>
  )
}

/**
 * 본문 위에 뜨는 챗봇 대화창(380×600, 600px 이하는 전체 화면). 본문을 밀지 않는다(설계 5.2절).
 * 물은 뒤 누른 단추가 숨거나(자주 묻는 질문 목록이 접힘) 꺼지면(묻는 중) 포커스를 창 안에 옮겨 둔다. 그래야 Esc가 듣는다.
 * 창은 모달이 아니라 Tab이 창 밖으로도 갈 수 있다.
 */
export function ChatbotPanel({ chat }: { chat: ChatbotControl }) {
  if (!chat.open) return null
  return <ChatWindow onClose={chat.close} />
}

const notAuto = { current: false }

function ChatWindow({ onClose }: { onClose: () => void }) {
  const location = useLocation()
  const condition = screenCondition(location.pathname, location.search)
  // 화면에 기간이 없으면 가장 최근 기간으로 묻는다. 결과가 없거나 기간 목록을 볼 권한이 없으면 기간 없이 묻는다(Q-172).
  // 기간 목록을 서버 오류나 연결 끊김으로 받지 못했으면 숫자 질문은 묻지 않는다(Q-173).
  const periods = useQuery({ ...periodsQuery(notAuto), enabled: condition.period === '', retry: false })
  const periodState = chatPeriods(condition.period, periods.data, periods.error)
  const latest = chatPeriodStart(periodState)
  const questions = useQuery({
    queryKey: ['chatbot', 'questions'],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchQuestions({ signal }),
    staleTime: Infinity,
  })
  const [lines, setLines] = useState<Line[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // “자주 묻는 질문” 목록. 처음엔 접혀 있고, 단추를 누를 때만 펼친다(설계 5.3절 챗봇 대화창).
  const [faqOpen, setFaqOpen] = useState(false)
  const running = useRef(false)
  const title = useRef<HTMLHeadingElement>(null)
  const windowBox = useRef<HTMLElement>(null)
  const linesBox = useRef<HTMLDivElement>(null)
  const faqPanel = useRef<HTMLDivElement>(null)
  const faqToggle = useRef<HTMLButtonElement>(null)
  // 물을 때 포커스가 있던 창 안의 것. 그것이 포커스를 잃으면 창 안 다른 곳으로 옮긴다.
  const askedFrom = useRef<HTMLElement | null>(null)
  const waitingForPeriod = condition.period === '' && periods.isPending && periods.fetchStatus !== 'idle'
  const shownCondition = conditionText(condition, latest, periodState.status === 'failed')

  // 새 말이 생기면 내 마지막 질문이 대화 칸 위쪽에 오게 굴린다(설계 5.3절 챗봇 대화창, 2026-12-08 사용자 결정).
  // 굴림 위치 = min(맨 아래, 내 마지막 질문 말풍선 위 끝 − 여백). 답이 짧으면 맨 아래까지 다 보이고,
  // 길면 내 질문과 답의 첫 줄부터 보이며 아래는 굴려 본다. 답을 기다리는 동안(“…”)도 같은 규칙이라 내 질문이 밀려 사라지지 않는다.
  // 처음(인사만)은 맨 위. 부드럽게 굴리지 않고 바로 옮긴다(움직임 줄이기 설정과 상관없이 움직임이 없음).
  useLayoutEffect(() => {
    const box = linesBox.current
    if (box) box.scrollTop = scrollTarget(box)
  }, [lines, busy])

  // 열면 포커스를 창 제목으로 옮긴다. 질문 칸으로 옮기면 휴대폰에서 자판이 바로 뜬다.
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
  }, [])

  // 질문 단추로 물으면 질문 목록이 접혀 그 단추가 숨고, 묻는 동안은 단추가 꺼진다. 그대로 두면 포커스가 창 밖(BODY)으로
  // 빠져 Esc가 듣지 않는다. 질문 목록 안이었으면 “자주 묻는 질문” 단추로, 그 밖이면 대화 영역으로 옮긴다.
  // 질문 칸처럼 포커스를 그대로 가질 수 있으면 옮기지 않는다. 사용자가 이미 다른 곳으로 옮겼으면 건드리지 않는다.
  useEffect(() => {
    const from = askedFrom.current
    if (from === null) return
    if (!busy) askedFrom.current = null
    if (holdsFocus(from)) return
    const active = document.activeElement
    if (active !== from && active !== null && active !== document.body) return
    const target = faqPanel.current?.contains(from) ? faqToggle.current : linesBox.current
    target?.focus()
    askedFrom.current = null
  }, [lines, busy, faqOpen])

  /** 물을 때 포커스가 창 안에 있었으면 기억한다. */
  function rememberFocus() {
    const active = document.activeElement
    askedFrom.current = active instanceof HTMLElement && active !== windowBox.current && windowBox.current?.contains(active) ? active : null
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!closesOnKey(event.key, event.nativeEvent.isComposing)) return
    event.stopPropagation()
    onClose()
  }

  async function send(asked: Asked, now: ScreenCondition, state: ChatPeriods) {
    try {
      const outcome = await chatAsk(asked, now, state, (body) => askChatbot(body))
      if (outcome.kind === 'periodsFailed') {
        setLines((old) => [...old, { who: 'periods', error: outcome.error, asked }])
        return
      }
      const period = chatPeriodStart(state)
      setLines((old) => [...old, { who: 'bot', answer: outcome.answer, condition: conditionText(now, period) }])
    } catch (cause) {
      const error = toApiError(cause)
      if (isLoginRequired(error)) return
      // 숫자 질문인데 대시보드 조회가 없거나 챗봇 권한이 사라짐. 메뉴를 다시 확인한다.
      if (error.status === 403) void recheckMe().catch(() => {})
      setLines((old) => [...old, { who: 'error', error, asked }])
    }
  }

  async function ask(asked: Asked, showMine = true) {
    if (running.current) return
    running.current = true
    rememberFocus()
    setBusy(true)
    if (showMine) setLines((old) => [...old, { who: 'me', text: asked.label }])
    try {
      await send(asked, condition, periodState)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  /** 기간 목록을 다시 받은 뒤 그 질문을 다시 묻는다. 또 받지 못하면 실패 문구와 다시 시도를 다시 보인다(Q-173). */
  async function retryWithPeriods(asked: Asked) {
    if (running.current) return
    running.current = true
    rememberFocus()
    setBusy(true)
    const now: ScreenCondition = condition
    try {
      const again = await periods.refetch()
      await send(asked, now, chatPeriods(now.period, again.data, again.error))
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  /** 질문 단추를 누르면 그 질문을 보내고 자주 묻는 질문 목록을 접는다(설계 5.3절). */
  function askQuestion(question: ChatQuestion) {
    if (running.current) return
    rememberFocus()
    setFaqOpen(false)
    void ask({ questionId: question.id, kind: question.kind, label: question.text })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const typed = askText(text)
    if (typed === undefined) return
    setText('')
    setFaqOpen(false)
    void ask({ text: typed, label: typed })
  }

  return (
    <section
      ref={windowBox}
      id="chatbot-window"
      className="chatbot-window"
      role="dialog"
      aria-labelledby="chatbot-title"
      onKeyDown={onKeyDown}
    >
      <div className="chatbot-head">
        <span className="bot-avatar" aria-hidden="true">
          <Icon name="bot" />
        </span>
        <div className="chatbot-title">
          <h2 id="chatbot-title" ref={title} tabIndex={-1}>
            챗봇
          </h2>
          <p title={shownCondition}>{shownCondition}</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose}>
          <Icon name="x" />
          <span className="sr-only">닫기</span>
        </button>
      </div>
      <div ref={linesBox} className="chatbot-lines" aria-live="polite" aria-label="대화" tabIndex={-1}>
        {/* 처음 인사(지금 안내문 그대로). 대화는 저장하지 않는다(FR-26). */}
        <BotSays>
          <p>정해진 질문에 답합니다.</p>
          <p>
            숫자는 지금 화면의 조건으로 답합니다: <b>{shownCondition}</b>.
          </p>
          <p>대화는 저장하지 않으며 창을 닫으면 사라집니다.</p>
        </BotSays>
        {lines.map((line, at) => (
          <LineView
            key={at}
            line={line}
            onAsk={askQuestion}
            onRetry={(asked) => void ask(asked, false)}
            onRetryPeriods={(asked) => void retryWithPeriods(asked)}
            busy={busy}
          />
        ))}
        {busy && (
          <BotSays className="typing-bubble">
            <span className="typing" aria-hidden="true">
              …
            </span>
            <span className="sr-only" role="status">
              불러오는 중
            </span>
          </BotSays>
        )}
      </div>
      <div className="chatbot-foot">
        <div ref={faqPanel} id="chatbot-faq" className="chatbot-questions" hidden={!faqOpen}>
          {questions.error && !questions.isFetching ? (
            <ShortLoadError error={questions.error} onRetry={() => void questions.refetch()} />
          ) : questions.data === undefined ? (
            <Loading />
          ) : (
            <QuestionList questions={questions.data} onAsk={askQuestion} busy={busy || waitingForPeriod} />
          )}
        </div>
        <button
          ref={faqToggle}
          type="button"
          className="faq-toggle"
          aria-expanded={faqOpen}
          aria-controls="chatbot-faq"
          onClick={() => setFaqOpen((open) => !open)}
        >
          <Icon name="list" />
          자주 묻는 질문
          <Icon name="chev" className="ico chev" />
        </button>
        <form className="chatbot-form" onSubmit={submit} noValidate>
          <label className="sr-only" htmlFor="chatbot-text">
            질문 쓰기
          </label>
          <div className="chatbot-input">
            <input id="chatbot-text" autoComplete="off" placeholder="질문 쓰기" maxLength={QUESTION_MAX} value={text} onChange={(event) => setText(event.target.value)} />
            <button className="send" aria-label="보내기" disabled={busy || waitingForPeriod}>
              <Icon name="send" />
            </button>
          </div>
        </form>
      </div>
    </section>
  )
}

/** 새 말이 왔을 때 내 마지막 질문 말풍선 위에 남길 여백(px). 말풍선 사이 틈(.chatbot-lines gap)과 같다. */
const MINE_TOP_GAP = 12

/** 대화 칸을 굴릴 위치: min(맨 아래, 내 마지막 질문 말풍선 위 끝 − 여백). 내 질문이 없으면 맨 위. */
function scrollTarget(box: HTMLElement): number {
  const bottom = Math.max(0, box.scrollHeight - box.clientHeight)
  const mine = box.querySelectorAll<HTMLElement>(':scope > .chat-me')
  const last = mine[mine.length - 1]
  if (last === undefined) return 0
  const top = last.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
  return Math.max(0, Math.min(bottom, top - MINE_TOP_GAP))
}

/** 포커스를 그대로 가질 수 있는지: 문서에 있고, 꺼지지 않았고, 보인다(접힌 질문 목록 안은 보이지 않음). */
function holdsFocus(element: HTMLElement): boolean {
  if (!element.isConnected) return false
  if ((element instanceof HTMLButtonElement || element instanceof HTMLInputElement) && element.disabled) return false
  return element.getClientRects().length > 0
}

/** 챗봇의 말(왼쪽, 옅은 회색 말풍선과 작은 얼굴 그림) */
function BotSays({ children, className = '', alert = false }: { children: ReactNode; className?: string; alert?: boolean }) {
  return (
    <div className="chat-bot">
      <span className="bot-avatar" aria-hidden="true">
        <Icon name="bot" />
      </span>
      <div className={`bubble ${className}`.trim()} role={alert ? 'alert' : undefined}>
        {children}
      </div>
    </div>
  )
}

/** 질문 단추를 뜻·필터·숫자 묶음의 알약 단추로 */
function QuestionList({ questions, onAsk, busy }: { questions: ChatQuestion[]; onAsk: (question: ChatQuestion) => void; busy: boolean }) {
  return (
    <>
      {groupQuestions(questions).map((group) => (
        <div key={group.name} className="chatbot-group">
          {group.name && <h3>{group.name}</h3>}
          <ul className="chips">
            {group.questions.map((question) => (
              <li key={String(question.id)}>
                <button type="button" className="chip" disabled={busy} onClick={() => onAsk(question)}>
                  {question.text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}

interface LineProps {
  line: Line
  onAsk: (question: ChatQuestion) => void
  onRetry: (asked: Asked) => void
  onRetryPeriods: (asked: Asked) => void
  busy: boolean
}

function LineView({ line, onAsk, onRetry, onRetryPeriods, busy }: LineProps) {
  // 내 말은 오른쪽(짙은 회색 바탕, 흰 글자)
  if (line.who === 'me') {
    return (
      <div className="chat-me">
        <p className="bubble">{line.text}</p>
      </div>
    )
  }
  if (line.who === 'periods') {
    // 숫자를 짐작하거나 “조건에 맞는 데이터가 없습니다”를 보이지 않는다(Q-173, 요구사항 6절 “챗봇의 숫자 질문: 조회 실패”).
    return (
      <BotSays className="bubble-warn" alert>
        <p>{line.error.message}</p>
        <TraceId error={line.error} />
        <p>
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => onRetryPeriods(line.asked)}>
            다시 시도
          </button>
        </p>
      </BotSays>
    )
  }
  if (line.who === 'error') {
    const { error, asked } = line
    return (
      <BotSays className="bubble-warn" alert>
        <p>{error.message}</p>
        <TraceId error={error} />
        {/* 조회 실패나 연결 안 됨은 다시 시도 단추(요구사항 6절). 저절로 다시 묻지 않는다. */}
        {(error.status === 0 || error.status >= 500) && (
          <p>
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => onRetry(asked)}>
              다시 시도
            </button>
          </p>
        )}
      </BotSays>
    )
  }
  const { answer, condition } = line
  const value = answerValueText(answer)
  const period = answerPeriodText(answer)
  return (
    <BotSays>
      <p className="pre">{answer.text}</p>
      {/* 숫자 답은 값 상자와 기준 기간 */}
      {answer.type === 'ANSWER' && (value || period) && (
        <div className="answer-box">
          {value && <p className="chat-value">{value}</p>}
          {period && <p className="cell-sub">{period}</p>}
        </div>
      )}
      {/* 결과 없음은 지금 조건을 함께 보인다(요구사항 6절). 반영된 결과가 하나도 없다는 답은 보이지 않는다(Q-224). */}
      {showsCondition(answer) && <p className="cell-sub">지금 조건: {condition}</p>}
      {/* 모르는 질문은 답할 수 있는 질문 목록을 보인다. 숫자를 짐작하지 않는다. */}
      {answer.type === 'UNKNOWN' && answer.questions && answer.questions.length > 0 && (
        <div className="answer-box">
          <QuestionList questions={answer.questions} onAsk={onAsk} busy={busy} />
        </div>
      )}
    </BotSays>
  )
}
