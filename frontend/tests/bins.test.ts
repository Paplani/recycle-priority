// 2단계 조회 화면(목록, 수거함 상세, 구역 상세, 기간 비교). 서버가 아직 없어 설계 4.3절 모양의 흉내 답으로 본다.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { fetchBin, fetchBins, fetchCompare, fetchZone, type CompareData, type MyRequest } from '../src/api/bins.ts'
import { ApiError, fieldMessage, otherMessages } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import {
  comparePath,
  compareCountText,
  compareSideText,
  compareValueText,
  defaultCompare,
  diffText,
  diffWord,
  keepsCompareResult,
  listPath,
  myRequestFacts,
  listQuery,
  pagePath,
  quickFilter,
  rateWithParts,
  readCompareFilter,
  readListFilter,
  REQUEST_RESULT_NAMES,
  REQUEST_STATUS_NAMES,
  searchFilter,
  zoneTitle,
} from '../src/lib/bins.ts'
import { binPath, binsPath, zonePath } from '../src/lib/dashboard.ts'
import { zonesQuery } from '../src/pages/dashboard/queries.ts'
import { csvBinDetail, csvBinList, csvZone } from './helpers/csvDashboard.ts'

const P28 = '2026-11-28 00:00:00'
const P29 = '2026-11-29 00:00:00'
const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** 부른 주소를 적고 정한 답을 돌려주는 흉내 서버 */
function fakeServer(answer: (path: string) => { status?: number; body: unknown }) {
  const urls: string[] = []
  globalThis.fetch = (async (input: string) => {
    const path = decodeURIComponent(String(input).replace(/^https?:\/\/[^/]+/, '').replaceAll('+', ' '))
    urls.push(path)
    const { status = 200, body } = answer(path)
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  return urls
}

function search(path: string): URLSearchParams {
  return new URLSearchParams(path.split('?')[1] ?? '')
}

test('대시보드에서 온 주소를 읽어 같은 모양으로 다시 쓴다', () => {
  for (const path of [binsPath(P28, 'PZ001'), binsPath(P28, '', 'OVER'), binsPath(P28, 'PZ003', 'UNKNOWN')]) {
    assert.equal(listPath(readListFilter(search(path))), path)
  }
})

test('목록 조회는 설계 4.3절의 이름으로 보낸다. 빈 조건은 보내지 않고, 순서는 늘 보낸다', async () => {
  const urls = fakeServer(() => ({ body: csvBinList() }))
  await fetchBins(listQuery(readListFilter(search(binsPath(P28, 'PZ001', 'OVER')))), {})
  const filter = readListFilter(
    search(`/bins?period=${encodeURIComponent(P28)}&q=B0&type=종이팩&sort=fill_pct&order=desc&page=2`),
  )
  await fetchBins(listQuery(filter), {})
  assert.deepEqual(urls, [
    `/api/bins?period_start=${P28}&zone_id=PZ001&state=OVER&order=asc`,
    `/api/bins?period_start=${P28}&q=B0&bin_type=종이팩&sort=fill_pct&page=2&order=desc`,
  ])
})

test('쪽을 바꾸면 다른 조건은 그대로 두고, 1쪽은 주소에 적지 않는다', () => {
  const filter = readListFilter(search(`/bins?period=${encodeURIComponent(P28)}&zone=PZ001&sort=bin_id&page=3`))
  assert.equal(search(pagePath(filter, 4)).get('page'), '4')
  assert.equal(search(pagePath(filter, 4)).get('zone'), 'PZ001')
  assert.equal(search(pagePath(filter, 4)).get('sort'), 'bin_id')
  assert.equal(search(pagePath(filter, 1)).has('page'), false)
})

test('조회 단추는 처음 쪽부터, “수거 권장”·“미확인”은 상태만 바꿔 수거 순서로 본다', () => {
  const filter = readListFilter(
    search(`/bins?period=${encodeURIComponent(P28)}&q=공원&zone=PZ001&type=종이팩&sort=bin_id&order=desc&page=3`),
  )
  assert.equal(searchFilter(filter).page, '')
  const over = quickFilter(filter, 'OVER')
  assert.deepEqual(
    [over.state, over.sort, over.order, over.page, over.q, over.zone, over.type, over.period],
    ['OVER', '', '', '', '공원', 'PZ001', '종이팩', P28],
  )
  assert.equal(quickFilter(filter, 'UNKNOWN').state, 'UNKNOWN')
})

test('목록 답은 {items, total, page, size}이고 순서 번호는 전체에서의 수거 순서다', async () => {
  fakeServer(() => ({ body: csvBinList('OVER') }))
  const answer = await fetchBins({ period_start: P28, state: 'OVER' }, {})
  assert.ok(!('result_state' in answer && answer.result_state === 'NO_RESULT'))
  const list = answer as ReturnType<typeof csvBinList>
  assert.equal(list.total, 10)
  assert.deepEqual(
    list.items.slice(0, 5).map((row) => row.bin_id),
    ['B034', 'B054', 'B080', 'B082', 'B049'],
  )
  // 미확인만 걸러도 순서 번호는 전체의 것이다(Q-144). 11/28은 초과 10, 정상 98 뒤라 109부터.
  assert.equal(csvBinList('UNKNOWN').items[0]!.rank, 109)
  assert.equal(csvBinList('UNKNOWN').total, 12)
  assert.equal(csvBinList('', 6).items.length, 20)
  assert.equal(csvBinList('', 7).items.length, 0)
})

test('S-03: 전체 구역의 구역 상세는 유효 관측 392건, 초과 21건, 5.36%와 나눈 두 수', async () => {
  const urls = fakeServer(() => ({ body: csvZone('all') }))
  const zone = await fetchZone('all', P28, {})
  assert.deepEqual(urls, [`/api/zones/all?period_start=${P28}`])
  assert.ok(!('result_state' in zone && zone.result_state === 'NO_RESULT'))
  const data = zone as ReturnType<typeof csvZone>
  assert.equal(data.measurement_count, 392)
  assert.equal(data.over_count, 21)
  assert.equal(rateWithParts(data.over_count, data.measurement_count, data.over_rate), '5.36% (초과 21건 ÷ 유효 관측 392건)')
  assert.equal(data.bins.length, 120)
  assert.equal(zoneTitle('all', data.zone_name), '전체 구역')
})

test('구역 하나의 상세와, 셀 수 없는 비율', () => {
  const zone = csvZone('PZ001')
  assert.equal(zone.bins.length, 8)
  assert.ok(zone.bins.every((row) => row.zone_id === 'PZ001'))
  assert.equal(zoneTitle('PZ001', zone.zone_name), `${zone.zone_name} PZ001`)
  assert.equal(zoneTitle('PZ001', null), 'PZ001')
  assert.equal(rateWithParts(0, 0, null), '계산 불가 (초과 0건 ÷ 유효 관측 0건)')
  assert.equal(rateWithParts(0, 25, '0'), '0.00% (초과 0건 ÷ 유효 관측 25건)')
})

test('수거함 상세는 기간을 들고 부른다', async () => {
  const urls = fakeServer(() => ({ body: csvBinDetail('B080') }))
  const detail = await fetchBin('B080', P28, {})
  assert.deepEqual(urls, [`/api/bins/B080?period_start=${P28}`])
  const data = detail as ReturnType<typeof csvBinDetail>
  assert.equal(data.points.length, 12)
  assert.equal(data.state, 'OVER')
})

test('없는 수거함이나 구역의 주소는 404 “대상을 찾을 수 없습니다”', async () => {
  fakeServer(() => ({ status: 404, body: { code: 'NOT_FOUND', message: MESSAGES.NOT_FOUND } }))
  await assert.rejects(fetchBin('B999', P28, {}), (error: unknown) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 404)
    assert.equal(error.message, '대상을 찾을 수 없습니다')
    return true
  })
  await assert.rejects(fetchZone('PZ999', P28, {}), ApiError)
})

