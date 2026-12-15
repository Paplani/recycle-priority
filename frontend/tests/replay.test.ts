// 지난 자료 재생의 계산(src/lib/replay.ts, 설계 3.6·5.3절, FR-32)의 시험. 검수 더-37~40·더-55의 계산할 수 있는 값.
// 샘플 원본 CSV(data/, 읽기만)와 시험 원본으로 서버 답의 모양을 만들어 쓴다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ReplayData } from '../src/api/replay.ts'
import {
  addressTime,
  agoText,
  buildReplay,
  FIRST_SPEED,
  nextFrame,
  openAt,
  parseTime,
  SPEEDS,
  startPlayback,
  stepLabel,
  stepTime,
  viewAt,
  type Replay,
  type ReplayCell,
} from '../src/lib/replay.ts'
import { testAnswer } from './helpers/replayData.ts'
import { readSample } from './helpers/replaySample.ts'

const sample = buildReplay(readSample())

/** 그 시각의 칸 번호 */
function stepOf(replay: Replay, time: string): number {
  const opened = openAt(replay, time)
  assert.equal(opened.notice, null, time)
  assert.equal(stepTime(replay, opened.step), time, '5분 칸이어야 함')
  return opened.step
}
const at = (time: string, replay = sample) => viewAt(replay, stepOf(replay, time))
const cells = (time: string, replay = sample): ReplayCell[] => at(time, replay).zones.flatMap((zone) => zone.cells)
function cell(id: string, time: string, replay = sample): ReplayCell {
  const found = cells(time, replay).find((item) => item.binId === id)
  assert.ok(found, id)
  return found
}
/** [초과, 정상, 미확인, 측정 전] */
function counts(time: string, replay = sample): number[] {
  const { over, normal, unknown, unmeasured } = at(time, replay).counts
  return [over, normal, unknown, unmeasured]
}
const gapText = (start: string, end: string) => `이 구간은 측정·수거 자료가 없습니다(${start} ~ ${end})`

test('칸: 첫 칸 9/1 00:00, 끝 칸 11/30 12:00, 모두 26,065칸이고 5분씩', () => {
  assert.equal(sample.lastStep + 1, 26_065)
  assert.equal(stepLabel(sample, 0), '2026-09-01 00:00')
  assert.equal(stepTime(sample, 1), '2026-09-01 00:05:00')
  assert.equal(stepLabel(sample, sample.lastStep), '2026-11-30 12:00')
})

test('더-37: 칸마다 초과·정상·미확인·측정 전 수', () => {
  assert.deepEqual(counts('2026-09-01 00:00:00'), [0, 0, 0, 120])
  assert.equal(counts('2026-09-01 01:00:00')[3], 111)
  assert.equal(counts('2026-09-01 12:00:00')[3], 17)
  assert.equal(counts('2026-09-01 14:00:00')[3], 0)
  assert.deepEqual(counts('2026-11-28 12:00:00'), [10, 98, 12, 0])
  assert.deepEqual(counts('2026-11-29 12:00:00'), [9, 98, 13, 0])
  assert.deepEqual(counts('2026-11-30 12:00:00'), [21, 88, 11, 0])
  assert.deepEqual(counts('2026-10-01 00:00:00'), [20, 100, 0, 0])
})

test('더-37: 첫 칸의 120개는 모두 측정 전이고 숫자가 없음. 11/30 12:00의 B001은 08:01에 잰 90%로 초과', () => {
  for (const item of cells('2026-09-01 00:00:00')) {
    assert.deepEqual([item.state, item.fillText, item.fillPct, item.measuredText, item.agoText], ['UNMEASURED', '–', null, '–', '–'])
  }
  const b001 = cell('B001', '2026-11-30 12:00:00')
  assert.deepEqual([b001.state, b001.fillText, b001.thresholdText], ['OVER', '90.00%', '80%'])
  assert.equal(b001.measuredText.slice(0, 16), '2026-11-30 08:01')
})

