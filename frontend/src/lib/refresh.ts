// 다시 부른 조회가 실패했을 때 화면에 남는 값과 그 시각 (요구사항 6절, Q-178·Q-187)
import { isServerTrouble, toApiError } from '../api/errors.ts'

interface Answer<T> {
  data: T | undefined
  error: unknown
}

/**
 * 화면에 보이는 값. QueryView(components/states.tsx)와 같은 규칙이다.
 * 같은 조건으로 다시 부른 조회가 서버 오류(500번대)나 연결 끊김으로 실패하면 앞의 값을 그대로 둔다(Q-178).
 * 그 밖의 실패(403·404 등)면 값을 보이지 않는다. 제목 줄의 기간·올린 시각도 이 값을 따른다(화면 QA M-04).
 */
export function shownData<T>(query: Answer<T>): T | undefined {
  if (query.data === undefined) return undefined
  if (!query.error) return query.data
  return isServerTrouble(toApiError(query.error)) ? query.data : undefined
}

/**
 * 새로고침 실패 문구의 “(마지막 성공 시각)”(Q-187): 지금 화면에 보이는 값을 받은 시각, 곧 제목 줄 “마지막 …”과 같은 시각.
 * 대시보드처럼 여러 조회로 된 화면도 같다(화면 QA M-10).
 * shownAt: 화면에 보이는 값을 받은 시각. 보이는 값이 아직 없을 때만 실패한 조회들의 가장 옛 시각을 쓴다.
 */
export function refreshFailedAt(shownAt: number | undefined, failedAts: number[]): number {
  return shownAt ?? Math.min(...failedAts)
}
