// 대시보드 답의 전날 같은 시각과의 차이·반복 초과 칸(설계 4.3절). 그 두 가지를 보지 않는 화면 시험이 채워 넣는 값이다:
// 전날 기간도, 같은 시각에 반영된 다른 기간도 없는 답(11/28과 같음).
import type { PrevDay, ZoneRepeat } from '../../src/api/dashboard.ts'

export const NO_PREV: PrevDay = {
  period: null,
  over_bins: null,
  over_count: null,
  measurement_count: null,
  diff: { over_bins: null, over_count: null },
  blank_reason: { over_bins: 'NO_PREV_PERIOD', over_count: 'NO_PREV_PERIOD' },
}

export const FEW_PERIODS: ZoneRepeat = { state: 'FEW_PERIODS', periods: [] }

/** 대시보드 답에 더하는 두 칸 */
export const NO_HISTORY = { prev_day: NO_PREV, repeat_state: 'FEW_PERIODS' as const }