test('구역: 15줄 × 8칸, 구역별 수의 합이 위의 수와 같음. 더-43: PZ007은 초과 2·정상 5·미확인 1, PZ001은 정상 8', () => {
  const view = at('2026-11-28 12:00:00')
  assert.equal(view.zones.length, 15)
  assert.ok(view.zones.every((zone) => zone.cells.length === 8))
  for (const key of ['over', 'normal', 'unknown', 'unmeasured'] as const) {
    assert.equal(view.zones.reduce((sum, zone) => sum + zone.counts[key], 0), view.counts[key], key)
  }
  const zone = (id: string) => view.zones.find((item) => item.zoneId === id)!
  assert.deepEqual(zone('PZ007').counts, { over: 2, normal: 5, unknown: 1, unmeasured: 0 })
  assert.deepEqual(zone('PZ001').counts, { over: 0, normal: 8, unknown: 0, unmeasured: 0 })
  assert.deepEqual(
    zone('PZ001').cells.map((item) => `${item.fillText} ${item.thresholdText}`),
    ['55.17% 80%', '62.56% 80%', '69.95% 80%', '77.13% 90%', '26.72% 85%', '42.68% 90%', '43.98% 80%', '42.32% 75%'],
  )
})

test('더-38: 9/1 00:00:00에 잰 B001은 00:00 칸에서 측정 전, 00:05 칸부터 값(t 미만만)', () => {
  assert.equal(cell('B001', '2026-09-01 00:00:00').state, 'UNMEASURED')
  const next = cell('B001', '2026-09-01 00:05:00')
  assert.deepEqual([next.state, next.fillText, next.measuredText], ['NORMAL', '0.00%', '2026-09-01 00:00:00'])
})

test('더-38: 기준과 같은 80%는 정상이고 "80" → 80.00%, 같은 시각의 두 값은 큰 값 하나로 "87.8" → 87.80%', () => {
  const b002 = cell('B002', '2026-11-30 08:05:00')
  assert.deepEqual([b002.state, b002.fillText, b002.thresholdText, b002.measuredText], ['NORMAL', '80.00%', '80%', '2026-11-30 08:02:00'])
  const b083 = cell('B083', '2026-11-17 02:15:00')
  assert.deepEqual([b083.state, b083.fillText, b083.thresholdText, b083.measuredText], ['OVER', '87.80%', '75%', '2026-11-17 02:11:10'])
  // 받은 글자 그대로의 예(설계 5.3절)
  const replay = buildReplay(testAnswer(['B001', 'B002'], [['B001', '2026-10-01 00:00:00', '87.8'], ['B002', '2026-10-01 00:00:00', '80']]))
  assert.deepEqual(cells('2026-10-01 00:05:00', replay).map((item) => [item.state, item.fillText]), [['OVER', '87.80%'], ['NORMAL', '80.00%']])
})

test('상태는 서버가 준 초과 0/1로 정함(화면은 숫자로 견주지 않음). 막대 너비는 100에서 자름', () => {
  const data: ReplayData = { ...testAnswer(['B001'], []), measurements: { B001: [[0, '80.0049', 1], [600, '120.5', 0]] } }
  const replay = buildReplay(data)
  const [first, second] = [viewAt(replay, 1), viewAt(replay, 3)].map((view) => view.zones[0]!.cells[0]!)
  assert.deepEqual([first!.state, first!.fillText], ['OVER', '80.00%'])
  assert.deepEqual([second!.state, second!.fillText, second!.fillPct, second!.thresholdPct], ['NORMAL', '120.50%', 100, 80])
})

test('더-38·Q-285: 11/28 12:00의 미확인 12개는 숫자 없이 “수거 HH:mm”, 잰 시각과 지난 시간은 수거 전 마지막 측정', () => {
  const unknown = cells('2026-11-28 12:00:00').filter((item) => item.state === 'UNKNOWN')
  assert.equal(unknown.length, 12)
  for (const item of unknown) {
    assert.deepEqual([item.fillText, item.fillPct], ['–', null], item.binId)
    assert.equal(item.collectedShort, `수거 ${item.collectedText.slice(11, 16)}`)
    assert.match(item.agoText, /^(1시간 안에|\d+시간 전|\d+일 전) 측정$/)
    assert.ok(item.measuredText <= item.collectedText, item.binId)
  }
  // 다른 상태는 “수거 HH:mm”이 없음
  assert.ok(cells('2026-11-28 12:00:00').every((item) => item.state === 'UNKNOWN' || item.collectedShort === null))
})

