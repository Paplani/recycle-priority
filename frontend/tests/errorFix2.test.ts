// 오류·디자인 점검 뒤 사용자 결정(2026-12-09 Q-202~214) 가운데 사용자 화면·공통의 규칙 시험.
// 문구는 확정 문구표(글자 그대로)와 견준다. 화면에서 보는 것은 tests/errorFix2Screen.test.ts.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, fieldMessage, noAnswerError, otherMessages, withUnknownResultMessage } from '../src/api/errors.ts'
import { inquiryLine, MESSAGES, optionsFailedMessage } from '../src/api/messages.ts'
import { fixListFilter, type ListFilter } from '../src/lib/bins.ts'
import { formatKst, formatKstTime } from '../src/lib/format.ts'
import { failedOptionsOf } from '../src/lib/options.ts'
import { fixedPage, lastPage, pageBeyond } from '../src/lib/paging.ts'
import { clearedByInputError, clearsPassword } from '../src/lib/password.ts'
import { arrivedByFallback, keptRoute, nextFallback, periodRoute, withLatestPeriod } from '../src/lib/periodGate.ts'
import { placeRawError, rawFieldNames, RAW_TABS } from '../src/lib/raw.ts'

// ---- 확정 문구표의 글자 ----

test('오류점검 R-20(Q-202): 서버 오류 아래 줄은 “문의 번호: (번호) (계속 안 되면 이 번호를 관리자에게 알려 주세요)”', () => {
  assert.equal(inquiryLine('a1b2c3'), '문의 번호: a1b2c3 (계속 안 되면 이 번호를 관리자에게 알려 주세요)')
})

test('확정 문구표의 화면 문구는 글자 그대로다(Q-203·Q-204·Q-205·Q-206·Q-209)', () => {
  assert.equal(MESSAGES.SIGNUP_UNKNOWN, '가입됐는지 알 수 없습니다. 로그인해 보세요.')
  assert.equal(MESSAGES.PASSWORD_UNKNOWN, '바뀌었는지 알 수 없습니다. 새 비밀번호로 로그인되는지 확인해 주세요.')
  assert.equal(MESSAGES.PASSWORD_AGAIN, '비밀번호를 다시 입력해 주세요')
  assert.equal(MESSAGES.NO_SCREEN, '없는 화면입니다. 주소를 확인해 주세요')
  assert.equal(MESSAGES.PERIOD_FALLBACK, '그 기간의 결과가 없어 가장 최근 기간을 보여 줍니다.')
  assert.equal(MESSAGES.NO_RESULT, '반영된 결과가 없습니다')
  assert.equal(MESSAGES.NO_RESULT_WAIT, '관리자가 결과를 반영하면 볼 수 있습니다.')
  assert.equal(MESSAGES.DATE_AGAIN, '날짜를 다시 골라 주세요')
})

test('오류점검 R-7(Q-206): 선택지 실패 문구는 구역만·기간만·둘 다로 나뉜다', () => {
  assert.equal(optionsFailedMessage(false, true), '구역 목록을 불러오지 못했습니다')
  assert.equal(optionsFailedMessage(true, false), '기간 목록을 불러오지 못했습니다')
  assert.equal(optionsFailedMessage(true, true), '기간·구역 목록을 불러오지 못했습니다')
})

// ---- Q-205 반영되지 않은 기간 ----

const PERIOD = '2026-11-30 00:00:00'
const OLD = '2026-11-29 00:00:00'
const answer = (over: Partial<Parameters<typeof periodRoute>[1]> = {}) => ({
  data: [{ start: PERIOD }, { start: OLD }] as { start: string }[] | undefined,
  error: null as unknown,
  isFetching: false,
  fresh: true,
  ...over,
})

