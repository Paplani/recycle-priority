// 대시보드 (설계 4.3절). 소수는 글자로 온다.
import { request } from './client.ts'

export interface AppliedPeriod {
  start: string
  end: string
  uploaded_at: string
}

/** 결과를 읽는 API의 공통 모양 (설계 4.1절) */
export interface NoResultAnswer {
  result_state: 'NO_RESULT'
}
interface OkAnswer {
  result_state: 'OK'
  period: { start: string; end: string }
  uploaded_at: string
}

export type BinState = 'OVER' | 'NORMAL' | 'UNKNOWN'

/** 수거함 한 줄. 목록 화면과 같은 모양이다. */
export interface BinRow {
  rank: number
  bin_id: string
  bin_name: string
  zone_id: string
  zone_name: string
  bin_type: string
  fill_pct: string | null
  threshold_pct: string
  over_by: string | null
  measured_at: string | null
  days_ago: number | null
  last_collected_at: string | null
  state: BinState
  /** 목록(`/api/bins`)에만 있다. 대기 목록에 대기 중인지. QUEUE.READ가 없으면 null(설계 4.3절, Q-201) */
  queued?: boolean | null
}

/** 반복 초과를 판정한 결과 (설계 4.3절) */
export type RepeatState = 'REPEAT' | 'NOT_REPEAT' | 'FEW_PERIODS' | 'FEW_OBS'

/** 10% 이상인 기간과 그 비율(서버가 반올림한 글자). 오래된 것부터 */
export interface RepeatPeriod {
  start: string
  rate: string
}

/** 구역의 반복 초과. `periods`는 NOT_REPEAT에도 하나 있을 수 있으므로 반복 초과인지는 `state`로만 본다. */
export interface ZoneRepeat {
  state: RepeatState
  periods: RepeatPeriod[]
}

/** 전날 같은 시각과의 차이를 비운 까닭 (설계 4.9절 `blank_reason` 표) */
export type DiffBlank = 'NO_PREV_PERIOD' | 'NO_PREV_ZONE' | 'BASE_ZERO' | 'PREV_ZERO' | 'BOTH_ZERO'

/** 전날 같은 시각 기간과 견준 것 (설계 4.3절). 견준 기간이 반영되지 않았으면 period와 숫자가 null */
export interface PrevDay {
  period: { start: string; end: string } | null
  over_bins: number | null
  over_count: number | null
  measurement_count: number | null
  /** 고른 기간 − 전날 같은 시각 */
  diff: { over_bins: number | null; over_count: number | null }
  blank_reason: { over_bins: DiffBlank | null; over_count: DiffBlank | null }
}

export interface ZoneCount {
  zone_id: string
  zone_name: string
  over_count: number
  measurement_count: number
  /** 유효 관측이 0이면 null(“계산 불가”) */
  over_rate: string | null
  repeat: ZoneRepeat
}

export interface DashboardData extends OkAnswer {
  kpi: { over_bins: number; over_count: number }
  measurement_count: number
  prev_day: PrevDay
  over_rate: string | null
  states: { over: number; normal: number; unknown: number; total: number }
  /** 같은 시각에 반영된 기간이 2개보다 적으면 FEW_PERIODS */
  repeat_state: 'OK' | 'FEW_PERIODS'
  zones: ZoneCount[]
  recommended: BinRow[]
  bins: { bin_id: string; bin_name: string }[]
  default_bin_id: string | null
}

export interface TrendPoint {
  hour_start: string
  measurement_count: number
  over_count: number
  avg_fill_pct: string | null
}

export interface TrendData extends OkAnswer {
  bin: { bin_id: string; bin_name: string }
  /** 최신 상태 파일에 빠진 수거함은 기준을 모른다(Q-106). */
  threshold_pct: string | null
  points: TrendPoint[]
}

export interface ZoneName {
  zone_id: string
  zone_name: string
}

export interface ZoneList extends OkAnswer {
  zones: ZoneName[]
}

interface Options {
  signal?: AbortSignal
  /** 사람이 하지 않은 요청이면 로그인 시간을 늘리지 않는다. */
  auto?: boolean
}

export function fetchPeriods(options: Options): Promise<AppliedPeriod[]> {
  return request('/api/periods', options)
}

export function fetchZones(periodStart: string, options: Options): Promise<ZoneList | NoResultAnswer> {
  return request('/api/zones', { ...options, query: { period_start: periodStart } })
}

export function fetchDashboard(
  periodStart: string,
  zoneId: string,
  options: Options,
): Promise<DashboardData | NoResultAnswer> {
  return request('/api/dashboard', { ...options, query: { period_start: periodStart, zone_id: zoneId } })
}

export function fetchTrend(
  periodStart: string,
  binId: string,
  options: Options,
): Promise<TrendData | NoResultAnswer> {
  return request('/api/dashboard/trend', { ...options, query: { period_start: periodStart, bin_id: binId } })
}
