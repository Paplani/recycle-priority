// 주소의 고른 기간이 반영된 기간인지 보는 규칙 (설계 5.2절 “조건은 주소에 남긴다”, 2026-12-09 Q-205).
// 대시보드·목록·수거함 상세·구역 상세는 PeriodGate가, 기간 비교의 고른 기간은 CompareView가 쓴다.

interface PeriodsAnswer {
  data: { start: string }[] | undefined
  error: unknown
  isFetching: boolean
  /** 이 화면을 연 뒤 받았거나, 받은 지 오래되지 않았는지(대시보드의 “새로 받은 목록”과 같은 뜻) */
  fresh: boolean
}

/**
 * - view: 그 기간의 화면을 그린다. 반영된 기간이거나, 기간 목록을 받지 못해 가를 수 없을 때(화면이 오류를 알림).
 * - first: 기간을 고르지 않았거나 반영되지 않은 기간이다. 가장 새 반영 기간으로 옮기거나 “반영된 결과가 없습니다”.
 * - wait: 새 기간 목록을 받는 중이다. 앞에서 받아 둔 옛 목록만으로 반영되지 않았다고 정하지 않는다.
 */
export function periodRoute(period: string, periods: PeriodsAnswer): 'view' | 'first' | 'wait' {
  if (period === '') return 'first'
  if (periods.data?.some((item) => item.start === period)) return 'view'
  if (periods.fresh && periods.data !== undefined) return 'first'
  if (periods.error && !periods.isFetching) return 'view'
  return 'wait'
}

/**
 * 이미 그린 기간(viewed)의 화면은 기간 목록을 다시 받는 동안(wait) 지우지 않는다.
 * 지우면 다시 그려진 화면의 조회가 기간 목록을 또 불러(실패한 조회는 화면이 붙을 때 다시 부름) 그렸다 지웠다를 끝없이 되풀이한다
 * (기간 목록이 500일 때. 오류점검 R-8 시험에서 찾음). 다시 받은 뒤 반영되지 않은 기간으로 나오면 first로 옮긴다.
 */
export function keptRoute(route: 'view' | 'first' | 'wait', viewed: string | null, period: string): 'view' | 'first' | 'wait' {
  return route === 'wait' && viewed !== null && viewed === period ? 'view' : route
}

/** 반영되지 않은 기간의 주소에서 가장 새 기간으로 옮길 때 주소에 붙이는 표시. 옮긴 화면이 알림을 보인다. */
export interface PeriodFallbackState {
  periodFallback?: true
}

export function arrivedByFallback(state: unknown): boolean {
  return (state as PeriodFallbackState | null)?.periodFallback === true
}

/**
 * 알림을 보일 기간(없으면 null). 옮겨 온 기간을 기억해, 그 뒤 화면이 주소를 바꿔도(구역을 전체로 돌림 등) 같은 기간이면 남긴다.
 * 사람이 다른 기간을 고르면 지운다.
 */
export function nextFallback(arrived: boolean, remembered: string | null, period: string): string | null {
  if (arrived) return period
  return remembered === period ? remembered : null
}

/** 반영되지 않은 고른 기간을 가장 새 반영 기간으로 바꾼다. 다른 조건은 그대로 둔다. */
export function withLatestPeriod(params: URLSearchParams, latest: string): URLSearchParams {
  const next = new URLSearchParams(params)
  next.set('period', latest)
  return next
}