test('더-38: 미확인은 다음 측정이 들어온 칸부터 그 값과 상태', () => {
  const replay = buildReplay(
    testAnswer(['B001'], [['B001', '2026-10-01 09:00:00', '91'], ['B001', '2026-10-01 10:30:00', '5.5']], [['B001', '2026-10-01 10:00:00']]),
  )
  assert.equal(cell('B001', '2026-10-01 10:00:00', replay).state, 'OVER') // 수거가 아직 안 들어옴
  assert.equal(cell('B001', '2026-10-01 10:30:00', replay).state, 'UNKNOWN')
  const after = cell('B001', '2026-10-01 10:35:00', replay)
  assert.deepEqual([after.state, after.fillText, after.collectedText], ['NORMAL', '5.50%', '2026-10-01 10:00:00'])
})

test('더-38: 9월에는 미확인이 없음(수거 0건)', () => {
  for (let step = 0; step <= stepOf(sample, '2026-10-01 00:00:00'); step += 12) assert.equal(viewAt(sample, step).counts.unknown, 0)
})

test('Q-241·Q-274: 지난 시간의 끝수는 버림, 1시간 미만은 “1시간 안에 측정”', () => {
  assert.deepEqual(
    [1, 3_599, 3_600, 7_199, 7_200, 86_399, 86_400, 172_799, 172_800].map(agoText),
    ['1시간 안에 측정', '1시간 안에 측정', '1시간 전 측정', '1시간 전 측정', '2시간 전 측정', '23시간 전 측정', '1일 전 측정', '1일 전 측정', '2일 전 측정'],
  )
})

test('더-39: 11/28 12:00의 B001은 “64일 전 측정”·“수거 기록 없음”, B068은 “1시간 안에 측정”. 값이 있는 나머지 105개', () => {
  const b001 = cell('B001', '2026-11-28 12:00:00')
  assert.deepEqual(
    [b001.state, b001.fillText, b001.thresholdText, b001.measuredText, b001.agoText, b001.collectedText],
    ['NORMAL', '55.17%', '80%', '2026-09-24 22:00:00', '64일 전 측정', '수거 기록 없음'],
  )
  const b068 = cell('B068', '2026-11-28 12:00:00')
  assert.deepEqual([b068.measuredText, b068.agoText], ['2026-11-28 11:00:13', '1시간 안에 측정'])
  const valued = cells('2026-11-28 12:00:00').filter((item) => item.fillPct !== null)
  const hours = valued.filter((item) => !item.agoText.includes('일 전'))
  assert.equal(hours.length, 105)
  const recent = hours.filter((item) => item.agoText === '1시간 안에 측정')
  const older = hours.filter((item) => /^([1-9]|10)시간 전 측정$/.test(item.agoText))
  assert.deepEqual([recent.length, older.length], [20, 85])
})

test('더-39: 10/01 00:00의 120개는 “5일 전 측정” 62개와 “6일 전 측정” 58개, 모두 “수거 기록 없음”', () => {
  const all = cells('2026-10-01 00:00:00')
  const ago = (text: string) => all.filter((item) => item.agoText === text).length
  assert.deepEqual([ago('5일 전 측정'), ago('6일 전 측정')], [62, 58])
  assert.ok(all.every((item) => item.collectedText === '수거 기록 없음'))
})

test('더-39·Q-293: 빈 구간 안내는 시작 < t ≤ 끝. 11/30 07:00 칸은 안내, 07:05 칸은 없음', () => {
  const september = gapText('2026-09-25 07:13:00', '2026-10-01 00:02:00')
  const november = gapText('2026-11-29 23:59:51', '2026-11-30 07:00:00')
  assert.deepEqual(at('2026-09-25 07:10:00').gaps, [])
  assert.deepEqual(at('2026-09-25 07:15:00').gaps, [september])
  assert.deepEqual(at('2026-09-26 00:00:00').gaps, [september])
  assert.deepEqual(at('2026-10-01 00:00:00').gaps, [september])
  assert.deepEqual(at('2026-10-01 00:05:00').gaps, [])
  assert.deepEqual(at('2026-11-29 23:55:00').gaps, [])
  assert.deepEqual(at('2026-11-30 00:00:00').gaps, [november])
  assert.deepEqual(at('2026-11-30 03:00:00').gaps, [november])
  assert.deepEqual(at('2026-11-30 07:00:00').gaps, [november])
  assert.deepEqual(at('2026-11-30 07:05:00').gaps, [])
  // 샘플의 첫 기록은 범위 처음이라 첫 칸에 안내가 없음
  assert.deepEqual(at('2026-09-01 00:00:00').gaps, [])
})

