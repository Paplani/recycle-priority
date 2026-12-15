import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { fetchDashboard, fetchPeriods, fetchTrend, fetchZones, type TrendData } from '../src/api/dashboard.ts'
import {
  baseTimeText,
  binPath,
  binsPath,
  daysAgoText,
  goneAfterPeriodChange,
  hasNoRows,
  newerPeriod,
  overByText,
  percentText,
  pickBin,
  rateText,
  rejectsField,
  thresholdText,
  trendDots,
  zonePath,
} from '../src/lib/dashboard.ts'
import { ApiError } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { compareDecimal, shortDecimal } from '../src/lib/format.ts'
import { csvDashboard, csvTrend } from './helpers/csvDashboard.ts'

const PERIOD = '2026-11-28 00:00:00'
const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

function trend(averages: (string | null)[], threshold: string | null = '75'): TrendData {
  return {
    ...csvTrend('B080'),
    threshold_pct: threshold,
    points: averages.map((average, hour) => ({
      hour_start: `2026-11-28 ${String(hour).padStart(2, '0')}:00:00`,
      measurement_count: average === null ? 0 : 1,
      over_count: 0,
      avg_fill_pct: average,
    })),
  }
}

test('11/28 CSV로 만든 흉내 답이 요구사항 1.3절의 숫자와 같다', () => {
  const data = csvDashboard()
  assert.deepEqual(data.kpi, { over_bins: 10, over_count: 21 })
  assert.deepEqual(data.states, { over: 10, normal: 98, unknown: 12, total: 120 })
  assert.equal(data.measurement_count, 392)
  assert.equal(rateText(data.over_rate), '5.36%')
  assert.deepEqual(
    data.recommended.map((row) => row.bin_id),
    ['B034', 'B054', 'B080', 'B082', 'B049'],
  )
})

test('대시보드 조회는 설계의 주소와 값으로 보낸다. 저절로 하는 요청에만 auto=1이 붙는다', async () => {
  const urls: string[] = []
  globalThis.fetch = (async (input: string) => {
    urls.push(decodeURIComponent(String(input).replace(/^https?:\/\/[^/]+/, '').replaceAll('+', ' ')))
    return new Response('{"result_state":"NO_RESULT"}')
  }) as typeof fetch
  await fetchPeriods({})
  await fetchZones(PERIOD, {})
  await fetchDashboard(PERIOD, '', {})
  await fetchDashboard(PERIOD, 'PZ001', { auto: true })
  await fetchTrend(PERIOD, 'B080', { auto: false })
  assert.deepEqual(urls, [
    '/api/periods',
    `/api/zones?period_start=${PERIOD}`,
    `/api/dashboard?period_start=${PERIOD}`,
    `/api/dashboard?period_start=${PERIOD}&zone_id=PZ001&auto=1`,
    `/api/dashboard/trend?period_start=${PERIOD}&bin_id=B080`,
  ])
})

test('셀 수 없는 비율은 계산 불가, 실제 0은 0.00%', () => {
  assert.equal(rateText(null), '계산 불가')
  assert.equal(rateText('0'), '0.00%')
  assert.equal(rateText('5.357142857'), '5.36%')
})

test('값이 없으면 –, 있으면 둘째 자리로 반올림한다', () => {
  assert.equal(percentText(null), '–')
  assert.equal(percentText('0'), '0.00%')
  assert.equal(percentText('63.875'), '63.88%')
  assert.equal(thresholdText('75.00'), '75%')
  assert.equal(thresholdText('100'), '100%')
  assert.equal(thresholdText('82.50'), '82.5%')
  assert.equal(overByText('20.24'), '+20.24')
  assert.equal(overByText('0'), '0.00')
  assert.equal(overByText('-3.1'), '-3.10')
  assert.equal(overByText(null), '–')
  assert.equal(shortDecimal('0.00'), '0')
})

test('십진수 글자를 실수로 바꾸지 않고 견준다', () => {
  assert.equal(compareDecimal('75', '75.00'), 0)
  assert.equal(compareDecimal('75.0000000000000000001', '75'), 1)
  assert.equal(compareDecimal('9.78', '85'), -1)
  assert.equal(compareDecimal('-1', '0'), -1)
})

