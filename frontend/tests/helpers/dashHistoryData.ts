// 대시보드 차이·반복 초과 시험의 흉내 답(요구사항 더-51~54·59, 설계 4.3·4.9절 모양).
// 숫자는 진짜 결과(11/28·11/29·11/30 갱신)의 구역별 초과·유효 관측과 요구사항 1.3절의 값이고, 나머지는 시험 자료다.
import type { ZoneDetail } from '../../src/api/bins.ts'
import type { BinRow, DashboardData, DiffBlank, PrevDay, RepeatPeriod, ZoneCount, ZoneRepeat } from '../../src/api/dashboard.ts'

const day = (date: string, from = '00', to = '12') => ({ start: `2026-${date} ${from}:00:00`, end: `2026-${date} ${to}:00:00` })
export const D28 = day('11-28')
export const D29 = day('11-29')
export const D30 = day('11-30')
export const UPLOADED = '2026-12-03 10:00:00'

const NAMES: Record<string, string> = {
  PZ001: '금촌2동 행정복지센터',
  PZ002: '운정1동 행정복지센터',
  PZ003: '문산 행정복지센터',
  PZ004: '월롱면 행정복지센터',
  PZ005: '운정1동 행정복지센터',
  PZ006: '중앙도서관',
  PZ007: '운정3동 행정복지센터',
  PZ008: '금촌3동 행정복지센터',
  PZ009: '산내마을 9단지(908동 분리수거장)',
  PZ010: '산내마을 9단지(912동 분리수거장)',
  PZ011: '파주시 자원봉사센터',
  PZ012: '파주중앙도서관',
  PZ013: '운정5동행정복지센터',
  PZ014: '파주읍행정복지센터',
  PZ015: '월롱면 행정복지센터',
}

const FEW_PERIODS: ZoneRepeat = { state: 'FEW_PERIODS', periods: [] }
const FEW_OBS: ZoneRepeat = { state: 'FEW_OBS', periods: [] }
const NOT_REPEAT: ZoneRepeat = { state: 'NOT_REPEAT', periods: [] }
const of = (start: string, rate: string): RepeatPeriod => ({ start, rate })
const REPEATS: Record<string, ZoneRepeat> = {
  PZ001: FEW_OBS,
  PZ006: FEW_OBS,
  PZ010: FEW_OBS,
  // 10% 이상인 기간이 하나뿐이라 반복 초과가 아니지만 periods에는 들어 있다
  PZ002: { state: 'NOT_REPEAT', periods: [of(D29.start, '18.18')] },
  PZ005: { state: 'REPEAT', periods: [of(D28.start, '11.11'), of(D29.start, '12.50')] },
  PZ011: { state: 'REPEAT', periods: [of(D28.start, '10.71'), of(D29.start, '18.18')] },
}
/** 시험 자료: 세 기간 모두 10% 이상(Q-283) */
export const THREE: ZoneRepeat = {
  state: 'REPEAT',
  periods: [of('2026-11-27 00:00:00', '11.11'), of(D28.start, '12.50'), of(D29.start, '15.00')],
}

type Counts = [string, number, number][]
const COUNTS28: Counts = [
  ['PZ007', 3, 25], ['PZ005', 3, 27], ['PZ011', 3, 28], ['PZ010', 3, 29], ['PZ001', 1, 16], ['PZ009', 1, 20], ['PZ012', 1, 24],
  ['PZ013', 1, 24], ['PZ015', 1, 25], ['PZ006', 1, 26], ['PZ004', 1, 28], ['PZ003', 1, 29], ['PZ014', 1, 30], ['PZ002', 0, 31], ['PZ008', 0, 30],
]
const COUNTS29: Counts = [
  ['PZ014', 5, 31], ['PZ002', 4, 22], ['PZ011', 4, 22], ['PZ003', 4, 26], ['PZ008', 4, 35], ['PZ005', 3, 24], ['PZ012', 2, 26],
  ['PZ001', 1, 12], ['PZ004', 1, 22], ['PZ013', 1, 23], ['PZ015', 1, 23], ['PZ006', 0, 15], ['PZ007', 0, 20], ['PZ009', 0, 25], ['PZ010', 0, 17],
]
const COUNTS30: Counts = Object.keys(NAMES).map((id) => (id === 'PZ001' ? [id, 1, 5] : [id, 0, 0]))