test('Q-293: 시작 시각과 같은 칸은 안내가 없음(시작 < t)', () => {
  const replay = buildReplay(testAnswer(['B001'], [['B001', '2026-09-01 00:00:00', '1'], ['B001', '2026-09-01 05:00:00', '1'], ['B001', '2026-09-01 11:00:00', '1']]))
  assert.deepEqual(at('2026-09-01 05:00:00', replay).gaps, [])
  assert.deepEqual(at('2026-09-01 05:05:00', replay).gaps, [gapText('2026-09-01 05:00:00', '2026-09-01 11:00:00')])
})

test('더-40·Q-304: 값이 빈 `?at=`은 시각이 없는 주소와 같음', () => {
  for (const search of ['', '?', '?at=', '?at', '?other=1']) assert.equal(addressTime(search), null, search)
  assert.equal(addressTime('?at=2026-11-28%2012%3A00%3A00'), '2026-11-28 12:00:00')
  assert.equal(addressTime('?at=abc'), 'abc')
})

test('더-40: 주소의 시각 읽기. 범위 밖은 가까운 끝 칸, 읽을 수 없으면 첫 칸, 5분 칸이 아니면 문구 없이 앞 칸', () => {
  const opened = (value: string | null) => {
    const { step, notice } = openAt(sample, value)
    return [stepTime(sample, step), notice]
  }
  const first = '2026-09-01 00:00:00'
  const last = '2026-11-30 12:00:00'
  assert.deepEqual(opened(null), [first, null])
  assert.deepEqual(opened('2026-11-28 12:00:00'), ['2026-11-28 12:00:00', null])
  assert.deepEqual(opened('2026-11-28 12:03:00'), ['2026-11-28 12:00:00', null])
  assert.deepEqual(opened('2026-11-28 12:04:59'), ['2026-11-28 12:00:00', null])
  assert.deepEqual(opened('2026-08-31 23:00:00'), [first, 'OUT_OF_RANGE'])
  assert.deepEqual(opened('2026-08-31 23:59:59'), [first, 'OUT_OF_RANGE'])
  assert.deepEqual(opened('2026-12-02 00:00:00'), [last, 'OUT_OF_RANGE'])
  assert.deepEqual(opened(first), [first, null])
  assert.deepEqual(opened(last), [last, null])
  // 끝 칸 뒤 5분 안도 범위 밖(Q-286)
  for (const time of ['12:00:01', '12:03:00', '12:04:59']) assert.deepEqual(opened(`2026-11-30 ${time}`), [last, 'OUT_OF_RANGE'], time)
  // 모양이 다르거나 없는 날짜·시각
  for (const value of ['abc', '2026-11-28 12:00', '2026-11-28T12:00:00', '2026-11-31 12:00:00', '2026-02-29 00:00:00', '2026-11-28 24:00:00', '2026-11-28 12:60:00', ' 2026-11-28 12:00:00']) {
    assert.deepEqual(opened(value), [first, 'UNREADABLE'], value)
  }
})

