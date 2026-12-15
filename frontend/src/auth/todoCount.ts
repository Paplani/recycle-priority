// 관리자 메뉴의 할 일 수를 부르고 기억한다(설계 5.2절 “관리자 메뉴의 할 일 수”, FR-34, Q-254·Q-256).
// 부르는 때는 사람이 한 동작뿐이다: 관리자 화면에서 주소의 경로가 바뀔 때(Header), 조치 요청 관리의 상태 바꾸기와
// 대기 목록의 완료·지우기·고치기가 성공한 직후, 그 밖에 수가 바뀌었을 수 있는 때(Q-300: 409·404 뒤 다시 불러올 때,
// 답을 못 받은 뒤 “지금 상태 확인”)(recount). 저절로 되풀이해 부르지 않으므로 조회는 꺼 둔 채(enabled: false)
// 값만 읽고, 부를 때는 fetchQuery로 직접 부른다. auto=1을 붙이지 않는다.
import { useQuery } from '@tanstack/react-query'
import { fetchReceivedCount } from '../api/inspections.ts'
import { fetchOverdueCount } from '../api/queue.ts'
import { toApiError } from '../api/errors.ts'
import type { Me } from '../api/types.ts'
import { queryClient } from '../lib/queryClient.ts'
import { countKindsFor, type CountKind } from '../lib/todoCount.ts'
import { knownMe, recheckMe } from './session.ts'

/** 목록·상세의 열쇠(['inspections'], ['queue'])와 겹치지 않게 따로 둔다(그 목록을 다시 불러도 같이 불리지 않게). */
const countKey = (kind: CountKind) => ['todoCount', kind] as const

async function fetchCount(kind: CountKind): Promise<number> {
  if (kind === 'received') return (await fetchReceivedCount()).received
  return (await fetchOverdueCount()).overdue
}

/**
 * 셀 때의 실패(요구사항 6절 “할 일 수”, Q-256). 숫자 자리는 조회가 실패 상태라 비어 보인다(useTodoCount).
 * 500·연결 끊김: 문구 없이 비움. 다음에 셀 때 다시 부른다.
 * 401: api/client.ts가 조회 401처럼 “다시 로그인해 주세요” → 로그인 화면으로 보낸다.
 * 403: 메뉴를 다시 받아 메뉴 줄을 새로 그린다(그 메뉴가 빠짐). 로그인 유지. 권한 없음 안내 화면으로 보내지 않는다.
 *   api/client.ts가 이 요청을 사람이 한 것으로 알려(auto 없음) 지금 화면을 적어 두므로, 다시 받은 메뉴에서
 *   지금 화면의 메뉴도 빠졌으면 Layout이 “이 메뉴를 볼 권한이 없어졌습니다”를 보인다(Q-220 줄).
 */
function whenFailed(cause: unknown): void {
  if (toApiError(cause).status === 403) void recheckMe().catch(() => {})
}

function countOne(kind: CountKind): void {
  queryClient
    .fetchQuery({ queryKey: countKey(kind), queryFn: () => fetchCount(kind), staleTime: 0 })
    .catch(whenFailed)
}

/** 관리자 화면에서 주소의 경로가 바뀌었을 때(Header): 셀 수 있는 것을 모두 센다. */
export function countAll(me: Pick<Me, 'menus'>): void {
  for (const kind of countKindsFor(me)) countOne(kind)
}

/**
 * 처리 직후 다시 센다: 조치 요청 관리의 상태 바꾸기 → received, 대기 목록의 완료·지우기·고치기 → overdue.
 * Q-300의 때(409·404 뒤 다시 불러올 때, 답을 못 받은 뒤 “지금 상태 확인”)에도 같은 것을 센다.
 * 그 메뉴의 조회가 꺼져 있으면 부르지 않는다. 처리 전에 보낸 셈이 아직 오는 중이면 그것을 거두고 새로 센다.
 */
export function recount(kind: CountKind): void {
  if (!countKindsFor(knownMe()).includes(kind)) return
  void queryClient.cancelQueries({ queryKey: countKey(kind) }).then(() => countOne(kind))
}

/** 메뉴 줄에 보일 숫자. 아직 안 셌거나 마지막 셈이 실패했으면 undefined(숫자 자리를 비움) */
export function useTodoCount(kind: CountKind): number | undefined {
  const query = useQuery({ queryKey: countKey(kind), queryFn: () => fetchCount(kind), enabled: false })
  return query.status === 'success' ? query.data : undefined
}
