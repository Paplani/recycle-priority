// 권한·위임·메뉴·기록 (설계 3.2·4.5절). 응답의 칸 이름은 서버의 `backend/app/schemas/admin.py`와 같다.
import { request } from './client.ts'
import type { Action, MenuCode, Role } from './types.ts'

/** 역할 × 메뉴 × 기능의 한 칸. 줄이 없으면 그 역할에 줄 수 없는 권한(표의 “–”)이다. */
export interface PermissionCell {
  role: Role
  menu: MenuCode
  action: Action
  granted: boolean
  /** 내가 이 칸을 바꿀 수 있는지(설계 4.5절 “내가 바꿀 수 있는 칸”) */
  can_change: boolean
}

export interface PermissionTable {
  /** 높은 역할부터 */
  roles: Role[]
  actions: Action[]
  /** 메뉴의 순서대로. 서버는 메뉴 설정 한 줄(AdminMenu)을 모두 주지만 화면은 code와 name만 쓴다. */
  menus: { code: MenuCode; name: string }[]
  /** 줄이 있는 칸만 온다. 없는 칸은 “–” */
  cells: PermissionCell[]
}

export interface PermissionChange {
  role: Role
  menu: MenuCode
  action: Action
  granted: boolean
}

export function fetchPermissions(signal?: AbortSignal): Promise<PermissionTable> {
  return request<PermissionTable>('/api/admin/permissions', { signal })
}

/** 하나라도 안 되면 모두 저장하지 않고 403(설계 4.5절). 400의 칸 이름은 `changes.0.menu`처럼 온다. 성공하면 새 표 */
export function savePermissions(changes: PermissionChange[]): Promise<PermissionTable> {
  return request<PermissionTable>('/api/admin/permissions', { method: 'PUT', body: { changes } })
}

/** 메뉴 설정 한 줄 */
export interface AdminMenu {
  code: MenuCode
  name: string
  path: string | null
  area: 'USER' | 'ADMIN'
  sort_order: number
  is_active: boolean
  /** 끌 수 없는 메뉴(권한·메뉴 관리) */
  is_fixed: boolean
  /** 위쪽 메뉴 줄에 보이는 메뉴인지 */
  in_nav: boolean
}

/** 메뉴 저장에 보내는 한 줄(설계 4.5절). 순서는 사람이 쓴 글이 숫자가 아니면 글 그대로 보내 서버가 400을 준다. */
export interface MenuSave {
  code: MenuCode
  name: string
  sort_order: number | string
  is_active: boolean
}

export function fetchMenus(signal?: AbortSignal): Promise<AdminMenu[]> {
  return request<AdminMenu[]>('/api/admin/menus', { signal })
}

/** 최고관리자만. 400의 칸 이름은 보낸 배열의 순서로 `0.name`처럼 온다. 성공하면 메뉴 전체 */
export function saveMenus(menus: MenuSave[]): Promise<AdminMenu[]> {
  return request<AdminMenu[]>('/api/admin/menus', { method: 'PUT', body: menus })
}

/** 위임을 받을 수 있는 관리자: 부르는 사람보다 낮은 역할의 켜진 관리자(서버가 고름) */
export interface Grantee {
  id: number
  login_id: string
  display_name: string
  role: Role
}

export interface Delegation {
  id: number
  grantee_id: number
  grantee_login_id: string
  grantee_name: string
  grantee_role: Role
  target_role: Role
  menu: MenuCode
  menu_name: string
  action: Action
  is_active: boolean
  granted_by_id: number
  granted_by_login_id: string
  created_at: string
  revoked_by_login_id: string | null
  revoked_at: string | null
  /** 내가 이 위임을 거둘 수 있는지. 켜진 위임에서만 true(Q-160) */
  can_revoke: boolean
}

/** 위임 목록. 켜진 것부터, 최근 것부터 20줄씩 */
export interface DelegationList {
  items: Delegation[]
  total: number
  page: number
  size: number
  /** 위임을 받을 수 있는 사람. 회원 메뉴가 없어도 고를 수 있게 서버가 준다. */
  candidates: Grantee[]
}

export interface DelegationForm {
  grantee_id: number
  target_role: Role
  menu: MenuCode
  action: Action
}

export function fetchDelegations(page: string, signal?: AbortSignal): Promise<DelegationList> {
  const query = page === '' ? {} : { page }
  return request<DelegationList>('/api/admin/delegations', { query, signal })
}

/** 201과 그 위임. 이미 켜진 같은 위임이면 그대로, 거둔 것이면 다시 켜서 준다(Q-158). */
export function createDelegation(body: DelegationForm): Promise<Delegation> {
  return request<Delegation>('/api/admin/delegations', { method: 'POST', body })
}

/** 본문 없이 보내고 204를 받는다. 이미 거둔 것도 204 */
export function revokeDelegation(id: number): Promise<unknown> {
  return request<unknown>(`/api/admin/delegations/${id}`, { method: 'DELETE' })
}

export type LogKind = 'PERMISSION' | 'DELEGATION' | 'MENU' | 'ROLE'

/** 변경 기록 한 줄. 바꾼 값은 서버가 글자로 준다. */
export interface PermissionLog {
  id: number
  kind: LogKind
  target_role: Role | null
  target_user_id: number | null
  target_login_id: string | null
  menu: MenuCode | null
  menu_name: string | null
  action: Action | null
  /** PERMISSION·DELEGATION: GRANT·REVOKE, MENU: NAME·SORT_ORDER·ACTIVE, ROLE: CHANGE */
  change_type: string
  before_value: string | null
  after_value: string | null
  /** 서버 명령으로 한 일이면 없음 */
  actor_id: number | null
  actor_login_id: string | null
  created_at: string
}

export interface PermissionLogList {
  items: PermissionLog[]
  total: number
  page: number
  size: number
}

export interface LogsQuery {
  kind?: string
  role?: string
  page?: string
}

export function fetchPermissionLogs(query: LogsQuery, signal?: AbortSignal): Promise<PermissionLogList> {
  return request<PermissionLogList>('/api/admin/permission-logs', { query: { ...query }, signal })
}