test('시각은 브라우저 시간대에 기대지 않음', () => {
  const before = process.env.TZ
  try {
    for (const zone of ['Asia/Seoul', 'America/New_York', 'UTC']) {
      process.env.TZ = zone
      assert.equal(new Date(0).getTimezoneOffset(), { 'Asia/Seoul': -540, 'America/New_York': 300, UTC: 0 }[zone])
      assert.equal(parseTime('2026-11-01 01:30:00'), Date.UTC(2026, 10, 1, 1, 30) / 1000)
      assert.equal(stepTime(sample, openAt(sample, '2026-11-01 01:30:00').step), '2026-11-01 01:30:00')
      assert.equal(cell('B001', '2026-11-28 12:00:00').measuredText, '2026-09-24 22:00:00')
    }
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
})

test('더-55: 같은 초에 재고 수거한 뒤 재지 않으면 미확인(“수거 10:00”, 숫자 없음)이고 잰 시각은 그 초', () => {
  const replay = buildReplay(
    testAnswer(['B001'], [['B001', '2026-10-01 09:00:00', '50'], ['B001', '2026-10-01 10:00:00', '90']], [['B001', '2026-10-01 10:00:00']]),
  )
  const item = cell('B001', '2026-10-01 10:05:00', replay)
  assert.deepEqual([item.state, item.fillText, item.collectedShort], ['UNKNOWN', '–', '수거 10:00'])
  // 잰 시각은 수거와 같은 초의 측정(Q-307)
  assert.deepEqual([item.measuredText, item.agoText], ['2026-10-01 10:00:00', '1시간 안에 측정'])
  assert.deepEqual(counts('2026-10-01 10:05:00', replay), [0, 0, 1, 0])
})

test('더-55·Q-279: 수거 기록만 있고 재지 않았으면 측정 전이고, 마지막 수거 시각은 보임', () => {
  const replay = buildReplay(testAnswer(['B001'], [], [['B001', '2026-10-01 10:00:00']]))
  const item = cell('B001', '2026-10-02 00:00:00', replay)
  assert.deepEqual(
    [item.state, item.fillText, item.measuredText, item.agoText, item.collectedText, item.collectedShort],
    ['UNMEASURED', '–', '–', '–', '2026-10-01 10:00:00', null],
  )
  assert.deepEqual(counts('2026-10-02 00:00:00', replay), [0, 0, 0, 1])
})

/** from부터 to까지 5시간마다 잰 시험 원본 */
function every5Hours(from: string, to: string): [string, string, string][] {
  const rows: [string, string, string][] = []
  for (let second = parseTime(from)!; second <= parseTime(to)!; second += 5 * 3_600) {
    rows.push(['B001', new Date(second * 1000).toISOString().slice(0, 19).replace('T', ' '), '10'])
  }
  rows.push(['B001', to, '10'])
  return rows
}

test('더-55·Q-298: 범위 처음의 빈 구간은 첫 칸부터 끝 시각 칸까지, 마지막 기록 뒤의 빈 구간은 끝 칸까지', () => {
  const replay = buildReplay(testAnswer(['B001'], every5Hours('2026-09-01 06:00:00', '2026-11-30 06:00:00')))
  const head = gapText('2026-09-01 00:00:00', '2026-09-01 06:00:00')
  for (const time of ['00:00', '00:05', '06:00']) assert.deepEqual(at(`2026-09-01 ${time}:00`, replay).gaps, [head], time)
  assert.deepEqual(at('2026-09-01 06:05:00', replay).gaps, [])
  assert.deepEqual(at('2026-11-30 06:00:00', replay).gaps, [])
  assert.deepEqual(at('2026-11-30 12:00:00', replay).gaps, [gapText('2026-11-30 06:00:00', '2026-11-30 12:00:00')])
})

test('더-55·Q-302: 범위 앞에서 시작해 9/1 00:00:00에 끝나는 빈 구간은 첫 칸에만', () => {
  const replay = buildReplay(testAnswer(['B001'], [['B001', '2026-08-31 12:00:00', '10'], ...every5Hours('2026-09-01 00:00:00', '2026-11-30 11:00:00')]))
  assert.deepEqual(at('2026-09-01 00:00:00', replay).gaps, [gapText('2026-08-31 12:00:00', '2026-09-01 00:00:00')])
  assert.deepEqual(at('2026-09-01 00:05:00', replay).gaps, [])
  // 범위 앞의 측정은 첫 칸부터 값으로 씀(t 미만)
  assert.deepEqual([cell('B001', '2026-09-01 00:00:00', replay).state, cell('B001', '2026-09-01 00:00:00', replay).agoText], ['NORMAL', '12시간 전 측정'])
})

test('더-55·Q-305: 첫 칸에 빈 구간 둘이 맞으면 두 줄 모두, 다음 칸은 뒤의 한 줄', () => {
  const times = ['2026-08-31 12:00:00', '2026-09-01 00:00:00', '2026-09-01 08:00:00']
  const replay = buildReplay(testAnswer(['B001'], times.map((time) => ['B001', time, '10'])))
  const after = gapText('2026-09-01 00:00:00', '2026-09-01 08:00:00')
  assert.deepEqual(at('2026-09-01 00:00:00', replay).gaps, [gapText('2026-08-31 12:00:00', '2026-09-01 00:00:00'), after])
  assert.deepEqual(at('2026-09-01 00:05:00', replay).gaps, [after])
})

test('더-39·Q-266: 정확히 6시간은 안내, 5시간 59분은 안내 없음', () => {
  const replay = buildReplay(
    testAnswer(['B001'], [
      ['B001', '2026-09-01 00:00:00', '10'],
      ['B001', '2026-09-01 05:59:00', '10'],
      ['B001', '2026-09-01 11:59:00', '10'],
    ]),
  )
  assert.deepEqual(at('2026-09-01 03:00:00', replay).gaps, [])
  assert.deepEqual(at('2026-09-01 09:00:00', replay).gaps, [gapText('2026-09-01 05:59:00', '2026-09-01 11:59:00')])
})

test('더-55·Q-303: 모든 기록이 범위 뒤면 모든 칸이 측정 전이고 같은 안내', () => {
  const replay = buildReplay(testAnswer(['B001', 'B002'], [['B001', '2026-11-30 12:00:00', '10']], [['B002', '2026-12-01 00:00:00']]))
  const text = gapText('2026-09-01 00:00:00', '2026-11-30 12:00:00')
  for (const step of [0, 1, 12_345, replay.lastStep]) {
    const view = viewAt(replay, step)
    assert.deepEqual([view.counts.unmeasured, view.gaps], [2, [text]])
  }
})

// ── 재생 ──

/** ms 간격으로 그림을 frames번 그린 뒤의 칸과 주소를 고친 횟수 */
function run(replay: Replay, from: number, speed: (typeof SPEEDS)[number]['perSecond'], ms: number, frames: number) {
  let playback = startPlayback(replay, from)
  let step = from
  let ended = false
  const writes: number[] = []
  for (let index = 0; index <= frames && !ended; index += 1) {
    const now = 5_000 + index * ms
    const next = nextFrame(replay, playback, now, speed)
    ;({ playback, step, ended } = next)
    if (next.writes) writes.push(now)
  }
  return { step, ended, writes }
}

test('더-39: 속도 네 단계는 1초에 5분·1시간·6시간·1일이고 처음은 1시간', () => {
  assert.deepEqual(SPEEDS.map((item) => item.name), ['1초에 5분', '1초에 1시간', '1초에 6시간', '1초에 1일'])
  assert.equal(FIRST_SPEED, 3_600)
  // 50ms 그림 20번 = 1초
  assert.deepEqual(SPEEDS.map((item) => run(sample, 0, item.perSecond, 50, 20).step), [1, 12, 72, 288])
  // 느린 속도에서 그림이 잦아도 밀리지 않음(16ms × 625 = 10초)
  assert.equal(run(sample, 0, 300, 16, 625).step, 10)
})

test('재생: 한 그림에서 쓰는 실제 시간은 0.25초까지(탭이 숨었다 돌아옴)', () => {
  assert.equal(run(sample, 0, 3_600, 60_000, 1).step, 3)
  assert.equal(run(sample, 0, 3_600, 250, 1).step, 3)
})

test('재생: 첫 그림은 나아가지 않고, 주소는 재생 중 1초에 한 번까지', () => {
  assert.equal(run(sample, 100, 86_400, 16, 0).step, 100)
  const { writes } = run(sample, 0, 3_600, 20, 250) // 5초
  assert.equal(writes.length, 5)
  assert.ok(writes.every((time, at) => time - (writes[at - 1] ?? 5_000) >= 1_000))
})

test('더-39·Q-296: 11:55 칸에서 재생하면 끝 칸에서 멈추고, 끝 칸에서 다시 재생하면 첫 칸부터', () => {
  const end = run(sample, stepOf(sample, '2026-11-30 11:55:00'), 86_400, 50, 100)
  assert.deepEqual([end.ended, stepTime(sample, end.step)], [true, '2026-11-30 12:00:00'])
  const again = run(sample, sample.lastStep, 3_600, 50, 0)
  assert.deepEqual([again.ended, stepTime(sample, again.step)], [false, '2026-09-01 00:00:00'])
})