const rate = (over: number, all: number) => (all === 0 ? null : String((over / all) * 100))
function zonesOf(counts: Counts, repeatOf: (id: string) => ZoneRepeat): ZoneCount[] {
  return counts.map(([id, over, all]) => ({
    zone_id: id,
    zone_name: NAMES[id]!,
    over_count: over,
    measurement_count: all,
    over_rate: rate(over, all),
    repeat: repeatOf(id),
  }))
}
const judged = (id: string) => REPEATS[id] ?? NOT_REPEAT

/** 11/30의 수거 순서 앞 5개(요구사항 1.3절) */
export const ORDER30 = ['B008', 'B004', 'B111', 'B062', 'B110']
const bin = (id: string, rank: number): BinRow => ({
  rank,
  bin_id: id,
  bin_name: `시험 수거함 ${id}`,
  zone_id: 'PZ014',
  zone_name: NAMES.PZ014!,
  bin_type: '종이팩',
  fill_pct: '95.00',
  threshold_pct: '80.00',
  over_by: '15.00',
  measured_at: '2026-11-30 11:00:00',
  days_ago: 0,
  last_collected_at: '2026-11-28 10:00:00',
  state: 'OVER',
})

interface Prev {
  period: { start: string; end: string } | null
  bins: number | null
  count: number | null
  seen: number | null
}
function prevOf(prev: Prev, bins: number | null, count: number | null, blank: [DiffBlank | null, DiffBlank | null] = [null, null]): PrevDay {
  return {
    period: prev.period,
    over_bins: prev.bins,
    over_count: prev.count,
    measurement_count: prev.seen,
    diff: { over_bins: bins, over_count: count },
    blank_reason: { over_bins: blank[0], over_count: blank[1] },
  }
}
const NONE: Prev = { period: null, bins: null, count: null, seen: null }

/** over: 최신 상태 초과 수거함 수. total: 최신 상태 수거함 수(0이면 “조건에 맞는 데이터가 없습니다”) */
function dash(
  period: { start: string; end: string },
  [over, total]: [number, number],
  [count, seen]: [number, number],
  prev: PrevDay,
  zones: ZoneCount[],
  repeatState: DashboardData['repeat_state'] = 'OK',
): DashboardData {
  return {
    result_state: 'OK',
    period,
    uploaded_at: UPLOADED,
    kpi: { over_bins: over, over_count: count },
    measurement_count: seen,
    over_rate: rate(count, seen),
    prev_day: prev,
    states: { over, normal: total - over, unknown: 0, total },
    repeat_state: repeatState,
    zones,
    recommended: total === 0 ? [] : ORDER30.slice(0, Math.min(5, over)).map((id, at) => bin(id, at + 1)),
    bins: total === 0 ? [] : ORDER30.map((id) => ({ bin_id: id, bin_name: `시험 수거함 ${id}` })),
    default_bin_id: total === 0 ? null : ORDER30[0]!,
  }
}

const P28: Prev = { period: D28, bins: 10, count: 21, seen: 392 }
const P29: Prev = { period: D29, bins: 9, count: 30, seen: 343 }
const ONE: Prev = { period: D29, bins: 2, count: 5, seen: 31 }
const one = (id: string, over: number, all: number, repeat = judged(id)) => zonesOf([[id, over, all]], () => repeat)