test('오류점검 R-8(Q-205) periodRoute: 반영된 기간이면 그 화면을 그린다', () => {
  assert.equal(periodRoute(PERIOD, answer()), 'view')
  assert.equal(periodRoute(OLD, answer()), 'view')
  // 받아 둔 옛 목록에 있어도 그린다(기다리지 않음)
  assert.equal(periodRoute(OLD, answer({ fresh: false, isFetching: true })), 'view')
})

test('오류점검 R-8(Q-205) periodRoute: 기간이 없거나 새로 받은 목록에 없으면 가장 새 기간으로(first)', () => {
  assert.equal(periodRoute('', answer()), 'first')
  assert.equal(periodRoute('', answer({ data: undefined, isFetching: true })), 'first')
  assert.equal(periodRoute('2026-01-01 00:00:00', answer()), 'first')
  // 반영된 것이 하나도 없음
  assert.equal(periodRoute('2026-01-01 00:00:00', answer({ data: [] })), 'first')
})

test('오류점검 R-8(Q-205) periodRoute: 옛 목록만으로는 반영되지 않았다고 정하지 않고 기다린다', () => {
  assert.equal(periodRoute('2026-01-01 00:00:00', answer({ fresh: false, isFetching: true })), 'wait')
  assert.equal(periodRoute('2026-01-01 00:00:00', answer({ data: undefined, isFetching: true, fresh: false })), 'wait')
})

test('오류점검 R-8(Q-205) periodRoute: 기간 목록을 받지 못했으면 가르지 않고 그 기간의 화면을 그린다(화면이 오류를 알림)', () => {
  const failed = new ApiError(500, 'INTERNAL_ERROR', { message: MESSAGES.LOAD_FAILED, trace_id: 't1' })
  assert.equal(periodRoute(PERIOD, answer({ data: undefined, error: failed, fresh: false })), 'view')
  assert.equal(periodRoute('2026-01-01 00:00:00', answer({ data: undefined, error: failed, fresh: false })), 'view')
  // 다시 받는 중이면 기다린다(이미 그린 화면을 지우지 않는 것은 PeriodGate의 keptRoute)
  assert.equal(periodRoute('2026-01-01 00:00:00', answer({ data: undefined, error: failed, isFetching: true, fresh: false })), 'wait')
})

test('오류점검 R-8(Q-205) keptRoute: 이미 그린 기간은 기간 목록을 다시 받는 동안 지우지 않는다(끝없이 다시 부르지 않게)', () => {
  assert.equal(keptRoute('wait', PERIOD, PERIOD), 'view')
  // 처음 연 기간이나 다른 기간이면 기다린다
  assert.equal(keptRoute('wait', null, PERIOD), 'wait')
  assert.equal(keptRoute('wait', OLD, PERIOD), 'wait')
  // 다시 받은 뒤 반영되지 않은 기간이면 옮긴다
  assert.equal(keptRoute('first', PERIOD, PERIOD), 'first')
  assert.equal(keptRoute('view', null, PERIOD), 'view')
})

test('오류점검 R-8(Q-205) nextFallback: 옮겨 온 기간은 기억하고, 같은 기간이면 남기고, 다른 기간을 고르면 지운다', () => {
  assert.equal(nextFallback(true, null, PERIOD), PERIOD)
  // 같은 기간에서 주소의 다른 조건만 바뀜(옮겨 온 표시는 사라짐)
  assert.equal(nextFallback(false, PERIOD, PERIOD), PERIOD)
  // 다른 기간을 고름
  assert.equal(nextFallback(false, PERIOD, OLD), null)
  // 처음부터 반영된 기간을 엶
  assert.equal(nextFallback(false, null, PERIOD), null)
})

test('오류점검 R-8(Q-205) arrivedByFallback·withLatestPeriod: 표시를 읽고, 기간만 바꾸고 다른 조건은 둔다', () => {
  assert.equal(arrivedByFallback({ periodFallback: true }), true)
  assert.equal(arrivedByFallback({ auto: false }), false)
  assert.equal(arrivedByFallback(null), false)
  const params = new URLSearchParams({ period: '2026-01-01 00:00:00', zone: 'PZ005', page: '2' })
  const next = withLatestPeriod(params, PERIOD)
  assert.equal(next.get('period'), PERIOD)
  assert.equal(next.get('zone'), 'PZ005')
  assert.equal(next.get('page'), '2')
  // 받은 것은 바꾸지 않는다
  assert.equal(params.get('period'), '2026-01-01 00:00:00')
})

