import { fetchAction, fetchActions, fetchMyInspections } from '../../api/inspections.ts'
import { actionsQuery, requestsQuery, type ActionFilter, type RequestFilter } from '../../lib/inspections.ts'

// 상세에 다녀오는 동안 목록 값을 버리지 않는다. 돌아오면 바로 그려 보던 높이를 찾고, 다시 불러온다.
const KEEP = 30 * 60_000

/** 요청을 내거나 바꾸면 이 열쇠로 모두 다시 부른다. 수거함 상세의 내 요청도 함께 부른다. */
export const INSPECTIONS_KEY = ['inspections']

export function myRequestsOptions(filter: RequestFilter) {
  const query = requestsQuery(filter)
  return {
    queryKey: [...INSPECTIONS_KEY, 'mine', query],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchMyInspections(query, { signal }),
    gcTime: KEEP,
  }
}

export function actionListOptions(filter: ActionFilter) {
  const query = actionsQuery(filter)
  return {
    queryKey: [...INSPECTIONS_KEY, 'admin', 'list', query],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchActions(query, { signal }),
    gcTime: KEEP,
  }
}

export function actionOptions(id: string) {
  return {
    queryKey: [...INSPECTIONS_KEY, 'admin', 'detail', id],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchAction(id, { signal }),
  }
}