test('지난 날은 하루부터 보인다', () => {
  assert.equal(daysAgoText(null), null)
  assert.equal(daysAgoText(0), null)
  assert.equal(daysAgoText(64), '64일 전 측정')
})

test('기준 시각은 기간의 끝이다', () => {
  assert.equal(baseTimeText('2026-11-28 12:00:00'), '11/28 12:00')
  assert.equal(baseTimeText('2026-01-05 00:00:00'), '1/05 00:00')
})

test('Q-200: 고른 수거함이 조건에 없으면 서버가 정한 처음 보이는 수거함(default_bin_id)을 보인다', () => {
  const all = csvDashboard()
  assert.equal(pickBin(all, ''), 'B034')
  assert.equal(pickBin(all, 'B080'), 'B080')
  assert.equal(pickBin(csvDashboard('PZ001'), 'B080'), csvDashboard('PZ001').default_bin_id)
  assert.equal(pickBin({ ...all, bins: [], default_bin_id: null }, 'B080'), null)
  // 1위(bins의 첫째)가 아니어도 서버가 정한 처음 보이는 수거함을 그대로 쓴다(잰 값이 있는 첫 수거함)
  assert.notEqual(all.bins[0]?.bin_id, 'B080')
  assert.equal(pickBin({ ...all, default_bin_id: 'B080' }, 'NONE'), 'B080')
})

test('줄이 하나도 없는 것과 세어 보니 0인 것은 다르다', () => {
  const zero = csvDashboard('PZ002')
  assert.equal(zero.kpi.over_count, 0)
  assert.equal(hasNoRows(zero), false)
  assert.equal(
    hasNoRows({ ...zero, states: { over: 0, normal: 0, unknown: 0, total: 0 }, zones: [], bins: [] }),
    true,
  )
})

test('빈 시간은 점이 없고, 기준과 같은 값은 넘은 것이 아니다', () => {
  const dots = trendDots(trend([null, '0', '75', '75.001', null]))
  assert.deepEqual(
    dots.map((dot) => [dot.height, dot.text, dot.over]),
    [
      [null, '', false],
      [0, '0.00', false],
      [75, '75.00', false],
      [75.001, '75.00', true],
      [null, '', false],
    ],
  )
})

test('기준을 모르면 넘었다고 하지 않는다', () => {
  assert.equal(trendDots(trend(['99'], null))[0]!.over, false)
})

test('옆 점의 글자는 위아래로 번갈아 쓰고, 바닥에 가까우면 위에 쓴다', () => {
  const below = (averages: (string | null)[]) => trendDots(trend(averages)).map((dot) => dot.below)
  assert.deepEqual(below(['50', '50', '50', null, '50']), [false, true, false, false, false])
  assert.deepEqual(below(['50', '3']), [false, false])
})

test('누르면 보던 조건을 들고 간다', () => {
  assert.equal(binsPath(PERIOD, 'PZ001'), '/bins?period=2026-11-28+00%3A00%3A00&zone=PZ001')
  assert.equal(binsPath(PERIOD, '', 'OVER'), '/bins?period=2026-11-28+00%3A00%3A00&state=OVER')
  assert.equal(binPath(PERIOD, 'B080'), '/bins/B080?period=2026-11-28+00%3A00%3A00')
  assert.equal(zonePath(PERIOD, ''), '/zones/all?period=2026-11-28+00%3A00%3A00')
  assert.equal(zonePath(PERIOD, 'PZ001'), '/zones/PZ001?period=2026-11-28+00%3A00%3A00')
})