// ---- Q-206 쪽 번호·정렬 ----

test('오류점검 R-34(Q-206) fixedPage: 1 이상의 정수가 아니면 1쪽(빈 글자)', () => {
  for (const bad of ['', '0', '-1', 'abc', '1.5', '01', ' 2', '2a', '1e3']) assert.equal(fixedPage(bad), '', bad)
  assert.equal(fixedPage('1'), '')
  assert.equal(fixedPage('2'), '2')
  assert.equal(fixedPage('999999'), '999999')
})

test('오류점검 R-35(Q-206) fixedPage: 아주 큰 쪽은 999999로 줄여 묻는다(그 뒤 마지막 쪽으로 옮김)', () => {
  assert.equal(fixedPage('1000000'), '999999')
  assert.equal(fixedPage('99999999999999999999999'), '999999')
})

test('오류점검 R-35(Q-206) pageBeyond: 마지막 쪽보다 크면 마지막 쪽, 아니면 null. 건수 0이면 마지막 쪽은 1', () => {
  assert.equal(lastPage({ total: 45, size: 20 }), 3)
  assert.equal(lastPage({ total: 0, size: 20 }), 1)
  assert.equal(pageBeyond('5', { total: 45, size: 20 }), 3)
  assert.equal(pageBeyond('3', { total: 45, size: 20 }), null)
  assert.equal(pageBeyond('', { total: 45, size: 20 }), null)
  assert.equal(pageBeyond('2', { total: 0, size: 20 }), 1)
  assert.equal(pageBeyond('999999', { total: 21, size: 20 }), 2)
})

const LIST: ListFilter = { period: PERIOD, q: '', zone: 'PZ005', type: '', state: 'OVER', sort: '', order: '', page: '' }

test('오류점검 R-34(Q-206) fixListFilter: 맞는 정렬·순서·쪽은 그대로', () => {
  assert.deepEqual(fixListFilter({ ...LIST, sort: 'fill_pct', order: 'desc', page: '3' }), {
    ...LIST,
    sort: 'fill_pct',
    order: 'desc',
    page: '3',
  })
  assert.deepEqual(fixListFilter(LIST), LIST)
})

test('오류점검 R-34(Q-206) fixListFilter: 틀린 정렬이나 순서는 기본 정렬로, 그때 쪽도 1쪽. 다른 조건은 그대로', () => {
  assert.deepEqual(fixListFilter({ ...LIST, sort: 'zzz', order: 'desc', page: '3' }), { ...LIST, sort: '', order: 'desc', page: '' })
  assert.deepEqual(fixListFilter({ ...LIST, sort: 'bin_id', order: 'up', page: '3' }), { ...LIST, sort: 'bin_id', order: '', page: '' })
})

test('오류점검 R-34(Q-206) fixListFilter: 틀린 쪽 번호만 1쪽으로', () => {
  assert.deepEqual(fixListFilter({ ...LIST, sort: 'bin_id', page: 'x' }), { ...LIST, sort: 'bin_id', page: '' })
  assert.deepEqual(fixListFilter({ ...LIST, page: '0' }), LIST)
  assert.deepEqual(fixListFilter({ ...LIST, page: '1' }), LIST)
})

// ---- Q-206 선택지 실패 ----

