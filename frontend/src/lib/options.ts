// 목록·기간 비교의 기간·구역 선택지 조회 오류 (요구사항 6절 “선택지 조회만 실패”, Q-180)
import { toApiError } from '../api/errors.ts'

interface OptionAnswer {
  data: unknown
  error: unknown
}

/**
 * 실패해서 선택지가 비어 보일 조회들. 이것들만 다시 부른다.
 * 앞에서 받은 선택지가 남아 있으면 빈 선택지가 아니므로 넣지 않는다.
 * 400은 조회 조건(기간)이 틀린 것이라 본 조회가 같은 칸에 알린다. 두 번 알리지 않는다.
 */
export function failedOptions<T extends OptionAnswer>(queries: T[]): T[] {
  return queries.filter((query) => query.error && query.data === undefined && toApiError(query.error).status !== 400)
}

/**
 * 구역 칸을 쓸 수 없게 둘지(오류점검 R-6, 요구사항 6절 “빈 선택지로 보이지 않음”).
 * 그 기간의 구역 선택지를 받아 둔 것이 없고 조회가 실패했으면, 다시 시도로 받을 때까지 “전체” 하나로 열어 두지 않는다.
 * 받아 둔 선택지가 있으면(재조회만 실패) 그것을 그대로 쓴다.
 */
export function zonesUnavailable(zones: OptionAnswer): boolean {
  return failedOptions([zones]).length > 0
}

/** 실패한 선택지 조회 하나. which로 어느 선택지인지 안다(2026-12-09 Q-206 문구를 고를 때). */
export interface FailedOption {
  which: 'periods' | 'zones'
  error: unknown
}

/** 기간·구역 선택지 가운데 실패해 비어 보일 것(failedOptions와 같은 규칙)에 어느 것인지를 붙인다. */
export function failedOptionsOf<P extends OptionAnswer, Z extends OptionAnswer>(named: {
  periods: P
  zones: Z
}): (FailedOption & { query: P | Z })[] {
  return (['periods', 'zones'] as const)
    .filter((which) => failedOptions<OptionAnswer>([named[which]]).length > 0)
    .map((which) => ({ which, error: named[which].error, query: named[which] }))
}
