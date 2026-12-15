// 6단계 챗봇(설계 4.7절, FR-26, 요구사항 6절). 서버가 아직 없어 설계 모양의 흉내 답으로 본다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { askChatbot, fetchQuestions, questionItems, type ChatQuestion } from '../src/api/chatbot.ts'
import { fetchPeriods } from '../src/api/dashboard.ts'
import { MESSAGES } from '../src/api/messages.ts'
import {
  answerPeriodText,
  answerValueText,
  askBody,
  askText,
  chatAsk,
  chatLatestPeriod,
  chatPeriods,
  chatPeriodStart,
  conditionText,
  groupQuestions,
  screenCondition,
} from '../src/lib/chatbot.ts'
import { calls, fails, serve, useFakeApi } from './helpers/fakeApi.ts'

useFakeApi()

const P30 = '2026-11-30 00:00:00'
const P29 = '2026-11-29 00:00:00'
const q = (search: string) => `?${new URLSearchParams(search)}`

test('지금 화면의 기간과 구역을 주소에서 읽는다. 구역 상세는 주소의 구역, all은 전체', () => {
  assert.deepEqual(screenCondition('/dashboard', q(`period=${P30}&zone=PZ001`)), { period: P30, zone: 'PZ001' })
  assert.deepEqual(screenCondition('/bins', q(`period=${P29}&state=OVER`)), { period: P29, zone: '' })
  assert.deepEqual(screenCondition('/zones/PZ003', q(`period=${P30}`)), { period: P30, zone: 'PZ003' })
  assert.deepEqual(screenCondition('/zones/all', q(`period=${P30}`)), { period: P30, zone: '' })
  assert.deepEqual(screenCondition('/me', ''), { period: '', zone: '' })
})

test('묻는 것: 질문 목록은 question_id, 글은 text. 기간·구역은 지금 화면, 기간이 없으면 가장 최근 기간', () => {
  const screen = { period: P29, zone: 'PZ001' }
  assert.deepEqual(askBody({ questionId: 'N1' }, screen, ''), { question_id: 'N1', period_start: P29, zone_id: 'PZ001' })
  assert.deepEqual(askBody({ text: '초과 비율' }, { period: '', zone: '' }, P30), { text: '초과 비율', period_start: P30 })
  // 기간을 알 수 없으면 period_start 없이 묻는다. 기간은 선택이다(Q-172).
  assert.deepEqual(askBody({ questionId: 3 }, { period: '', zone: '' }, ''), { question_id: 3 })
  assert.equal(askText('  '), undefined)
  assert.equal(askText(' 초과가 뭐야 '), '초과가 뭐야')
})

test('지금 조건을 글로 보인다', () => {
  assert.equal(conditionText({ period: P29, zone: 'PZ001' }, ''), `기간 ${P29} · 구역 PZ001`)
  assert.equal(conditionText({ period: '', zone: '' }, P30), `기간 ${P30} (가장 최근) · 전체 구역`)
  assert.equal(conditionText({ period: '', zone: '' }, ''), '기간 없음 · 전체 구역')
})

test('숫자 답은 단위와 기간을 붙인다. 비율은 대시보드처럼 둘째 자리 반올림(5부터 올림)', () => {
  assert.equal(answerValueText({ value: '17.355', unit: '%' }), '17.36%')
  assert.equal(answerValueText({ value: 21, unit: '건' }), '21건')
  assert.equal(answerValueText({ value: '14', unit: '개' }), '14개')
  assert.equal(answerValueText({ value: '14' }), '14')
  assert.equal(answerValueText({ value: null, unit: '%' }), undefined)
  assert.equal(answerValueText({}), undefined)
  assert.equal(answerPeriodText({ period: { start: P30, end: '2026-11-30 12:00:00' } }), `기간 ${P30} ~ 2026-11-30 12:00:00 (끝 시각은 빼고 셈)`)
  assert.equal(answerPeriodText({ period: null }), undefined)
})