test('반영된 결과가 없으면 NO_RESULT 그대로 받는다', async () => {
  fakeServer(() => ({ body: { result_state: 'NO_RESULT' } }))
  assert.deepEqual(await fetchBins({ period_start: P28 }, {}), { result_state: 'NO_RESULT' })
  assert.deepEqual(await fetchZone('all', P28, {}), { result_state: 'NO_RESULT' })
})

test('INVALID_FILTER는 칸 아래에, 칸이 없는 쪽 번호는 따로 보인다', () => {
  const fields = ['q', 'period_start', 'zone_id', 'bin_type', 'state', 'sort', 'order']
  const zone = new ApiError(400, 'INVALID_FILTER', { message: '조회 조건을 확인해 주세요: 구역', field: 'zone_id' })
  assert.equal(fieldMessage(zone, 'zone_id'), '조회 조건을 확인해 주세요: 구역')
  assert.deepEqual(otherMessages(zone, fields), [])
  const page = new ApiError(400, 'INVALID_FILTER', { message: '조회 조건을 확인해 주세요: 쪽', field: 'page' })
  assert.deepEqual(otherMessages(page, fields), ['조회 조건을 확인해 주세요: 쪽'])
})

test('상세에서 누르는 곳은 보던 기간을 들고 간다', () => {
  assert.equal(binPath(P28, 'B080'), '/bins/B080?period=2026-11-28+00%3A00%3A00')
  assert.equal(zonePath(P28, 'PZ001'), '/zones/PZ001?period=2026-11-28+00%3A00%3A00')
  assert.equal(binsPath(P28, ''), '/bins?period=2026-11-28+00%3A00%3A00')
})

