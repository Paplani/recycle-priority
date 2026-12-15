// 지난 자료 재생 (설계 4.9절, FR-32). 소수는 글자로 온다.
import { request } from './client.ts'

/** [기준 시각부터의 초(범위 앞이면 음수), 적재율 글자(반올림 전), 초과면 1]. 초의 차례로 온다. */
export type ReplayMeasurement = [seconds: number, fillPct: string, over: 0 | 1]

export interface ReplayData {
  has_raw: true
  range: { start: string; end: string }
  step_minutes: number
  /** 초를 세는 기준 시각 */
  base: string
  zones: { zone_id: string; zone_name: string; bins: { bin_id: string; bin_name: string; threshold_pct: string }[] }[]
  measurements: Record<string, ReplayMeasurement[]>
  /** 수거 시각. 기준 시각부터의 초 */
  collections: Record<string, number[]>
  gaps: { start: string; end: string }[]
}

export type ReplayAnswer = ReplayData | { has_raw: false }

export function fetchReplay(signal?: AbortSignal): Promise<ReplayAnswer> {
  return request('/api/replay', { signal })
}