const questions: ChatQuestion[] = [
  { id: 'N1', text: '현재 초과 수거함 수는?', kind: 'NUMBER' },
  { id: 'M1', text: '초과란?', kind: 'MEANING' },
  { id: 'F1', text: '기간은 어떻게 고르나요?', kind: 'FILTER' },
]

test('질문 목록은 그대로 오든 {items}·{questions}로 오든 읽고, 뜻·필터·숫자로 나눈다', async () => {
  assert.deepEqual(questionItems(questions), questions)
  assert.deepEqual(questionItems({ items: questions }), questions)
  assert.deepEqual(questionItems({ questions }), questions)
  assert.deepEqual(
    groupQuestions(questions).map((group) => [group.name, group.questions.map((item) => item.id)]),
    [
      ['뜻', ['M1']],
      ['필터', ['F1']],
      ['숫자', ['N1']],
    ],
  )
  const plain = questions.map(({ id, text }) => ({ id, text }))
  assert.deepEqual(groupQuestions(plain), [{ name: '', questions: plain }])
  assert.deepEqual(groupQuestions([]), [])
  serve({ 'GET /api/chatbot/questions': { status: 200, body: questions } })
  assert.equal((await fetchQuestions()).length, 3)
})

test('묻기는 POST에 CSRF 토큰을 붙여 보낸다. 숫자 답, 결과 없음, 모르는 질문을 그대로 받는다', async () => {
  const answers = {
    ANSWER: { type: 'ANSWER', text: '현재 초과 수거함은 14개입니다', value: 14, unit: '개', period: { start: P30, end: '2026-11-30 12:00:00' } },
    NO_DATA: { type: 'NO_DATA', text: '조건에 맞는 데이터가 없습니다' },
    UNKNOWN: { type: 'UNKNOWN', text: '이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:', questions },
  }
  for (const [type, body] of Object.entries(answers)) {
    calls.length = 0
    serve({ 'POST /api/chatbot/ask': { status: 200, body } })
    const answer = await askChatbot({ question_id: 'N1', period_start: P30 })
    assert.equal(answer.type, type)
    assert.deepEqual(calls[0], { method: 'POST', path: '/api/chatbot/ask', body: { question_id: 'N1', period_start: P30 }, csrf: 't1' })
  }
})

test('조회 실패(500)는 “데이터를 불러오지 못했습니다”와 추적 ID, 연결 안 됨은 다시 시도할 수 있는 NETWORK', async () => {
  serve({
    'POST /api/chatbot/ask': { status: 500, body: { code: 'INTERNAL_ERROR', message: '서버 오류', trace_id: 'abc' } },
  })
  let error = await fails(askChatbot({ text: '초과 건수' }))
  assert.equal(error.message, MESSAGES.LOAD_FAILED)
  assert.equal(error.traceId, 'abc')

  calls.length = 0
  serve({ 'POST /api/chatbot/ask': 'cut' })
  error = await fails(askChatbot({ text: '초과 건수' }))
  // 저장하는 요청이 아니므로 “저장됐는지 알 수 없음”이 아니다. 저절로 다시 묻지 않는다.
  assert.equal(error.code, 'NETWORK')
  assert.equal(error.message, MESSAGES.NETWORK)
  assert.equal(calls.length, 1)
})

test('대시보드 조회를 거둔 사용자의 숫자 질문은 403 문구를 그대로 받는다(더-08)', async () => {
  serve({ 'POST /api/chatbot/ask': { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } } })
  const error = await fails(askChatbot({ question_id: 'N1', period_start: P30 }))
  assert.equal(error.status, 403)
  assert.equal(error.message, MESSAGES.FORBIDDEN)
})