test('점검 요청의 상태와 결과는 설계 3.5절의 이름으로 보인다', () => {
  assert.deepEqual(Object.values(REQUEST_STATUS_NAMES), ['접수', '검토 중', '완료', '보류', '취소'])
  assert.deepEqual(Object.values(REQUEST_RESULT_NAMES), ['수거 필요', '현장 확인 필요', '보류 중'])
})

/**
 * 기간 비교의 흉내 답(설계 4.3절 229줄). 숫자는 그 쪽의 초과 건수이고,
 * 'none'은 그 기간 결과는 있으나 고른 구역 줄이 없음(has_data false, Q-152·Q-185), null은 비교 기간 결과가 아예 없음이다.
 */
function compareAnswer(base: number | 'none', compare: number | 'none' | null): CompareData {
  const side = (start: string, end: string, over: number | 'none') => ({
    period: { start, end },
    uploaded_at: '2026-12-04 10:00:00',
    has_data: over !== 'none',
    over_count: over === 'none' ? null : over,
    measurement_count: over === 'none' ? null : 0,
    over_rate: null,
  })
  return {
    result_state: 'OK',
    period: { start: P29, end: '2026-11-29 12:00:00' },
    uploaded_at: '2026-12-04 10:00:00',
    zone: null,
    base: side(P29, '2026-11-29 12:00:00', base),
    compare: compare === null ? null : side(P28, '2026-11-28 12:00:00', compare),
    diff: typeof base === 'number' && typeof compare === 'number' ? { over_count: base - compare } : null,
  }
}

test('S-08: 두 기간의 초과 건수와 차이(고른 기간 − 비교 기간)', async () => {
  // 요구사항 1.3절: 11/29 30건, 11/28 21건 → +9건(Q-12의 예와 같음)
  const urls = fakeServer(() => ({ body: compareAnswer(30, 21) }))
  const answer = (await fetchCompare(P29, P28, '', {})) as CompareData
  await fetchCompare(P29, P28, 'PZ001', {})
  assert.deepEqual(urls, [
    `/api/dashboard/compare?period_start=${P29}&compare_start=${P28}`,
    `/api/dashboard/compare?period_start=${P29}&compare_start=${P28}&zone_id=PZ001`,
  ])
  assert.equal(answer.base.over_count, 30)
  assert.equal(answer.compare?.over_count, 21)
  assert.equal(diffText(answer.diff?.over_count ?? null), '+9건')
  assert.equal(diffText(-9), '-9건')
  assert.equal(diffText(0), '0건')
})

test('정상: 두 값은 n건, 차이는 부호와 함께', () => {
  const answer = compareAnswer(30, 21)
  assert.equal(compareValueText(answer.base, 'base'), '초과 30건')
  assert.equal(compareValueText(answer.compare, 'compare'), '초과 21건')
  assert.equal(diffText(answer.diff?.over_count ?? null), '+9건')
  // 0건도 데이터가 있는 것이다(구역 줄은 있고 초과가 0)
  const zero = compareAnswer(0, 0)
  assert.equal(compareValueText(zero.base, 'base'), '초과 0건')
  assert.equal(compareValueText(zero.compare, 'compare'), '초과 0건')
  assert.equal(diffText(zero.diff?.over_count ?? null), '0건')
})

test('비교 기간의 결과가 아예 없으면(compare null) “비교 기간 데이터 없음”이고 차이는 비운다', () => {
  const answer = compareAnswer(30, null)
  assert.equal(answer.compare, null)
  assert.equal(compareValueText(answer.base, 'base'), '초과 30건')
  assert.equal(compareValueText(answer.compare, 'compare'), '비교 기간 데이터 없음')
  assert.equal(diffText(answer.diff?.over_count ?? null), '')
  assert.equal(MESSAGES.NO_COMPARE, '비교 기간 데이터 없음')
})

test('Q-152: 고른 구역이 비교 기간 결과에 없으면 비교 쪽만 “비교 기간 데이터 없음”, 차이는 비움', () => {
  const answer = compareAnswer(30, 'none')
  assert.equal(compareValueText(answer.base, 'base'), '초과 30건')
  assert.equal(compareValueText(answer.compare, 'compare'), '비교 기간 데이터 없음')
  assert.equal(diffText(answer.diff?.over_count ?? null), '')
})