test('오류점검 R-7(Q-206) failedOptionsOf: 실패한 선택지에 어느 것인지를 붙인다(400·받아 둔 것은 뺌)', () => {
  const trouble = new ApiError(500, 'INTERNAL_ERROR', { message: MESSAGES.LOAD_FAILED, trace_id: 'z1' })
  const ok = { data: [], error: null }
  const failed = { data: undefined, error: trouble }
  assert.deepEqual(
    failedOptionsOf({ periods: ok, zones: failed }).map((item) => item.which),
    ['zones'],
  )
  assert.deepEqual(
    failedOptionsOf({ periods: failed, zones: failed }).map((item) => item.which),
    ['periods', 'zones'],
  )
  const picked = failedOptionsOf({ periods: failed, zones: ok })
  assert.equal(picked[0]!.query, failed)
  assert.equal(picked[0]!.error, trouble)
  const bad = new ApiError(400, 'INVALID_DATETIME', { message: '형식', field: 'period_start' })
  assert.deepEqual(failedOptionsOf({ periods: ok, zones: { data: undefined, error: bad } }), [])
  assert.deepEqual(failedOptionsOf({ periods: ok, zones: { data: [{}], error: trouble } }), [])
})

// ---- Q-206 (마지막 HH:mm:ss) ----

test('오류점검 R-36(Q-206) formatKstTime: 한국시간 HH:mm:ss만', () => {
  // 2026-12-09 03:47:22 UTC = 12:47:22 KST
  const at = Date.UTC(2026, 11, 9, 3, 47, 22)
  assert.equal(formatKstTime(at), '12:47:22')
  assert.equal(formatKst(at).slice(11), formatKstTime(at))
  // 날짜가 넘어가도 시각만
  assert.equal(formatKstTime(Date.UTC(2026, 11, 9, 15, 0, 5)), '00:00:05')
})

// ---- Q-203 가입·비밀번호 변경의 답 못 받음 ----

test('오류점검 R-9(Q-203) withUnknownResultMessage: 답을 못 받은 것(RESULT_UNKNOWN)만 문구를 바꾼다', async () => {
  const unknown = await withUnknownResultMessage(Promise.reject(noAnswerError(true)), MESSAGES.SIGNUP_UNKNOWN).then(
    () => assert.fail('실패해야 함'),
    (error: ApiError) => error,
  )
  assert.equal(unknown.status, 0)
  assert.equal(unknown.code, 'RESULT_UNKNOWN')
  assert.equal(unknown.message, '가입됐는지 알 수 없습니다. 로그인해 보세요.')

  const changed = await withUnknownResultMessage(Promise.reject(noAnswerError(true)), MESSAGES.PASSWORD_UNKNOWN).catch(
    (error: ApiError) => error,
  )
  assert.equal((changed as ApiError).message, '바뀌었는지 알 수 없습니다. 새 비밀번호로 로그인되는지 확인해 주세요.')
})

test('오류점검 R-9(Q-203) withUnknownResultMessage: 보내지 않은 것(NETWORK)·400·다른 오류는 그대로 던지고, 성공은 그대로 돌려준다', async () => {
  const network = noAnswerError(false)
  assert.equal(await withUnknownResultMessage(Promise.reject(network), 'x').catch((error) => error), network)
  const bad = new ApiError(400, 'VALIDATION_ERROR', { message: '입력값을 확인해 주세요', field: 'login_id' })
  assert.equal(await withUnknownResultMessage(Promise.reject(bad), 'x').catch((error) => error), bad)
  const other = new TypeError('다른 오류')
  assert.equal(await withUnknownResultMessage(Promise.reject(other), 'x').catch((error) => error), other)
  assert.deepEqual(await withUnknownResultMessage(Promise.resolve({ id: 1 }), 'x'), { id: 1 })
})

// ---- Q-204 비운 비밀번호 칸 ----

const err = (status: number, code = 'X') => new ApiError(status, code, { message: '문구' })