test('화면에 기간이 없으면 가장 최근 기간. 결과가 없거나 기간 목록을 받지 못하면 빈 글자(Q-172)', () => {
  assert.equal(chatLatestPeriod('', [{ start: P30 }, { start: P29 }]), P30)
  assert.equal(chatLatestPeriod(P29, [{ start: P30 }]), '')
  // 반영된 결과 없음
  assert.equal(chatLatestPeriod('', []), '')
  // 기간 목록 권한 없음 등으로 받지 못함
  assert.equal(chatLatestPeriod('', undefined), '')
})

test('기간 없이 물으면 period_start를 보내지 않는다. 뜻 질문은 답이 오고, 숫자 질문은 결과 없음과 “기간 없음”(Q-172)', async () => {
  const screen = { period: '', zone: '' }
  const latest = chatLatestPeriod(screen.period, [])
  const meaning = askBody({ questionId: 'M1' }, screen, latest)
  const number = askBody({ questionId: 'N1' }, screen, latest)
  const typed = askBody({ text: '초과가 뭐야' }, screen, latest)
  assert.deepEqual(meaning, { question_id: 'M1' })
  assert.deepEqual(number, { question_id: 'N1' })
  assert.deepEqual(typed, { text: '초과가 뭐야' })
  // 구역 상세처럼 구역만 있으면 구역은 보낸다
  assert.deepEqual(askBody({ questionId: 'N1' }, { period: '', zone: 'PZ001' }, ''), { question_id: 'N1', zone_id: 'PZ001' })

  serve({ 'POST /api/chatbot/ask': { status: 200, body: { type: 'ANSWER', text: '초과는 채움률이 기준보다 큰 것입니다' } } })
  let answer = await askChatbot(meaning)
  assert.equal(answer.type, 'ANSWER')
  assert.equal(answerValueText(answer), undefined)
  assert.equal('period_start' in (calls[0]?.body as object), false)

  calls.length = 0
  serve({ 'POST /api/chatbot/ask': { status: 200, body: { type: 'NO_DATA', text: '조건에 맞는 데이터가 없습니다' } } })
  answer = await askChatbot(number)
  assert.equal(answer.type, 'NO_DATA')
  assert.equal(answer.text, '조건에 맞는 데이터가 없습니다')
  assert.deepEqual(calls[0]?.body, { question_id: 'N1' })
  // 결과 없음 옆에 보이는 지금 조건
  assert.equal(conditionText(screen, latest), '기간 없음 · 전체 구역')
})

// Q-173: 기간 목록을 서버 오류나 연결 끊김으로 받지 못하면 숫자 질문은 “데이터를 불러오지 못했습니다”와 다시 시도.
// “기간 없음”(Q-172)은 기간 목록을 받았는데 비었거나 403일 때만.
const home = { period: '', zone: '' }
const NUMBER = { questionId: 'N1', kind: 'NUMBER' }
const MEANING = { questionId: 'M1', kind: 'MEANING' }
const FILTER = { questionId: 'F1', kind: 'FILTER' }
const MEANING_ANSWER = { type: 'ANSWER', text: '초과는 채움률이 기준보다 큰 것입니다', value: null, unit: null, period: null, questions: null }
const NO_DATA_ANSWER = { type: 'NO_DATA', text: '조건에 맞는 데이터가 없습니다', value: null, unit: null, period: null, questions: null }
const NUMBER_ANSWER = { type: 'ANSWER', text: '현재 초과 수거함은 14개입니다', value: 14, unit: '개', period: { start: P30, end: '2026-11-30 12:00:00' }, questions: null }

/** 화면이 하는 것처럼 기간 목록을 받아 챗봇의 기간을 정한다. */
async function loadPeriods() {
  try {
    return chatPeriods('', await fetchPeriods({}), null)
  } catch (error) {
    return chatPeriods('', undefined, error)
  }
}

const askCalls = () => calls.filter((call) => call.path === '/api/chatbot/ask')