test('Q-185: 고른 구역이 고른 기간 결과에 없으면 고른 쪽만 “고른 기간 데이터 없음”, 차이는 비움', () => {
  const answer = compareAnswer('none', 21)
  assert.equal(compareValueText(answer.base, 'base'), '고른 기간 데이터 없음')
  assert.equal(compareValueText(answer.compare, 'compare'), '초과 21건')
  assert.equal(diffText(answer.diff?.over_count ?? null), '')
  assert.equal(MESSAGES.NO_BASE, '고른 기간 데이터 없음')
})

test('두 쪽 다 데이터 없음이면 각 칸에 그 문구, 차이는 비움', () => {
  const answer = compareAnswer('none', 'none')
  assert.equal(compareValueText(answer.base, 'base'), '고른 기간 데이터 없음')
  assert.equal(compareValueText(answer.compare, 'compare'), '비교 기간 데이터 없음')
  assert.equal(diffText(answer.diff?.over_count ?? null), '')
  // 고른 기간은 데이터 없음, 비교 기간은 결과가 아예 없음
  const noCompare = compareAnswer('none', null)
  assert.equal(compareValueText(noCompare.base, 'base'), '고른 기간 데이터 없음')
  assert.equal(compareValueText(noCompare.compare, 'compare'), '비교 기간 데이터 없음')
  assert.equal(diffText(noCompare.diff?.over_count ?? null), '')
})

test('Q-196: 두 기간의 유효 관측 건수를 값과 함께, 차이 옆에 늘어남·줄어듦·같음', () => {
  const answer = compareAnswer(9, 12)
  answer.base.measurement_count = 343
  answer.compare!.measurement_count = 360
  assert.equal(`${compareValueText(answer.base, 'base')} · ${compareCountText(answer.base)}`, '초과 9건 · 유효 관측 343건')
  assert.equal(compareCountText(answer.compare), '유효 관측 360건')
  assert.equal(diffText(answer.diff?.over_count ?? null), '-3건')
  assert.equal(diffWord(answer.diff?.over_count ?? null), '줄어듦')
  assert.equal(diffWord(9), '늘어남')
  assert.equal(diffWord(0), '같음')
  // 데이터 없음이면 건수와 차이 글을 비운다
  const none = compareAnswer('none', null)
  assert.equal(compareCountText(none.base), null)
  assert.equal(compareCountText(none.compare), null)
  assert.equal(diffWord(none.diff?.over_count ?? null), '')
})

test('원문 432행: 고른 기간과 비교 기간 옆에 각 결과를 올린 시각을 보이고, 비교 기간 결과가 아예 없으면 비교 쪽 시각은 없다', () => {
  const answer = compareAnswer(30, 21)
  answer.compare!.uploaded_at = '2026-12-03 09:30:00'
  assert.deepEqual(compareSideText(answer.base, P29), {
    period: '2026-11-29 00:00:00 ~ 2026-11-29 12:00:00',
    uploaded: '결과를 올린 시각 2026-12-04 10:00:00',
  })
  assert.deepEqual(compareSideText(answer.compare, P28), {
    period: '2026-11-28 00:00:00 ~ 2026-11-28 12:00:00',
    uploaded: '결과를 올린 시각 2026-12-03 09:30:00',
  })
  // 비교 기간 결과가 아예 없음: 고른 시작 시각만 남고 올린 시각은 보이지 않는다
  const none = compareAnswer(30, null)
  assert.equal(none.compare, null)
  assert.deepEqual(compareSideText(none.compare, P28), { period: P28, uploaded: null })
  assert.equal(compareSideText(none.base, P29).uploaded, '결과를 올린 시각 2026-12-04 10:00:00')
})

test('Q-186: 데이터 없음이어도 그 기간 결과가 있으면 기간(시작~끝)과 올린 시각을 보인다', () => {
  const answer = compareAnswer('none', 'none')
  answer.compare!.uploaded_at = '2026-12-03 09:30:00'
  assert.deepEqual(compareSideText(answer.base, P29), {
    period: '2026-11-29 00:00:00 ~ 2026-11-29 12:00:00',
    uploaded: '결과를 올린 시각 2026-12-04 10:00:00',
  })
  assert.deepEqual(compareSideText(answer.compare, P28), {
    period: '2026-11-28 00:00:00 ~ 2026-11-28 12:00:00',
    uploaded: '결과를 올린 시각 2026-12-03 09:30:00',
  })
})

