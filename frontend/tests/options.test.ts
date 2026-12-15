// 목록·기간 비교의 기간·구역 선택지 조회만 실패했을 때(요구사항 6절, Q-180). 실패한 선택지 조회만 고른다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, noAnswerError, toApiError } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { failedOptions, zonesUnavailable } from '../src/lib/options.ts'

const trouble = (id: string) =>
  new ApiError(500, 'INTERNAL_ERROR', { message: MESSAGES.LOAD_FAILED, trace_id: id })
const badTime = () =>
  new ApiError(400, 'INVALID_DATETIME', { message: 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.', field: 'period_start' })

const ok = (name: string) => ({ name, data: [], error: null })
const failed = (name: string, error: ApiError) => ({ name, data: undefined, error })
const names = (...queries: { name: string; data: unknown; error: unknown }[]) =>
  failedOptions(queries).map((query) => query.name)

test('선택지 조회가 모두 되면 알리지 않는다', () => {
  assert.deepEqual(names(ok('periods'), ok('zones')), [])
})

test('구역 조회만 500이면 구역 조회만 고른다. 다시 시도는 이것만 다시 부른다', () => {
  const picked = failedOptions([ok('periods'), failed('zones', trouble('z1'))])
  assert.deepEqual(
    picked.map((query) => query.name),
    ['zones'],
  )
  const error = toApiError(picked[0]!.error)
  assert.equal(error.message, '데이터를 불러오지 못했습니다')
  assert.equal(error.traceId, 'z1')
})

test('기간 조회만 실패해도 고른다(기간 비교의 주소에 두 기간이 있을 때도)', () => {
  assert.deepEqual(names(failed('periods', trouble('p1')), ok('zones')), ['periods'])
})

test('둘 다 실패하면 둘 다 고른다', () => {
  assert.deepEqual(names(failed('periods', trouble('p1')), failed('zones', trouble('z1'))), ['periods', 'zones'])
})

test('연결이 끊겼으면 NETWORK 문구를 그대로 쓴다', () => {
  const picked = failedOptions([ok('periods'), failed('zones', noAnswerError(false))])
  assert.equal(picked.length, 1)
  assert.equal(toApiError(picked[0]!.error).message, '서버에 연결할 수 없습니다')
})

test('앞에서 받은 선택지가 남아 있으면 빈 선택지가 아니므로 고르지 않는다', () => {
  assert.deepEqual(names({ name: 'periods', data: [{ start: 'x' }], error: trouble('p1') }, ok('zones')), [])
})

test('400(조회 조건이 틀림)은 본 조회가 칸에 알리므로 고르지 않는다', () => {
  assert.deepEqual(names(ok('periods'), failed('zones', badTime())), [])
})

test('아직 받지 않았거나(불러오는 중) 부르지 않은 조회는 고르지 않는다', () => {
  assert.deepEqual(names({ name: 'periods', data: undefined, error: null }, { name: 'zones', data: undefined, error: null }), [])
})

test('오류점검 R-6: 구역 선택지를 받아 둔 것 없이 조회가 실패하면 구역 칸을 쓸 수 없게 둔다', () => {
  // 새 기간: 받아 둔 것이 없고 500·연결 끊김
  assert.equal(zonesUnavailable(failed('zones', trouble('z1'))), true)
  assert.equal(zonesUnavailable({ data: undefined, error: noAnswerError(false) }), true)
  // 받아 둔 선택지가 있으면(재조회만 실패) 그것을 쓴다
  assert.equal(zonesUnavailable({ data: { zones: [] }, error: trouble('z2') }), false)
  // 받았거나 아직 받는 중이면 그대로
  assert.equal(zonesUnavailable(ok('zones')), false)
  assert.equal(zonesUnavailable({ data: undefined, error: null }), false)
  // 400은 조회 조건이 틀린 것이라 같은 칸에 알린다(지금 그대로)
  assert.equal(zonesUnavailable(failed('zones', badTime())), false)
})
