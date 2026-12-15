import { fetchReplay } from '../../api/replay.ts'
import { buildReplay, type Replay } from '../../lib/replay.ts'

/**
 * 재생 자료 전부(설계 5.3절 “불러오기”: 화면을 열 때 한 번). 원본이 없으면 'NO_RAW'.
 * opening은 화면을 연 번호다. 열 때마다 새로 받아, 원본을 다시 넣었으면 다음에 열 때 새 원본이 보인다.
 * 측정이 약 5만 개라 화면을 떠나면 바로 버리고, 앞 답과 하나하나 견주지 않는다.
 */
export function replayQueryOptions(opening: string) {
  return {
    queryKey: ['replay', opening],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Replay | 'NO_RAW'> => {
      const answer = await fetchReplay(signal)
      return answer.has_raw ? buildReplay(answer) : 'NO_RAW'
    },
    gcTime: 0,
    staleTime: Infinity,
    structuralSharing: false,
  }
}