test('같은 기간끼리 비교한 400은 비교 기간 칸 아래에 보인다(Q-80)', () => {
  const same = new ApiError(400, 'SAME_PERIOD', { message: '서로 다른 기간을 골라 주세요' })
  assert.equal(fieldMessage(same, 'compare_start'), '서로 다른 기간을 골라 주세요')
  assert.deepEqual(otherMessages(same, ['period_start', 'compare_start', 'zone_id']), [])
})

test('기간 비교의 조건은 주소에 남고, 처음에는 고른 기간 바로 앞의 기간과 견준다', () => {
  const path = comparePath({ period: P29, compare: P28, zone: 'PZ001' })
  assert.equal(path, '/compare?period=2026-11-29+00%3A00%3A00&compare=2026-11-28+00%3A00%3A00&zone=PZ001')
  assert.deepEqual(readCompareFilter(search(path)), { period: P29, compare: P28, zone: 'PZ001' })
  assert.equal(comparePath({ period: P29, compare: '', zone: '' }), '/compare?period=2026-11-29+00%3A00%3A00')
  const starts = ['2026-11-30 00:00:00', P29, P28]
  assert.equal(defaultCompare(starts, P29), P28)
  assert.equal(defaultCompare(starts, P28), P29)
  assert.equal(defaultCompare([P28], P28), '')
  assert.equal(defaultCompare(starts, '2026-01-01 00:00:00'), '2026-11-30 00:00:00')
})

// ---- 2단계 고침 ----

function myRequest(change: Partial<MyRequest>): MyRequest {
  return {
    id: 7,
    status: 'RECEIVED',
    result: null,
    reason: '뚜껑이 안 닫혀요',
    handle_reason: null,
    created_at: '2026-11-28 10:00:00',
    handled_at: null,
    ...change,
  }
}

test('Q-154: 수거함 상세의 자기 요청은 처리 상태·처리 결과와 요청 사유·처리 이유를 나눠 보인다', () => {
  // 처리 전: 처리 결과와 처리 이유는 “–”, 요청 사유는 그대로
  assert.deepEqual(myRequestFacts(myRequest({})), [
    ['처리 상태', '접수'],
    ['처리 결과', '–'],
    ['요청 사유', '뚜껑이 안 닫혀요'],
    ['처리 이유', '–'],
  ])
  // 처리 뒤(끝난 요청도 보임): 두 이유가 섞이지 않는다
  const done = myRequestFacts(
    myRequest({ status: 'DONE', result: 'NEED_COLLECT', handle_reason: '현장에서 넘침 확인', handled_at: '2026-11-28 11:00:00' }),
  )
  assert.deepEqual(done, [
    ['처리 상태', '완료'],
    ['처리 결과', '수거 필요'],
    ['요청 사유', '뚜껑이 안 닫혀요'],
    ['처리 이유', '현장에서 넘침 확인'],
  ])
})

test('Q-156: 같은 기간(SAME_PERIOD) 400이면 앞에서 본 비교 결과를 지우고, 조회 조건 오류(INVALID_FILTER)면 남긴다', () => {
  const same = new ApiError(400, 'SAME_PERIOD', { message: '서로 다른 기간을 골라 주세요', field: 'compare_start' })
  const invalid = new ApiError(400, 'INVALID_FILTER', { message: '조회 조건을 확인해 주세요: 구역', field: 'zone_id' })
  assert.equal(keepsCompareResult(same), false)
  assert.equal(keepsCompareResult(invalid), true)
  assert.equal(keepsCompareResult(null), false)
  // 문구는 그대로 비교 기간 칸 아래에 보인다
  assert.equal(fieldMessage(same, 'compare_start'), '서로 다른 기간을 골라 주세요')
})

test('구역 목록은 기간이 정해진 뒤에만 부른다(기간 비교를 주소 없이 처음 열 때 400이 나지 않게)', async () => {
  const urls = fakeServer(() => ({ body: { result_state: 'OK', zones: [] } }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const flag = { current: false }
  const waiting = new QueryObserver(client, zonesQuery(flag, ''))
  const stop = waiting.subscribe(() => {})
  await new Promise((done) => setTimeout(done, 20))
  assert.deepEqual(urls, [])
  assert.equal(zonesQuery(flag, '').enabled, false)
  waiting.setOptions(zonesQuery(flag, P29))
  await new Promise((done) => setTimeout(done, 20))
  assert.deepEqual(urls, [`/api/zones?period_start=${P29}`])
  stop()
  client.clear()
})

