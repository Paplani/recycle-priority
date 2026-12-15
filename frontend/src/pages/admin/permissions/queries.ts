import { fetchDelegations, fetchMenus, fetchPermissionLogs, fetchPermissions } from '../../../api/permissions.ts'
import { logsQuery, type PermissionsFilter } from '../../../lib/permissions.ts'

export const PERMISSIONS_KEY = ['permissions']

export const permissionTableOptions = {
  queryKey: [...PERMISSIONS_KEY, 'table'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchPermissions(signal),
}

/** 위임 목록과 받을 수 있는 사람(`candidates`). 20줄씩 */
export function delegationsOptions(page: string) {
  return {
    queryKey: [...PERMISSIONS_KEY, 'delegations', page],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchDelegations(page, signal),
  }
}

export const menusOptions = {
  queryKey: [...PERMISSIONS_KEY, 'menus'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchMenus(signal),
}

export function logsOptions(filter: PermissionsFilter) {
  const query = logsQuery(filter)
  return {
    queryKey: [...PERMISSIONS_KEY, 'logs', query],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchPermissionLogs(query, signal),
  }
}
