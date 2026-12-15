// 5단계 점검 요청, 내 점검 요청, 조치 요청 관리. 서버가 아직 없어 설계 4.4절 모양의 흉내 답으로 본다.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { clearCsrfToken, setLoginRequiredHandler } from '../src/api/client.ts'
import { ApiError, fieldMessage, otherMessages } from '../src/api/errors.ts'
import {
  cancelInspection,
  createInspection,
  fetchAction,
  fetchActions,
  fetchMyInspections,
  handleAction,
  type AdminInspectionDetail,
  type Inspection,
} from '../src/api/inspections.ts'
import { MESSAGES } from '../src/api/messages.ts'
import {
  actionPath,
  actionsPath,
  actionsQuery,
  canCancel,
  chooseFinishStatus,
  currentStatusText,
  draftFromState,
  EMPTY_FINISH,
  finishAfterSave,
  finishBody,
  firstPage,
  handleStep,
  isConflict,
  isNewerResult,
  isOpen,
  listToReturn,
  logChangeText,
  personText,
  readActionFilter,
  readRequestFilter,
  reasonCount,
  reasonOver,
  reloadsAfterCancel,
  REQUEST_STATUS_OPTIONS,
  requestFormState,
  requestsPath,
  requestsQuery,
  resultChoices,
  resultText,
  showsRequestCard,
  START_REASON_NOTE,
  startBody,
  startReasonAfterSave,
  statusText,
  valueRows,
  type FinishDraft,
} from '../src/lib/inspections.ts'

type Answer = { status: number; body?: unknown } | 'cut'
interface Call {
  method: string
  path: string
  body: unknown
  csrf: string | null
}
let calls: Call[] = []
const realFetch = globalThis.fetch

/** 흉내 서버. 열쇠는 `방법 주소`(물음표 뒤까지). CSRF 토큰은 늘 준다. */
function serve(answers: Record<string, Answer>) {
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const path = decodeURIComponent(url.pathname + url.search).replaceAll('+', ' ')
    const method = init.method ?? 'GET'
    if (url.pathname === '/api/auth/csrf') return new Response(JSON.stringify({ csrf_token: 't1' }), { status: 200 })
    const headers = new Headers(init.headers)
    calls.push({
      method,
      path,
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
      csrf: headers.get('X-CSRF-Token'),
    })
    const answer = answers[`${method} ${path}`] ?? 'cut'
    if (answer === 'cut') throw new TypeError('Failed to fetch')
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status })
  }) as typeof fetch
}

async function fails(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => assert.fail('실패해야 하는데 성공함'),
    (cause: unknown) => cause,
  )
  assert.ok(error instanceof ApiError)
  return error
}

