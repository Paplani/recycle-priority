import { fetchMember, fetchMemberLogs, fetchMembers } from '../../../api/members.ts'
import { membersQuery, type MemberFilter } from '../../../lib/members.ts'

// 상세에 다녀오는 동안 목록 값을 버리지 않는다. 돌아오면 바로 그려 보던 높이를 찾고, 다시 불러온다.
const KEEP = 30 * 60_000

export const MEMBERS_KEY = ['members']

export function memberListOptions(filter: MemberFilter) {
  const query = membersQuery(filter)
  return {
    queryKey: [...MEMBERS_KEY, 'list', query],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchMembers(query, signal),
    gcTime: KEEP,
  }
}

export function memberOptions(id: string) {
  return {
    queryKey: [...MEMBERS_KEY, 'detail', id],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchMember(id, signal),
  }
}

/** 그 회원의 작업 기록(Q-161). 회원을 바꾸면 MEMBERS_KEY로 함께 다시 부른다. */
export function memberLogsOptions(id: string, page: string) {
  return {
    queryKey: [...MEMBERS_KEY, 'logs', id, page],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchMemberLogs(id, page, signal),
  }
}
