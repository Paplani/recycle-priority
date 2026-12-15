// 반복 초과 구역 표시(FR-36, 요구사항 더-53·54·59, 설계 5.3절 “대시보드 차이·반복 초과 자세히”).
// 화면 시험은 tests/helpers/dashHistoryPage.tsx를 헤드리스 Chrome에서 연다(1280px·390px). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { repeatReason, repeatUnknownText } from '../src/lib/dashboard.ts'
import { ORDER30, THREE } from './helpers/dashHistoryData.ts'
import { take, TEXT_COLOR, type Out } from './helpers/dashHistoryOut.ts'
import { runFrames, skipWithoutChrome, type Frame } from './helpers/runFrames.ts'

const opts = { skip: skipWithoutChrome, timeout: 360_000 }
const DASH = ['d28', 'd29', 'd30', 'noon29', 'three', 'd29PZ001', 'noHours']
const ZONES = ['z28PZ001', 'z29PZ005', 'z30PZ005', 'z30PZ011', 'z29PZ001', 'z29PZ002', 'z29PZ007', 'z29three', 'z28all', 'z30all']
let page: Promise<Record<string, Out>> | undefined
const outs = () =>
  (page ??= runFrames<Out>('dashHistoryPage.tsx', 'repeat-over-test', [
    ...[...DASH, ...ZONES].map((name): Frame => [`w-${name}`, 1280, 900, name]),
    ...['d28', 'd29', 'd30', 'three', 'z28PZ001', 'z30PZ005', 'z29PZ001', 'z29three'].map((name): Frame => [`n-${name}`, 390, 844, name]),
    // 차트 카드가 가장 좁은 두 칸 배치(1080px 바로 위)
    ['m-d29', 1100, 900, 'd29'],
  ]))

const PZ005 = '최근 3일 같은 시각 중 2기간 10% 이상(11/28 11.11%, 11/29 12.50%)'
const PZ011 = '최근 3일 같은 시각 중 2기간 10% 이상(11/28 10.71%, 11/29 18.18%)'
const THREE_TEXT = '최근 3일 같은 시각 중 3기간 10% 이상(11/27 11.11%, 11/28 12.50%, 11/29 15.00%)'
const FEW_PERIODS = '반복 초과는 같은 시각에 반영된 기간이 2개 이상일 때 판정합니다'
const FEW_OBS = '관측이 적어 반복 초과를 판정하지 않았습니다'
/** 흰 바탕, 2px --line-strong(#3A3A3A) 테두리, 본문 글자색. 경고색 없음 */
const TAG = { color: TEXT_COLOR, background: 'rgb(255, 255, 255)', border: '2px solid rgb(58, 58, 58)' }

test('까닭 글: 기간 수는 실제 수(Q-283), 비율은 받은 글자 그대로. periods가 있어도 REPEAT가 아니면 없다', () => {
  assert.equal(repeatReason(THREE), THREE_TEXT)
  assert.equal(
    repeatReason({ state: 'REPEAT', periods: [{ start: '2026-01-02 00:00:00', rate: '10.00' }, { start: '2026-01-03 00:00:00', rate: '10.00' }] }),
    '최근 3일 같은 시각 중 2기간 10% 이상(01/02 10.00%, 01/03 10.00%)',
  )
  assert.equal(repeatReason({ state: 'NOT_REPEAT', periods: [{ start: '2026-11-29 00:00:00', rate: '18.18' }] }), null)
  assert.equal(repeatReason(null), null)
})

test('판정 못 함 글: FEW_PERIODS·FEW_OBS만. 전체 구역(null)과 판정한 구역은 없다', () => {
  assert.equal(repeatUnknownText({ state: 'FEW_PERIODS', periods: [] }), FEW_PERIODS)
  assert.equal(repeatUnknownText({ state: 'FEW_OBS', periods: [] }), FEW_OBS)
  assert.equal(repeatUnknownText({ state: 'NOT_REPEAT', periods: [] }), null)
  assert.equal(repeatUnknownText(THREE), null)
  assert.equal(repeatUnknownText(null), null)
})

test('더-53: 11/28 대시보드는 강조 없이 차트 아래 안내 한 줄', opts, async () => {
  for (const name of ['w-d28', 'n-d28', 'w-noon29']) {
    const dash = take(await outs(), name).dash!
    assert.equal(dash.barNames, 15)
    assert.deepEqual([dash.marked, dash.notes, dash.few], [[], [], [FEW_PERIODS]], name)
    assert.deepEqual(dash.order.slice(-3), ['chart', 'sub repeat-few', 'details'], `${name}: 차트와 “표로 보기” 사이`)
  }
})