/** 이름: 흉내 서버가 줄 대시보드 답 */
export const DASHBOARDS: Record<string, DashboardData> = {
  // 더-51
  d28: dash(D28, [10, 120], [21, 392], prevOf(NONE, null, null, ['NO_PREV_PERIOD', 'NO_PREV_PERIOD']), zonesOf(COUNTS28, () => FEW_PERIODS), 'FEW_PERIODS'),
  d29: dash(D29, [9, 120], [30, 343], prevOf(P28, -1, 9), zonesOf(COUNTS29, judged)),
  d30: dash(D30, [20, 120], [1, 5], prevOf(P29, 11, -29), zonesOf(COUNTS30, judged)),
  d30PZ014: dash(D30, [4, 8], [0, 0], prevOf(ONE, 2, null, [null, 'BASE_ZERO']), one('PZ014', 0, 0)),
  // 더-52
  noon29: dash(day('11-29', '12', '24'), [9, 120], [12, 300], prevOf(NONE, null, null, ['NO_PREV_PERIOD', 'NO_PREV_PERIOD']), zonesOf(COUNTS29, () => FEW_PERIODS), 'FEW_PERIODS'),
  noPrevZone: dash(D30, [4, 8], [3, 30], prevOf({ ...ONE, count: null, seen: null }, 2, null, [null, 'NO_PREV_ZONE']), one('PZ014', 3, 30)),
  noPrevZoneZero: dash(D30, [4, 8], [0, 0], prevOf({ ...ONE, count: null, seen: null }, 2, null, [null, 'NO_PREV_ZONE']), one('PZ014', 0, 0)),
  prevZero: dash(D30, [4, 8], [3, 30], prevOf({ ...ONE, count: 0, seen: 0 }, 2, null, [null, 'PREV_ZERO']), one('PZ014', 3, 30)),
  bothZero: dash(D30, [4, 8], [0, 0], prevOf({ ...ONE, count: 0, seen: 0 }, 2, null, [null, 'BOTH_ZERO']), one('PZ014', 0, 0)),
  same: dash(D30, [9, 120], [30, 340], prevOf(P29, 0, 0), zonesOf(COUNTS29, judged)),
  noHours: dash(D30, [4, 8], [0, 0], prevOf(ONE, 2, null, [null, 'BASE_ZERO']), []),
  noPrevBins: dash(D30, [4, 8], [3, 30], prevOf({ ...ONE, bins: 0 }, 4, -2), one('PZ014', 3, 30)),
  noLatest: dash(D30, [0, 0], [3, 30], prevOf(ONE, -2, -2), one('PZ014', 3, 30)),
  // 더-54·59
  three: dash(D29, [4, 8], [3, 20], prevOf(P28, -6, -18), one('PZ014', 3, 20, THREE)),
  d29PZ001: dash(D29, [1, 8], [1, 12], prevOf({ period: D28, bins: 1, count: 1, seen: 16 }, 0, 0), one('PZ001', 1, 12)),
}

function detail(id: string, period: { start: string; end: string }, [over, all]: [number, number], repeat: ZoneRepeat | null): ZoneDetail {
  return {
    result_state: 'OK',
    period,
    uploaded_at: UPLOADED,
    zone_id: id,
    zone_name: id === 'all' ? null : NAMES[id]!,
    over_count: over,
    measurement_count: all,
    over_rate: rate(over, all),
    repeat,
    bins: [{ ...bin('B008', 1), zone_id: id === 'all' ? 'PZ014' : id }],
  }
}

/** 이름: 흉내 서버가 줄 구역 상세 답 */
export const DETAILS: Record<string, ZoneDetail> = {
  z28PZ001: detail('PZ001', D28, [1, 16], FEW_PERIODS),
  z29PZ005: detail('PZ005', D29, [3, 24], REPEATS.PZ005!),
  z30PZ005: detail('PZ005', D30, [0, 0], REPEATS.PZ005!),
  z30PZ011: detail('PZ011', D30, [0, 0], REPEATS.PZ011!),
  z29PZ001: detail('PZ001', D29, [1, 12], FEW_OBS),
  z29PZ002: detail('PZ002', D29, [4, 22], REPEATS.PZ002!),
  z29PZ007: detail('PZ007', D29, [0, 20], NOT_REPEAT),
  z29three: detail('PZ010', D29, [3, 20], THREE),
  z28all: detail('all', D28, [21, 392], null),
  z30all: detail('all', D30, [1, 5], null),
}
