import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, fieldMessage, otherMessages } from '../src/api/errors.ts'
import { placeErrors } from '../src/lib/dashboardErrors.ts'

const FORMAT = 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.'
const trouble = (id: string) =>
  new ApiError(500, 'INTERNAL_ERROR', { message: '데이터를 불러오지 못했습니다', trace_id: id })
const badTime = () => new ApiError(400, 'INVALID_DATETIME', { message: FORMAT, field: 'period_start' })
const badZone = () => new ApiError(400, 'INVALID_FILTER', { message: '조회 조건을 확인해 주세요: 구역', field: 'zone_id' })
const forbidden = () => new ApiError(403, 'FORBIDDEN', { message: '권한이 없습니다' })

const ok = { data: {}, error: null, isPending: false }
const waiting = { data: undefined, error: null, isPending: true }
const failed = (error: ApiError) => ({ data: undefined, error, isPending: false })
const refreshFailed = (error: ApiError) => ({ data: {}, error, isPending: false })
const ids = (main: Parameters<typeof placeErrors>[0], ...lists: Parameters<typeof placeErrors>[1]) => {
  const places = placeErrors(main, lists)
  return { field: places.field?.code, main: places.main?.traceId, list: places.list?.traceId }
}

test('조회가 모두 실패하면 본 화면의 오류 하나만 보인다', () => {
  assert.deepEqual(ids(failed(trouble('m')), failed(trouble('p')), failed(trouble('z'))), {
    field: undefined,
    main: 'm',
    list: undefined,
  })
})

test('하나만 실패하면 그 하나를 보인다', () => {
  assert.deepEqual(ids(failed(trouble('m')), ok, ok), { field: undefined, main: 'm', list: undefined })
  assert.deepEqual(ids(ok, ok, failed(trouble('z'))), { field: undefined, main: undefined, list: 'z' })
  assert.deepEqual(ids(ok, failed(trouble('p')), ok), { field: undefined, main: undefined, list: 'p' })
})

test('고르는 목록 둘이 실패해도 하나만 보인다', () => {
  assert.equal(ids(ok, failed(trouble('p')), failed(trouble('z'))).list, 'p')
})

test('본 화면의 답을 기다리는 동안에는 목록의 실패를 먼저 알리지 않는다', () => {
  assert.equal(ids(waiting, ok, failed(trouble('z'))).list, undefined)
})

test('시각 형식이 틀리면 칸에만 보인다. 오류 카드와 다시 시도는 없다', () => {
  const places = placeErrors(failed(badTime()), [ok, failed(badTime())])
  assert.deepEqual([places.main, places.list], [null, null])
  assert.equal(fieldMessage(places.field, 'period_start'), FORMAT)
  assert.deepEqual(otherMessages(places.field!, ['period_start', 'zone_id']), [])
})

test('한 조회에만 온 400도 칸에 보인다', () => {
  assert.equal(ids(ok, ok, failed(badTime())).field, 'INVALID_DATETIME')
  assert.equal(ids(failed(badZone()), ok, ok).field, 'INVALID_FILTER')
})

test('400과 서버 오류가 함께 오면 둘 다 보인다', () => {
  assert.deepEqual(ids(failed(badZone()), ok, failed(trouble('z'))), {
    field: 'INVALID_FILTER',
    main: undefined,
    list: 'z',
  })
  assert.deepEqual(ids(failed(trouble('m')), ok, failed(badTime())), {
    field: 'INVALID_DATETIME',
    main: 'm',
    list: undefined,
  })
})

test('본 화면과 목록의 실패가 다르면 둘 다 보인다. 같은 403이면 한 번만', () => {
  assert.equal(ids(failed(forbidden()), ok, failed(trouble('z'))).list, 'z')
  assert.equal(placeErrors(failed(forbidden()), [ok, failed(forbidden())]).list, null)
})

test('앞의 값이 있는 새로고침 실패(Q-65)는 그대로 알린다', () => {
  const places = placeErrors(refreshFailed(trouble('m')), [refreshFailed(trouble('p')), refreshFailed(trouble('z'))])
  assert.deepEqual(places, { field: null, main: null, list: null, canTellRefreshFailed: true })
  assert.equal(placeErrors(ok, [refreshFailed(trouble('p'))]).canTellRefreshFailed, true)
  assert.equal(placeErrors(failed(badZone()), [refreshFailed(trouble('p'))]).canTellRefreshFailed, true)
})

test('본 화면 값이 없으면 새로고침 실패를 따로 알리지 않는다', () => {
  assert.equal(placeErrors(failed(trouble('m')), [refreshFailed(trouble('p'))]).canTellRefreshFailed, false)
})
