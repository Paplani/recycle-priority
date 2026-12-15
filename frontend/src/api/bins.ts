// 목록, 수거함 상세, 구역 상세, 기간 비교 (설계 4.3절). 소수는 글자로 온다.
import type { BinRow, NoResultAnswer, TrendPoint, ZoneRepeat } from './dashboard.ts'
import { download, request, type Download } from './client.ts'

interface OkAnswer {
  result_state: 'OK'
  period: { start: string; end: string }
  uploaded_at: string
}

/** 목록 (설계 4.1절: `{items, total, page, size}`) */
export interface BinList extends OkAnswer {
  /** 이 목록이 온 결과의 판(설계 4.3절). 뜻은 풀지 않고 CSV를 받을 때 그대로 다시 보낸다. */
  result_version: string
  items: BinRow[]
  total: number
  page: number
  size: number
}

export type RequestStatus = 'RECEIVED' | 'REVIEWING' | 'DONE' | 'HELD' | 'CANCELLED'
export type RequestResult = 'NEED_COLLECT' | 'NEED_CHECK' | 'ON_HOLD'

/** 그 수거함에 낸 자기 요청 중 가장 나중 것 (설계 4.3절) */
export interface MyRequest {
  id: number
  status: RequestStatus
  result: RequestResult | null
  /** 요청할 때 쓴 사유 */
  reason: string
  /** 처리 이유. 아직 처리하지 않았으면 null */
  handle_reason: string | null
  created_at: string
  handled_at: string | null
}

export interface BinDetail extends OkAnswer, BinRow {
  points: TrendPoint[]
  is_latest_period: boolean
  /** 사용자가 아니거나 낸 요청이 없으면 null */
  my_request: MyRequest | null
}

export interface ZoneDetail extends OkAnswer {
  /** 전체 구역이면 `all` */
  zone_id: string
  /** 전체 구역이면 null */
  zone_name: string | null
  over_count: number
  measurement_count: number
  /** 유효 관측이 0이면 null(“계산 불가”) */
  over_rate: string | null
  /** 전체 구역이면 null(반복 초과는 구역마다 판정, Q-288) */
  repeat: ZoneRepeat | null
  bins: BinRow[]
}

export interface CompareSide {
  period: { start: string; end: string }
  uploaded_at: string
  /** 그 기간 시간대 결과에 고른 구역 줄이 있는지(전체 구역이면 늘 true, Q-152·Q-185) */
  has_data: boolean
  /** has_data가 false면 null(Q-186) */
  over_count: number | null
  measurement_count: number | null
  over_rate: string | null
}

export interface CompareData extends OkAnswer {
  /** 구역을 골랐으면 그 구역. 전체면 null */
  zone: { zone_id: string; zone_name: string } | null
  base: CompareSide
  /** 비교 기간에 반영된 결과가 아예 없을 때만 null */
  compare: CompareSide | null
  /** 고른 기간 − 비교 기간(Q-12). 두 쪽이 모두 있고 둘 다 has_data가 true일 때만 있고, 아니면 null */
  diff: { over_count: number } | null
}

/** 목록 조회 조건. 서버의 이름이다. 빈 값은 보내지 않는다. */
export interface BinsQuery {
  period_start: string
  q?: string
  zone_id?: string
  bin_type?: string
  state?: string
  sort?: string
  order?: string
  page?: string
}

interface Options {
  signal?: AbortSignal
}

export function fetchBins(query: BinsQuery, options: Options): Promise<BinList | NoResultAnswer> {
  return request('/api/bins', { ...options, query: { ...query } })
}

/** 목록 CSV(설계 4.9절). 조건은 목록과 같고 쪽만 없다. result_version은 화면에 보이는 목록의 것 */
export interface BinsExportQuery extends Omit<BinsQuery, 'page'> {
  result_version: string
}

export function downloadBins(query: BinsExportQuery): Promise<Download> {
  return download('/api/bins/export', { ...query })
}

export function fetchBin(binId: string, periodStart: string, options: Options): Promise<BinDetail | NoResultAnswer> {
  return request(`/api/bins/${encodeURIComponent(binId)}`, { ...options, query: { period_start: periodStart } })
}

export function fetchZone(zoneId: string, periodStart: string, options: Options): Promise<ZoneDetail | NoResultAnswer> {
  return request(`/api/zones/${encodeURIComponent(zoneId)}`, { ...options, query: { period_start: periodStart } })
}

export function fetchCompare(
  periodStart: string,
  compareStart: string,
  zoneId: string,
  options: Options,
): Promise<CompareData | NoResultAnswer> {
  return request('/api/dashboard/compare', {
    ...options,
    query: { period_start: periodStart, compare_start: compareStart, zone_id: zoneId },
  })
}