test('기간 목록이 500이면 숫자 질문은 묻지 않고 “데이터를 불러오지 못했습니다”(추적 ID 남김), 결과 없음을 보이지 않는다(Q-173)', async () => {
  serve({
    'GET /api/periods': { status: 500, body: { code: 'INTERNAL_ERROR', message: '서버 오류', trace_id: 'p500' } },
    'POST /api/chatbot/ask': { status: 200, body: NO_DATA_ANSWER },
  })
  const periods = await loadPeriods()
  assert.equal(periods.status, 'failed')
  assert.equal(chatPeriodStart(periods), '')
  const outcome = await chatAsk(NUMBER, home, periods, askChatbot)
  assert.equal(outcome.kind, 'periodsFailed')
  assert.ok(outcome.kind === 'periodsFailed')
  assert.equal(outcome.error.message, MESSAGES.LOAD_FAILED)
  assert.notEqual(outcome.error.message, MESSAGES.NO_ROWS)
  assert.equal(outcome.error.traceId, 'p500')
  // 서버에 묻지 않았다
  assert.equal(askCalls().length, 0)
  // 창 위의 조건도 “기간 없음”이라고 하지 않는다
  assert.equal(conditionText(home, chatPeriodStart(periods), true), '기간을 불러오지 못함 · 전체 구역')
})

test('기간 목록을 연결 끊김으로 받지 못해도 숫자 질문은 묻지 않고 같은 실패 문구(Q-173)', async () => {
  serve({ 'GET /api/periods': 'cut', 'POST /api/chatbot/ask': { status: 200, body: NO_DATA_ANSWER } })
  const periods = await loadPeriods()
  assert.equal(periods.status, 'failed')
  assert.ok(periods.status === 'failed')
  assert.equal(periods.error.status, 0)
  const outcome = await chatAsk(NUMBER, home, periods, askChatbot)
  assert.ok(outcome.kind === 'periodsFailed')
  assert.equal(outcome.error.message, MESSAGES.LOAD_FAILED)
  assert.equal(askCalls().length, 0)
})

test('기간 목록을 받지 못해도 뜻·필터 질문은 기간 없이 물어 답을 보인다(Q-173)', async () => {
  serve({ 'GET /api/periods': { status: 503, body: {} }, 'POST /api/chatbot/ask': { status: 200, body: MEANING_ANSWER } })
  const periods = await loadPeriods()
  assert.equal(periods.status, 'failed')
  for (const ask of [MEANING, FILTER]) {
    calls.length = 0
    const outcome = await chatAsk(ask, home, periods, askChatbot)
    assert.ok(outcome.kind === 'answer')
    assert.equal(outcome.answer.text, MEANING_ANSWER.text)
    assert.deepEqual(askCalls()[0]?.body, { question_id: ask.questionId })
  }
})

test('기간 목록을 받지 못했을 때 글 질문: 서버가 숫자 질문으로 골라 기간 없는 결과 없음이 오면 실패 문구, 뜻 답은 그대로(Q-173)', async () => {
  serve({ 'GET /api/periods': 'cut', 'POST /api/chatbot/ask': { status: 200, body: NO_DATA_ANSWER } })
  const periods = await loadPeriods()
  let outcome = await chatAsk({ text: '초과 수거함 몇 개야' }, home, periods, askChatbot)
  assert.ok(outcome.kind === 'periodsFailed')
  assert.equal(outcome.error.message, MESSAGES.LOAD_FAILED)
  // 글 질문은 서버가 고르므로 묻기는 한다(기간 없이)
  assert.deepEqual(askCalls()[0]?.body, { text: '초과 수거함 몇 개야' })

  calls.length = 0
  serve({ 'GET /api/periods': 'cut', 'POST /api/chatbot/ask': { status: 200, body: MEANING_ANSWER } })
  outcome = await chatAsk({ text: '초과가 뭐야' }, home, periods, askChatbot)
  assert.ok(outcome.kind === 'answer')
  assert.equal(outcome.answer.text, MEANING_ANSWER.text)
})