test('Q-140: 화면을 연 뒤 더 새로운 기간이 반영되면 알리기만 하고, 가장 새 기간을 보고 있으면 알리지 않는다', async () => {
  const older = '2026-11-28 00:00:00'
  const newer = '2026-11-28 12:00:00'
  // 저절로 새로고침 때 받은 기간 목록(최근 것부터)
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify([
        { start: newer, end: '2026-11-29 00:00:00', uploaded_at: '2026-11-29 00:05:00' },
        { start: older, end: newer, uploaded_at: '2026-11-28 12:05:00' },
      ]),
      { status: 200 },
    )) as typeof fetch
  const newest = (await fetchPeriods({ auto: true }))[0]?.start
  assert.equal(MESSAGES.NEWER_RESULT, '더 새로운 결과가 있습니다')
  // 열 때 알던 가장 새 기간이 older였고, 기간을 직접 고르지 않은 사람도 older를 보고 있다.
  assert.equal(newerPeriod(older, newest, older), newer)
  // 열 때 이미 있던 기간은 새로 반영된 것이 아니다.
  assert.equal(newerPeriod(newer, newest, older), null)
  // 가장 새 기간을 보고 있으면 알리지 않는다.
  assert.equal(newerPeriod(older, newest, newer), null)
  // 아직 목록을 모르면 알리지 않는다.
  assert.equal(newerPeriod(undefined, newest, older), null)
  assert.equal(newerPeriod(older, undefined, older), null)
})

test('Q-147: 기간을 바꿨는데 앞 기간에서 고른 구역이나 수거함이 없으면 전체로 돌린다', () => {
  const before = { period: PERIOD, id: 'Z03' }
  const next = '2026-11-28 12:00:00'
  // 새 기간의 구역 목록에 없음 → 서버에 묻기 전에 돌린다.
  assert.equal(goneAfterPeriodChange({ period: next, id: 'Z03' }, before, ['Z01', 'Z02']), true)
  // 있으면 그대로
  assert.equal(goneAfterPeriodChange({ period: next, id: 'Z03' }, before, ['Z01', 'Z03']), false)
  // 목록을 아직 모르면 서버의 400을 받고 돌린다.
  assert.equal(goneAfterPeriodChange({ period: next, id: 'Z03' }, before, undefined), false)
  assert.equal(goneAfterPeriodChange({ period: next, id: 'Z03' }, before, undefined, true), true)
  // 기간을 바꾸지 않았으면(주소에 잘못 쓴 구역) 돌리지 않고 지금처럼 칸에 오류를 보인다.
  assert.equal(goneAfterPeriodChange({ period: PERIOD, id: 'Z03' }, before, ['Z01'], true), false)
  // 고르지 않았거나 다른 것을 골랐으면 돌릴 것이 없다.
  assert.equal(goneAfterPeriodChange({ period: next, id: '' }, before, ['Z01']), false)
  assert.equal(goneAfterPeriodChange({ period: next, id: 'Z09' }, before, ['Z01']), false)
  assert.equal(goneAfterPeriodChange({ period: next, id: 'Z03' }, undefined, ['Z01']), false)
  // 수거함도 같다(대시보드 응답의 bins로 본다).
  assert.equal(goneAfterPeriodChange({ period: next, id: 'B080' }, { period: PERIOD, id: 'B080' }, ['B001']), true)
})

test('Q-150·Q-200: 구역과 수거함의 문구는 따로다. 6절과 글자가 같고 하나짜리 문구는 없다', () => {
  assert.equal(MESSAGES.ZONE_RESET, '고른 구역이 이 기간에 없어 전체로 바꿨습니다')
  assert.equal(MESSAGES.BIN_RESET, '고른 수거함이 이 기간에 없어 처음 보이는 수거함으로 바꿨습니다')
  assert.equal('CHOICE_RESET' in MESSAGES, false)
})

test('Q-147: 서버가 구역 칸을 400으로 거절한 것만 돌릴 이유로 본다', () => {
  const zone400 = new ApiError(400, 'INVALID_FILTER', { message: '입력한 값을 확인해 주세요', field: 'zone_id' })
  const period400 = new ApiError(400, 'INVALID_FILTER', { message: '입력한 값을 확인해 주세요', field: 'period_start' })
  const many = new ApiError(400, 'INVALID_FILTER', {
    message: 'x',
    field: 'period_start',
    errors: [
      { field: 'period_start', message: 'x' },
      { field: 'zone_id', message: 'y' },
    ],
  })
  assert.equal(rejectsField(zone400, 'zone_id'), true)
  assert.equal(rejectsField(period400, 'zone_id'), false)
  assert.equal(rejectsField(many, 'zone_id'), true)
  assert.equal(rejectsField(new ApiError(500, 'INTERNAL_ERROR', { message: 'm' }), 'zone_id'), false)
  assert.equal(rejectsField(null, 'zone_id'), false)
})