test('더-53: 11/29·11/30은 PZ005·PZ011 두 막대에만 글자표, 까닭은 차트 아래 한 줄씩과 막대의 읽기 이름에', opts, async () => {
  for (const name of ['w-d29', 'w-d30', 'n-d29', 'n-d30', 'm-d29']) {
    const dash = take(await outs(), name).dash!
    const over = name.endsWith('d29') ? { PZ005: 3, PZ011: 4 } : { PZ005: 0, PZ011: 0 }
    assert.deepEqual(
      [...dash.marked].sort(),
      [
        `운정1동 행정복지센터 PZ005 초과 ${over.PZ005}건, 반복 초과: ${PZ005}`,
        `파주시 자원봉사센터 PZ011 초과 ${over.PZ011}건, 반복 초과: ${PZ011}`,
      ],
      name,
    )
    assert.deepEqual(dash.markText, ['반복 초과', '반복 초과'])
    assert.deepEqual([...dash.notes].sort(), [`반복 초과 운정1동 행정복지센터 PZ005 · ${PZ005}`, `반복 초과 파주시 자원봉사센터 PZ011 · ${PZ011}`], name)
    assert.deepEqual(dash.few, [])
    assert.deepEqual(dash.order.slice(-3), ['chart', 'repeat-notes', 'details'], `${name}: 차트와 “표로 보기” 사이`)
    // 글자표 모양: 글 안의 것과 차트 안의 것이 같다
    assert.deepEqual(dash.tag, TAG)
    assert.deepEqual(dash.mark, { fill: TAG.background, stroke: 'rgb(58, 58, 58)', width: '2px' })
  }
})

test('더-53(Q-263): 수거 순서는 바꾸지 않는다', opts, async () => {
  assert.deepEqual(take(await outs(), 'w-d30').dash!.recommended, ORDER30)
})

test('더-54: 세 기간 모두 10% 이상이면 “3기간”', opts, async () => {
  for (const name of ['w-three', 'n-three']) {
    assert.deepEqual(take(await outs(), name).dash!.notes, [`반복 초과 파주읍행정복지센터 PZ014 · ${THREE_TEXT}`])
  }
  for (const name of ['w-z29three', 'n-z29three']) {
    assert.deepEqual(take(await outs(), name).detail!.head, ['산내마을 9단지(912동 분리수거장) PZ010', `반복 초과 ${THREE_TEXT}`])
  }
})

test('더-59: 관측이 적은 구역을 골라도 대시보드에는 판정 못 함 글이 없다', opts, async () => {
  const one = take(await outs(), 'w-d29PZ001')
  assert.deepEqual([one.dash!.marked, one.dash!.notes, one.dash!.few], [[], [], []])
  // 막대가 없는 구역도 같다
  const none = take(await outs(), 'w-noHours').dash!
  assert.deepEqual([none.marked, none.notes, none.few], [[], [], []])
})

test('더-53: 구역 상세는 구역 이름 옆에 글자표와 까닭(11/29·11/30 같은 글)', opts, async () => {
  for (const [name, title, reason] of [
    ['w-z29PZ005', '운정1동 행정복지센터 PZ005', PZ005],
    ['w-z30PZ005', '운정1동 행정복지센터 PZ005', PZ005],
    ['n-z30PZ005', '운정1동 행정복지센터 PZ005', PZ005],
    ['w-z30PZ011', '파주시 자원봉사센터 PZ011', PZ011],
  ] as const) {
    const { head, tag } = take(await outs(), name).detail!
    assert.deepEqual(head, [title, `반복 초과 ${reason}`], name)
    assert.deepEqual(tag, TAG)
  }
})

test('더-53·59: 구역 상세의 판정 못 함 글은 FEW_PERIODS·FEW_OBS 하나만, 반복 초과가 아니면 없다', opts, async () => {
  for (const [name, title, text] of [
    ['w-z28PZ001', '금촌2동 행정복지센터 PZ001', FEW_PERIODS],
    ['n-z28PZ001', '금촌2동 행정복지센터 PZ001', FEW_PERIODS],
    ['w-z29PZ001', '금촌2동 행정복지센터 PZ001', FEW_OBS],
    ['n-z29PZ001', '금촌2동 행정복지센터 PZ001', FEW_OBS],
    ['w-z29PZ002', '운정1동 행정복지센터 PZ002', null],
    ['w-z29PZ007', '운정3동 행정복지센터 PZ007', null],
  ] as const) {
    const { head, tag } = take(await outs(), name).detail!
    assert.deepEqual(head, text === null ? [title] : [title, text], name)
    assert.equal(tag, null, name)
  }
})

test('더-59(Q-288): 전체 구역 상세에는 반복 초과 글이 하나도 없다', opts, async () => {
  for (const name of ['w-z28all', 'w-z30all']) {
    const { head, body } = take(await outs(), name).detail!
    assert.equal(head.length, 1, name)
    assert.doesNotMatch(body, /반복 초과/)
  }
})