test('다시 시도: 기간 목록을 다시 받으면 가장 최근 기간으로 그 질문을 다시 묻는다. 또 실패하면 다시 실패 문구(Q-173)', async () => {
  serve({ 'GET /api/periods': { status: 500, body: {} }, 'POST /api/chatbot/ask': { status: 200, body: NUMBER_ANSWER } })
  let periods = await loadPeriods()
  assert.ok((await chatAsk(NUMBER, home, periods, askChatbot)).kind === 'periodsFailed')

  // 다시 시도했는데 또 연결 끊김
  serve({ 'GET /api/periods': 'cut', 'POST /api/chatbot/ask': { status: 200, body: NUMBER_ANSWER } })
  periods = await loadPeriods()
  assert.ok((await chatAsk(NUMBER, home, periods, askChatbot)).kind === 'periodsFailed')
  assert.equal(askCalls().length, 0)

  // 다시 시도해서 받음
  calls.length = 0
  serve({
    'GET /api/periods': { status: 200, body: [{ start: P30, end: '2026-11-30 12:00:00' }, { start: P29, end: '2026-11-29 12:00:00' }] },
    'POST /api/chatbot/ask': { status: 200, body: NUMBER_ANSWER },
  })
  periods = await loadPeriods()
  assert.deepEqual(periods, { status: 'latest', start: P30 })
  const outcome = await chatAsk(NUMBER, home, periods, askChatbot)
  assert.ok(outcome.kind === 'answer')
  assert.equal(answerValueText(outcome.answer), '14개')
  assert.deepEqual(askCalls()[0]?.body, { question_id: 'N1', period_start: P30 })
  assert.equal(conditionText(home, chatPeriodStart(periods), false), `기간 ${P30} (가장 최근) · 전체 구역`)
})

test('빈 기간 목록이나 403은 “기간 없음”: 숫자 질문을 기간 없이 묻고 결과 없음을 그대로 보인다(Q-172, Q-173과 구별)', async () => {
  for (const answer of [{ status: 200, body: [] }, { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } }]) {
    calls.length = 0
    serve({ 'GET /api/periods': answer, 'POST /api/chatbot/ask': { status: 200, body: NO_DATA_ANSWER } })
    const periods = await loadPeriods()
    assert.deepEqual(periods, { status: 'none' })
    const outcome = await chatAsk(NUMBER, home, periods, askChatbot)
    assert.ok(outcome.kind === 'answer')
    assert.equal(outcome.answer.type, 'NO_DATA')
    assert.equal(outcome.answer.text, MESSAGES.NO_ROWS)
    assert.deepEqual(askCalls()[0]?.body, { question_id: 'N1' })
    assert.equal(conditionText(home, chatPeriodStart(periods), false), '기간 없음 · 전체 구역')
  }
})

test('챗봇의 기간 정하기: 화면에 기간이 있으면 목록을 쓰지 않고, 받은 목록이 있으면 뒤의 실패보다 그것을 쓴다', () => {
  const cut = new Error('x')
  assert.deepEqual(chatPeriods(P29, undefined, cut), { status: 'screen' })
  assert.deepEqual(chatPeriods('', undefined, null), { status: 'loading' })
  assert.deepEqual(chatPeriods('', [{ start: P30 }], cut), { status: 'latest', start: P30 })
  // ApiError가 아닌 오류도 받지 못한 것(“기간 없음”이 아님)
  assert.equal(chatPeriods('', undefined, cut).status, 'failed')
})

test('화면에 기간이 있으면 기간 목록과 상관없이 숫자 질문을 그 기간으로 묻는다', async () => {
  serve({ 'POST /api/chatbot/ask': { status: 200, body: NUMBER_ANSWER } })
  const outcome = await chatAsk(NUMBER, { period: P29, zone: 'PZ001' }, chatPeriods(P29, undefined, null), askChatbot)
  assert.ok(outcome.kind === 'answer')
  assert.deepEqual(askCalls()[0]?.body, { question_id: 'N1', period_start: P29, zone_id: 'PZ001' })
})
