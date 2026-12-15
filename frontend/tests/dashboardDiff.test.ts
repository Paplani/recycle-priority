// 대시보드의 전날 같은 시각과의 차이(FR-35, 요구사항 더-51·52, 설계 5.3절 “대시보드 차이·반복 초과 자세히”).
// 화면 시험은 tests/helpers/dashHistoryPage.tsx를 헤드리스 Chrome에서 연다(1280px·390px). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DiffBlank } from '../src/api/dashboard.ts'
import { diffText, diffWord } from '../src/lib/bins.ts'
import { diffBlankText, prevCountText } from '../src/lib/dashboard.ts'
import { DASHBOARDS } from './helpers/dashHistoryData.ts'
import { take, TEXT_COLOR, type Out } from './helpers/dashHistoryOut.ts'
import { runFrames, skipWithoutChrome, type Frame } from './helpers/runFrames.ts'

const opts = { skip: skipWithoutChrome, timeout: 360_000 }
const NAMES = ['d28', 'd29', 'd30', 'd30PZ014', 'noon29', 'noPrevZone', 'noPrevZoneZero', 'prevZero', 'bothZero', 'same', 'noHours', 'noPrevBins', 'noLatest']
const NARROW = ['d29', 'd30', 'd30PZ014', 'd28', 'prevZero', 'noLatest']
let page: Promise<Record<string, Out>> | undefined
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
const outs = () =>
  (page ??= runFrames<Out>('dashHistoryPage.tsx', 'dashboard-diff-test', [
    ...[...NAMES, 'first500', 'refresh500'].map((name): Frame => [`w-${name}`, 1280, 900, name]),
    ...NARROW.map((name): Frame => [`n-${name}`, 390, 844, name]),
  ]))

const NO_PREV = '전날 같은 시각 데이터 없음'
const BASE_ZERO = '비교할 수 없습니다(고른 기간에 잰 값이 없음)'
const span = (date: string) => `견준 기간 2026-${date} 00:00:00 ~ 2026-${date} 12:00:00`

/** 두 카드의 [큰 수, 차이, 작은 줄들]. 차이는 늘 본문 글자색(경고색 아님) */
async function cards(name: string) {
  const { kpis } = take(await outs(), name).dash!
  assert.equal(kpis.length, 2)
  for (const kpi of kpis) assert.equal(kpi.color, TEXT_COLOR, `${name}: 차이 글자색`)
  return kpis.map(({ big, diff, sub }) => [big, diff, sub])
}

test('차이 글자: 단위를 받고 부호는 기간 비교와 같은 ASCII “-”(Q-265)', () => {
  assert.equal(`${diffText(11, '개')} ${diffWord(11)}`, '+11개 늘어남')
  assert.equal(`${diffText(-29, '건')} ${diffWord(-29)}`, '-29건 줄어듦')
  assert.equal(`${diffText(0, '개')} ${diffWord(0)}`, '0개 같음')
  assert.equal(diffText(-29).charCodeAt(0), 0x2d)
})

test('비운 까닭: 코드마다 설계 4.9절 표의 문구, 차이를 냈으면 null', () => {
  const expected: Record<DiffBlank, string> = {
    NO_PREV_PERIOD: NO_PREV,
    NO_PREV_ZONE: NO_PREV,
    BASE_ZERO,
    PREV_ZERO: '비교할 수 없습니다(전날 같은 시각에 잰 값이 없음)',
    BOTH_ZERO: '비교할 수 없습니다(두 기간 모두 잰 값이 없음)',
  }
  for (const [code, text] of Object.entries(expected)) assert.equal(diffBlankText(code as DiffBlank), text)
  assert.equal(diffBlankText(null), null)
})

test('유효 관측 줄: 전날 건수를 모르면 앞부분만(Q-284), 0건은 모름과 다르다', () => {
  assert.equal(prevCountText(5, DASHBOARDS.d30!.prev_day), '유효 관측 5건 · 전날 343건')
  assert.equal(prevCountText(392, DASHBOARDS.d28!.prev_day), '유효 관측 392건')
  assert.equal(prevCountText(30, DASHBOARDS.prevZero!.prev_day), '유효 관측 30건 · 전날 0건')
})

test('더-51: 11/29는 “-1개 줄어듦”·“+9건 늘어남”, 견준 기간과 유효 관측', opts, async () => {
  for (const width of ['w', 'n']) {
    assert.deepEqual(await cards(`${width}-d29`), [
      ['▲ 9개', '-1개 줄어듦', [span('11-28')]],
      ['30건', '+9건 늘어남', [span('11-28'), '유효 관측 343건 · 전날 392건']],
    ])
  }
})

test('더-51: 11/30(갱신)은 “+11개 늘어남”·“-29건 줄어듦”', opts, async () => {
  for (const width of ['w', 'n']) {
    assert.deepEqual(await cards(`${width}-d30`), [
      ['▲ 20개', '+11개 늘어남', [span('11-29')]],
      ['1건', '-29건 줄어듦', [span('11-29'), '유효 관측 5건 · 전날 343건']],
    ])
  }
})