test('오류점검 R-29(Q-204) clearedByInputError: 가입·회원 등록은 400·409로 비울 때만 안내, 500·답 못 받음은 아님', () => {
  assert.equal(clearedByInputError(null, clearsPassword.signup), false)
  assert.equal(clearedByInputError(err(400, 'VALIDATION_ERROR'), clearsPassword.signup), true)
  assert.equal(clearedByInputError(err(409, 'DUPLICATE_EMAIL'), clearsPassword.signup), true)
  assert.equal(clearedByInputError(err(500, 'INTERNAL_ERROR'), clearsPassword.signup), false)
  assert.equal(clearedByInputError(err(0, 'RESULT_UNKNOWN'), clearsPassword.signup), false)
  assert.equal(clearedByInputError(err(403, 'CSRF_INVALID'), clearsPassword.signup), false)
})

test('오류점검 R-29(Q-204) clearedByInputError: 비밀번호 변경은 400만(409는 칸을 비우지 않음)', () => {
  assert.equal(clearedByInputError(err(400, 'CURRENT_PASSWORD_MISMATCH'), clearsPassword.change), true)
  assert.equal(clearedByInputError(err(409, 'X'), clearsPassword.change), false)
  assert.equal(clearedByInputError(err(500, 'INTERNAL_ERROR'), clearsPassword.change), false)
  assert.equal(clearedByInputError(err(0, 'RESULT_UNKNOWN'), clearsPassword.change), false)
})

// ---- Q-209 별도 데이터 관리의 날짜 칸 ----

const BIN_TAB_FIELDS = rawFieldNames(RAW_TABS[0]!)

test('오류점검 R-17(Q-209) placeRawError: 날짜 칸의 INVALID_DATETIME은 그 칸 아래 “날짜를 다시 골라 주세요”', () => {
  const error = new ApiError(400, 'INVALID_DATETIME', {
    message: 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.',
    field: 'date_from',
  })
  const placed = placeRawError(error)!
  assert.equal(fieldMessage(placed, 'date_from'), '날짜를 다시 골라 주세요')
  assert.equal(fieldMessage(placed, 'date_to'), undefined)
  assert.deepEqual(otherMessages(placed, BIN_TAB_FIELDS), [])
  const to = placeRawError(new ApiError(400, 'INVALID_DATETIME', { message: '형식', field: 'date_to' }))!
  assert.equal(fieldMessage(to, 'date_to'), '날짜를 다시 골라 주세요')
})

test('오류점검 R-17(Q-209) placeRawError: 여러 칸 오류에서 두 날짜 칸 모두 바꾸고 다른 칸 문구는 그대로', () => {
  const error = new ApiError(400, 'VALIDATION_ERROR', {
    message: '형식 1',
    field: 'date_from',
    errors: [
      { field: 'date_from', message: '형식 1' },
      { field: 'date_to', message: '형식 2' },
      { field: 'fill_min', message: '조회 조건을 확인해 주세요: 적재율 최소' },
    ],
  })
  const placed = placeRawError(error)!
  assert.equal(fieldMessage(placed, 'date_from'), '날짜를 다시 골라 주세요')
  assert.equal(fieldMessage(placed, 'date_to'), '날짜를 다시 골라 주세요')
  assert.equal(fieldMessage(placed, 'fill_min'), '조회 조건을 확인해 주세요: 적재율 최소')
})

test('오류점검 R-17(Q-209) placeRawError: INVALID_PERIOD·날짜가 아닌 칸·400이 아닌 것은 그대로', () => {
  const period = placeRawError(new ApiError(400, 'INVALID_PERIOD', { message: '시작은 끝보다 빨라야 합니다' }))!
  assert.equal(fieldMessage(period, 'date_to'), '시작은 끝보다 빨라야 합니다')
  const other = placeRawError(new ApiError(400, 'INVALID_DATETIME', { message: '형식', field: 'measured_from' }))!
  assert.equal(other.message, '형식')
  const server = placeRawError(new ApiError(500, 'INTERNAL_ERROR', { message: MESSAGES.LOAD_FAILED, field: 'date_from', trace_id: 't' }))!
  assert.equal(server.message, MESSAGES.LOAD_FAILED)
  assert.equal(server.traceId, 't')
})