beforeEach(() => {
  calls = []
  clearCsrfToken()
  setLoginRequiredHandler(() => {})
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const P30 = '2026-11-30 00:00:00'

const received: Inspection = {
  id: 11,
  bin_id: 'B001',
  bin_name: '시청 앞',
  zone_id: 'PZ001',
  zone_name: '중앙',
  period_start: P30,
  reason: '넘쳐 보입니다\n둘째 줄',
  status: 'RECEIVED',
  result: null,
  handle_reason: null,
  handled_at: null,
  created_at: '2026-11-30 13:00:00',
  version: 1,
  requested: {
    period: { start: P30, end: '2026-11-30 12:00:00' },
    state: 'OVER',
    measured_at: '2026-11-30 11:50:00',
    fill_pct: '91.255',
    threshold_pct: '85.00',
  },
}

const user1 = { id: 5, login_id: 'user_1', display_name: '사용자일' }
const admin1 = { id: 2, login_id: 'admin_1', display_name: '관리자일' }

const detail: AdminInspectionDetail = {
  ...received,
  status: 'REVIEWING',
  version: 2,
  requester: user1,
  handler: null,
  current: {
    period: { start: '2026-12-01 00:00:00', end: '2026-12-01 12:00:00' },
    state: 'NORMAL',
    measured_at: '2026-12-01 11:40:00',
    fill_pct: '12.5',
    threshold_pct: '85',
  },
  logs: [
    { from_status: null, to_status: 'RECEIVED', result: null, reason: null, actor: user1, created_at: '2026-11-30 13:00:00' },
    {
      from_status: 'RECEIVED',
      to_status: 'REVIEWING',
      result: null,
      reason: null,
      actor: admin1,
      created_at: '2026-11-30 13:05:00',
    },
  ],
}

function search(path: string): URLSearchParams {
  return new URLSearchParams(path.split('?')[1] ?? '')
}

// ── 주소의 조건(설계 5.2절) ──

test('내 점검 요청: 상태와 쪽을 주소에 남기고 그대로 다시 읽는다. 빈 값과 1쪽은 적지 않는다', () => {
  assert.equal(requestsPath({ status: '', page: '' }), '/requests')
  assert.equal(requestsPath({ status: 'RECEIVED', page: '1' }), '/requests?status=RECEIVED')
  const path = requestsPath({ status: 'DONE', page: '3' })
  assert.equal(path, '/requests?status=DONE&page=3')
  assert.deepEqual(readRequestFilter(search(path)), { status: 'DONE', page: '3' })
  assert.deepEqual(requestsQuery(readRequestFilter(search(path))), { status: 'DONE', page: '3' })
  assert.deepEqual(requestsQuery({ status: '', page: '' }), {})
})

test('조치 요청 관리: 검색어·상태·쪽을 주소에 남긴다. 조회 단추는 처음 쪽부터', () => {
  const filter = { q: 'b00 시청', status: 'REVIEWING', page: '2' }
  const path = actionsPath(filter)
  assert.deepEqual(readActionFilter(search(path)), filter)
  assert.deepEqual(actionsQuery(filter), { q: 'b00 시청', status: 'REVIEWING', page: '2' })
  assert.equal(actionsPath(firstPage(filter)), '/admin/inspections?q=b00+%EC%8B%9C%EC%B2%AD&status=REVIEWING')
  assert.equal(actionsPath({ q: '', status: '', page: '' }), '/admin/inspections')
  assert.equal(actionPath(11), '/admin/inspections/11')
})

test('목록 조회는 설계 4.4절의 이름으로 보낸다. 내 것은 /api/inspections, 관리자는 /api/admin/inspections', async () => {
  const page = { items: [received], total: 1, page: 1, size: 20 }
  serve({
    'GET /api/inspections?status=RECEIVED': { status: 200, body: page },
    'GET /api/admin/inspections?q=B001&page=2': { status: 200, body: { ...page, page: 2 } },
    'GET /api/admin/inspections/11': { status: 200, body: detail },
  })
  assert.deepEqual(await fetchMyInspections({ status: 'RECEIVED' }), page)
  assert.equal((await fetchActions({ q: 'B001', page: '2' })).page, 2)
  assert.equal((await fetchAction('11')).requested.fill_pct, '91.255')
  assert.deepEqual(
    calls.map((call) => `${call.method} ${call.path}`),
    ['GET /api/inspections?status=RECEIVED', 'GET /api/admin/inspections?q=B001&page=2', 'GET /api/admin/inspections/11'],
  )
})

test('상태 거르기는 설계 3.5절의 다섯 상태를 이 순서로 보인다', () => {
  assert.deepEqual(REQUEST_STATUS_OPTIONS, ['RECEIVED', 'REVIEWING', 'DONE', 'HELD', 'CANCELLED'])
  assert.deepEqual(REQUEST_STATUS_OPTIONS.map(statusText), ['접수', '검토 중', '완료', '보류', '취소'])
  assert.equal(statusText('ODD'), 'ODD')
  assert.equal(resultText(null), '–')
  assert.equal(resultText('NEED_CHECK'), '현장 확인 필요')
})

// ── 상태마다 보이는 단추 ──

test('취소 단추는 접수일 때만 보인다(Q-83)', () => {
  assert.deepEqual(
    REQUEST_STATUS_OPTIONS.filter(canCancel),
    ['RECEIVED'],
  )
})

test('관리자 단추: 접수는 검토 시작, 검토 중은 완료·보류, 끝난 요청(완료·보류·취소)은 없음(Q-27)', () => {
  assert.deepEqual(
    Object.fromEntries(REQUEST_STATUS_OPTIONS.map((status) => [status, handleStep(status)])),
    { RECEIVED: 'START', REVIEWING: 'FINISH', DONE: 'NONE', HELD: 'NONE', CANCELLED: 'NONE' },
  )
})

test('수거함 상세의 점검 요청 칸: 사용자만, 가장 최근 기간만, 처리 중인 요청이 있으면 막음(FR-13, Q-28·41·95)', () => {
  const base = { isUser: true, canCreate: true, isLatestPeriod: true, myStatus: null }
  assert.equal(requestFormState(base), 'FORM')
  assert.equal(requestFormState({ ...base, isUser: false }), 'HIDDEN')
  assert.equal(requestFormState({ ...base, canCreate: false }), 'HIDDEN')
  assert.equal(requestFormState({ ...base, isLatestPeriod: false }), 'NOT_LATEST')
  assert.equal(requestFormState({ ...base, myStatus: 'RECEIVED' }), 'OPEN')
  assert.equal(requestFormState({ ...base, myStatus: 'REVIEWING' }), 'OPEN')
  // 보류나 완료, 취소면 새로 요청할 수 있다(Q-28, Q-83).
  for (const status of ['DONE', 'HELD', 'CANCELLED']) {
    assert.equal(requestFormState({ ...base, myStatus: status }), 'FORM')
    assert.equal(isOpen(status), false)
  }
})

test('수거함 상세의 요청 칸은 점검 요청 메뉴를 쓸 수 있는 사용자에게만 보인다(Q-179, Q-118)', () => {
  const base = { isUser: true, canAccess: true, canRead: true }
  assert.equal(showsRequestCard(base), true)
  // 관리자에게는 보이지 않는다.
  assert.equal(showsRequestCard({ ...base, isUser: false }), false)
  // 메뉴가 꺼졌으면 메뉴 목록에 없어 접근·조회가 모두 없다. 서버는 이때 my_request를 null로 준다.
  assert.equal(showsRequestCard({ ...base, canAccess: false, canRead: false }), false)
  // 접근권이나 조회권 하나만 없어도 쓸 수 없는 메뉴다. 요청이 있어도 “없음”으로 보이지 않게 칸을 숨긴다.
  assert.equal(showsRequestCard({ ...base, canAccess: false }), false)
  assert.equal(showsRequestCard({ ...base, canRead: false }), false)
})

// ── 결과 고르기의 짝(Q-26) ──

test('완료는 수거 필요·현장 확인 필요, 보류는 보류 중만 고를 수 있다', () => {
  assert.deepEqual(resultChoices('DONE'), ['NEED_COLLECT', 'NEED_CHECK'])
  assert.deepEqual(resultChoices('HELD'), ['ON_HOLD'])
  assert.deepEqual(resultChoices(''), [])
  assert.deepEqual(resultChoices('REVIEWING'), [])
})

test('처리 상태를 바꾸면 짝이 맞지 않는 결과는 지우고, 하나뿐이면 고른다. 쓴 사유는 그대로', () => {
  let draft: FinishDraft = { ...EMPTY_FINISH, reason: '현장 확인함' }
  draft = chooseFinishStatus(draft, 'DONE')
  assert.deepEqual(draft, { status: 'DONE', result: '', reason: '현장 확인함' })
  draft = { ...draft, result: 'NEED_CHECK' }
  draft = chooseFinishStatus(draft, 'DONE')
  assert.equal(draft.result, 'NEED_CHECK')
  draft = chooseFinishStatus(draft, 'HELD')
  assert.deepEqual(draft, { status: 'HELD', result: 'ON_HOLD', reason: '현장 확인함' })
  draft = chooseFinishStatus(draft, 'DONE')
  assert.deepEqual(draft, { status: 'DONE', result: '', reason: '현장 확인함' })
})

test('보내는 것: 검토 시작은 상태만, 완료·보류는 결과와 사유. 고르지 않은 결과는 보내지 않는다', () => {
  assert.deepEqual(startBody(3), { version: 3, status: 'REVIEWING' })
  assert.equal(finishBody(3, EMPTY_FINISH), null)
  assert.deepEqual(finishBody(3, { status: 'DONE', result: 'NEED_COLLECT', reason: '가득 참' }), {
    version: 3,
    status: 'DONE',
    result: 'NEED_COLLECT',
    reason: '가득 참',
  })
  // 빈 사유와 고르지 않은 결과는 서버가 400으로 알린다.
  assert.deepEqual(finishBody(4, { status: 'HELD', result: '', reason: '' }), { version: 4, status: 'HELD', reason: '' })
})

test('검토 시작의 이유는 비워도 되고, 쓰면 reason으로 보낸다(Q-170). 빈칸뿐이면 보내지 않는다', () => {
  assert.deepEqual(startBody(3, ''), { version: 3, status: 'REVIEWING' })
  assert.deepEqual(startBody(3, '   \n '), { version: 3, status: 'REVIEWING' })
  assert.deepEqual(startBody(3, ' 현장 담당에게 물어봄 '), { version: 3, status: 'REVIEWING', reason: ' 현장 담당에게 물어봄 ' })
  assert.equal(START_REASON_NOTE, '요청한 사용자에게는 보이지 않습니다')
  // 저장했으면 비우고, 실패하면 쓴 이유를 남긴다. 완료·보류의 저장은 검토 시작 칸을 건드리지 않는다.
  const sent = startBody(3, '물어봄')
  assert.equal(startReasonAfterSave('물어봄', sent, true), '')
  assert.equal(startReasonAfterSave('물어봄', sent, false), '물어봄')
  assert.equal(startReasonAfterSave('물어봄', { version: 4, status: 'DONE', result: 'NEED_CHECK', reason: 'x' }, true), '물어봄')
})

test('검토 시작의 이유가 500자를 넘으면 서버의 400이 이유 칸에 보인다', async () => {
  serve({
    'PATCH /api/admin/inspections/11': {
      status: 400,
      body: { code: 'VALIDATION_ERROR', message: '사유는 500자까지 쓸 수 있습니다', field: 'reason' },
    },
  })
  const long = '가'.repeat(501)
  const error = await fails(handleAction(11, startBody(1, long)))
  assert.deepEqual(calls[0]?.body, { version: 1, status: 'REVIEWING', reason: long })
  assert.equal(fieldMessage(error, 'reason'), '사유는 500자까지 쓸 수 있습니다')
  assert.deepEqual(otherMessages(error, ['reason']), [])
})

// ── 서버 부르기 ──

test('점검 요청은 수거함·기간·사유를 CSRF 토큰과 함께 보낸다', async () => {
  serve({ 'POST /api/inspections': { status: 201, body: received } })
  assert.equal((await createInspection('B001', P30, '넘쳐 보입니다')).id, 11)
  assert.deepEqual(calls[0], {
    method: 'POST',
    path: '/api/inspections',
    body: { bin_id: 'B001', period_start: P30, reason: '넘쳐 보입니다' },
    csrf: 't1',
  })
})

test('사유 빈칸(REASON_REQUIRED)과 500자 넘음은 사유 칸 아래에 보인다', async () => {
  serve({
    'POST /api/inspections': { status: 400, body: { code: 'REASON_REQUIRED', message: '사유를 입력하세요' } },
  })
  const empty = await fails(createInspection('B001', P30, ''))
  assert.equal(fieldMessage(empty, 'reason'), '사유를 입력하세요')
  assert.deepEqual(otherMessages(empty, ['reason']), [])

  serve({
    'POST /api/inspections': {
      status: 400,
      body: { code: 'VALIDATION_ERROR', message: '사유는 500자까지 쓸 수 있습니다', field: 'reason' },
    },
  })
  const long = await fails(createInspection('B001', P30, '가'.repeat(501)))
  assert.equal(fieldMessage(long, 'reason'), '사유는 500자까지 쓸 수 있습니다')
  assert.equal(reasonCount('가'.repeat(501)), '501 / 500자')
})

test('처리 중인 요청이 있으면(DUPLICATE_REQUEST) 문구만 보이고, 지난 기간이면(NEWER_RESULT) 새 결과 단추를 보인다', async () => {
  serve({
    'POST /api/inspections': { status: 409, body: { code: 'DUPLICATE_REQUEST', message: '이미 처리 중인 요청이 있습니다' } },
  })
  const duplicate = await fails(createInspection('B001', P30, '또'))
  assert.deepEqual(otherMessages(duplicate, ['reason']), ['이미 처리 중인 요청이 있습니다'])
  assert.equal(isNewerResult(duplicate), false)

  serve({
    'POST /api/inspections': {
      status: 409,
      body: { code: 'NEWER_RESULT', message: '더 새로운 결과가 있습니다. 다시 확인해 주세요' },
    },
  })
  const newer = await fails(createInspection('B001', P30, '쓴 사유'))
  assert.equal(isNewerResult(newer), true)
  assert.equal(isConflict(newer), false)
  // 새 결과로 갈 때 쓴 사유를 넘기고, 받은 화면이 그것으로 시작한다.
  assert.equal(draftFromState({ requestDraft: '쓴 사유' }), '쓴 사유')
  assert.equal(draftFromState(null), '')
  assert.equal(draftFromState({ requestDraft: 3 }), '')
})

test('취소는 version을 보내고, 검토를 시작한 뒤면 409와 지금 상태를 보이고 목록을 다시 부른다(더-04)', async () => {
  serve({ 'POST /api/inspections/11/cancel': { status: 200, body: { ...received, status: 'CANCELLED', version: 2 } } })
  assert.equal((await cancelInspection(11, 1)).status, 'CANCELLED')
  assert.deepEqual(calls[0]?.body, { version: 1 })
  assert.equal(calls[0]?.csrf, 't1')

  serve({
    'POST /api/inspections/11/cancel': {
      status: 409,
      body: {
        code: 'STATUS_NOT_ALLOWED',
        message: '지금 상태에서는 취소할 수 없습니다',
        current: { id: 11, status: 'REVIEWING', result: null, handle_reason: null, handled_at: null, version: 2 },
      },
    },
  })
  const late = await fails(cancelInspection(11, 1))
  assert.equal(reloadsAfterCancel(late), true)
  assert.equal(currentStatusText(late.current), '검토 중')
  assert.equal(reloadsAfterCancel(new ApiError(0, 'NETWORK', { message: MESSAGES.NETWORK })), false)
})

test('두 관리자가 함께 처리하면 늦은 쪽은 409와 지금 상태. 쓴 사유는 남는다(S-13)', async () => {
  const draft: FinishDraft = { status: 'DONE', result: 'NEED_COLLECT', reason: '쓴 사유' }
  const body = finishBody(2, draft)!
  serve({
    'PATCH /api/admin/inspections/11': {
      status: 409,
      body: {
        code: 'VERSION_CONFLICT',
        message: '다른 사람이 먼저 바꿨습니다',
        current: { id: 11, status: 'HELD', result: 'ON_HOLD', handle_reason: '먼저 봄', handled_at: '2026-11-30 13:10:00', version: 3 },
      },
    },
  })
  const error = await fails(handleAction(11, body))
  assert.deepEqual(calls[0]?.body, { version: 2, status: 'DONE', result: 'NEED_COLLECT', reason: '쓴 사유' })
  assert.equal(isConflict(error), true)
  assert.equal(currentStatusText(error.current), '보류 (보류 중)')
  assert.deepEqual(otherMessages(error, ['status', 'result', 'reason']), ['다른 사람이 먼저 바꿨습니다'])
  assert.equal(finishAfterSave(draft, body, false), draft)
  // 저장했을 때만 비운다. 검토 시작은 완료·보류의 쓰기를 건드리지 않는다.
  assert.deepEqual(finishAfterSave(draft, body, true), EMPTY_FINISH)
  assert.equal(finishAfterSave(draft, startBody(1), true), draft)
})

test('허용되지 않은 상태 변경도 409와 지금 상태. 지금 상태가 글자로 와도 읽는다', async () => {
  serve({
    'PATCH /api/admin/inspections/11': {
      status: 409,
      body: { code: 'STATUS_NOT_ALLOWED', message: '지금 상태에서는 바꿀 수 없습니다', current: 'DONE' },
    },
  })
  const error = await fails(handleAction(11, startBody(1)))
  assert.equal(isConflict(error), true)
  assert.equal(currentStatusText(error.current), '완료')
  assert.equal(currentStatusText({ nothing: 1 }), undefined)
  assert.equal(currentStatusText(null), undefined)
})

test('결과를 안 고름(RESULT_REQUIRED)과 짝이 틀림(RESULT_MISMATCH)은 결과 칸, 처리 사유 빈칸은 사유 칸에 보인다', async () => {
  const cases = [
    ['RESULT_REQUIRED', '처리 결과를 골라 주세요', 'result'],
    ['RESULT_MISMATCH', '이 상태에서는 고를 수 없는 처리 결과입니다', 'result'],
    ['REASON_REQUIRED', '완료나 보류로 바꾸려면 사유를 입력하세요', 'reason'],
  ] as const
  for (const [code, message, field] of cases) {
    serve({ 'PATCH /api/admin/inspections/11': { status: 400, body: { code, message } } })
    const error = await fails(handleAction(11, { version: 2, status: 'DONE', reason: '' }))
    assert.equal(fieldMessage(error, field), message, code)
    assert.deepEqual(otherMessages(error, ['status', 'result', 'reason']), [], code)
  }
})

test('처리를 보냈는데 답을 받지 못하면 RESULT_UNKNOWN이고 저절로 다시 보내지 않는다', async () => {
  serve({})
  const error = await fails(handleAction(11, startBody(1)))
  assert.equal(error.code, 'RESULT_UNKNOWN')
  assert.equal(error.message, MESSAGES.RESULT_UNKNOWN)
  assert.equal(calls.length, 1)
  assert.equal(isConflict(error), false)

  calls = []
  const cancel = await fails(cancelInspection(11, 1))
  assert.equal(cancel.code, 'RESULT_UNKNOWN')
  assert.equal(calls.length, 1)
})

// ── 조치 요청 상세의 표 ──

test('요청할 때 값과 지금 값을 나란히 보인다(Q-29). 지금 값이 없으면 지금 칸은 “–”', () => {
  assert.deepEqual(valueRows(detail), [
    ['기간 시작', P30, '2026-12-01 00:00:00'],
    ['센서 상태', '▲ 초과', '● 정상'],
    ['적재율', '91.26%', '12.50%'],
    ['경보 기준', '85%', '85%'],
    ['측정 시각', '2026-11-30 11:50:00', '2026-12-01 11:40:00'],
  ])
  const unknown = {
    requested: { ...detail.requested, state: 'UNKNOWN', fill_pct: null, measured_at: null },
    current: null,
  } as const
  assert.deepEqual(valueRows(unknown), [
    ['기간 시작', P30, '–'],
    ['센서 상태', '? 미확인', '–'],
    ['적재율', '–', '–'],
    ['경보 기준', '85%', '–'],
    ['측정 시각', '–', '–'],
  ])
})

test('처리 기록: 처음 접수한 줄은 앞 상태가 없다. 사람은 이름과 아이디', () => {
  assert.deepEqual(detail.logs.map(logChangeText), ['접수', '접수 → 검토 중'])
  assert.equal(personText(admin1), '관리자일 admin_1')
  assert.equal(personText(null), '–')
})

test('상세에서 요청이 없어지면(404) 온 목록의 조건 그대로 돌아간다. 다른 곳에서 왔으면 처음 목록', () => {
  const list = actionsPath({ q: 'B001', status: 'RECEIVED', page: '2' })
  assert.equal(listToReturn({ fromList: true, list }), list)
  assert.equal(listToReturn({ fromList: true, list: '/elsewhere' }), '/admin/inspections')
  assert.equal(listToReturn(null), '/admin/inspections')
})

test('디자인점검 D-14: 사유가 500자를 넘을 때만 글자 수를 경고 모양으로(글자 수는 낱자로 셈)', () => {
  assert.equal(reasonOver(''), false)
  assert.equal(reasonOver('가'.repeat(500)), false)
  assert.equal(reasonOver('가'.repeat(501)), true)
  // 그림 글자 하나는 한 글자로 센다(reasonCount와 같은 셈)
  assert.equal(reasonOver('😀'.repeat(500)), false)
  assert.equal(reasonCount('😀'.repeat(500)), '500 / 500자')
  assert.equal(reasonOver(`${'가'.repeat(500)}😀`), true)
})