test('더-51·52: 전날 기간이 반영되지 않으면(11/28, 11/29 12:00) 차이를 비우고 “전날 같은 시각 데이터 없음”, 견준 기간 줄 없음', opts, async () => {
  for (const name of ['w-d28', 'n-d28']) {
    assert.deepEqual(await cards(name), [
      ['▲ 10개', NO_PREV, []],
      ['21건', NO_PREV, ['유효 관측 392건']],
    ])
  }
  assert.deepEqual(await cards('w-noon29'), [
    ['▲ 9개', NO_PREV, []],
    ['12건', NO_PREV, ['유효 관측 300건']],
  ])
})

test('더-51: 11/30 구역 PZ014는 “+2개 늘어남”, 초과 건수만 “비교할 수 없습니다(고른 기간에 잰 값이 없음)”', opts, async () => {
  for (const width of ['w', 'n']) {
    assert.deepEqual(await cards(`${width}-d30PZ014`), [
      ['▲ 4개', '+2개 늘어남', [span('11-29')]],
      ['0건', BASE_ZERO, [span('11-29'), '유효 관측 0건 · 전날 31건']],
    ])
  }
})

test('더-52: 전날 결과에 고른 구역이 없으면 초과 건수 차이만 비운다. 고른 기간 유효 관측이 0이어도 같은 글(Q-277)', opts, async () => {
  for (const [name, big, seen] of [['noPrevZone', '3건', 30], ['noPrevZoneZero', '0건', 0]] as const) {
    assert.deepEqual(await cards(`w-${name}`), [
      ['▲ 4개', '+2개 늘어남', [span('11-29')]],
      [big, NO_PREV, [span('11-29'), `유효 관측 ${seen}건`]],
    ])
  }
})

test('더-52: 전날만 유효 관측 0 / 두 기간 모두 0', opts, async () => {
  const prevZero = ['3건', '비교할 수 없습니다(전날 같은 시각에 잰 값이 없음)', [span('11-29'), '유효 관측 30건 · 전날 0건']]
  assert.deepEqual((await cards('w-prevZero'))[1], prevZero)
  assert.deepEqual((await cards('n-prevZero'))[1], prevZero)
  assert.deepEqual((await cards('w-bothZero'))[1], [
    '0건',
    '비교할 수 없습니다(두 기간 모두 잰 값이 없음)',
    [span('11-29'), '유효 관측 0건 · 전날 0건'],
  ])
})

test('더-52: 차이가 0이면 “0개 같음”·“0건 같음”', opts, async () => {
  assert.deepEqual((await cards('w-same')).map(([, diff]) => diff), ['0개 같음', '0건 같음'])
})

test('더-52: 고른 구역이 고른 기간 시간대 결과나 최신 상태에 없어도 차이 자리와 유효 관측 줄은 보인다(Q-278·291)', opts, async () => {
  const noRows = '조건에 맞는 데이터가 없습니다'
  assert.deepEqual(await cards('w-noHours'), [
    ['▲ 4개', '+2개 늘어남', [span('11-29')]],
    [noRows, BASE_ZERO, [span('11-29'), '유효 관측 0건 · 전날 31건']],
  ])
  // 전날 최신 상태에 그 구역 수거함이 없음: 전날을 0개로 본 차이
  assert.deepEqual((await cards('w-noPrevBins'))[0], ['▲ 4개', '+4개 늘어남', [span('11-29')]])
  for (const width of ['w', 'n']) assert.deepEqual((await cards(`${width}-noLatest`))[0], [noRows, '-2개 줄어듦', [span('11-29')]])
})

test('더-51(Q-260): 1분 새로고침이 500이면 두 숫자·차이·유효 관측 줄 모두 앞 값 그대로', opts, async () => {
  const one = take(await outs(), 'w-refresh500')
  assert.deepEqual(one.after, one.dash)
  assert.equal(one.after!.kpis[0].diff, '+11개 늘어남')
  assert.deepEqual(one.after!.kpis[1].sub, [span('11-29'), '유효 관측 5건 · 전날 343건'])
  assert.equal(one.alert!.length, 1)
  assert.match(one.alert![0]!, /^새로고침하지 못했습니다\. \d{4}-\d\d-\d\d \d\d:\d\d:\d\d 값입니다 ?문의 번호: dash500/)
  // 사람이 누르지 않은 1분 새로고침이었다
  assert.equal(one.autoCalls!.length, 1)
  assert.match(one.autoCalls![0]!, /auto=1/)
})

test('더-52: 대시보드 처음 조회가 500이면 지금 줄 그대로, 차이만 따로 보이지 않는다', opts, async () => {
  const one = take(await outs(), 'w-first500')
  assert.match(one.body!, /데이터를 불러오지 못했습니다 ?문의 번호: dash500/)
  assert.equal(one.kpiCount, 0)
})
