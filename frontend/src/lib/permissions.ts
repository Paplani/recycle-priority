// 권한·메뉴 관리 화면의 규칙 (설계 3.2·4.5·5.3절)
import type {
  AdminMenu,
  Delegation,
  DelegationForm,
  DelegationList,
  Grantee,
  LogKind,
  LogsQuery,
  MenuSave,
  PermissionChange,
  PermissionLog,
  PermissionTable,
} from '../api/permissions.ts'
import type { Action, MenuCode, Role } from '../api/types.ts'
import { ROLE_NAMES } from './labels.ts'
import { ROLE_ORDER, SERVER_COMMAND } from './members.ts'

export const PERMISSIONS_PATH = '/admin/permissions'

/** 표의 기능 순서. 접근권과 실행권 여섯 가지(FR-16) */
export const ACTIONS: Action[] = ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS']

export const ACTION_NAMES: Record<Action, string> = {
  ACCESS: '접근',
  READ: '조회',
  CREATE: '등록',
  UPDATE: '수정',
  DOWNLOAD: '다운로드',
  APPLY: '파일 반영',
  STATUS: '상태 변경',
}

export const LOG_KIND_NAMES: Record<LogKind, string> = {
  PERMISSION: '권한',
  DELEGATION: '위임',
  MENU: '메뉴',
  ROLE: '역할',
}

/** 줄 수 없는 권한 칸 (설계 5.3절) */
export const NO_CELL = '–'

export type Tab = 'permissions' | 'delegations' | 'menus' | 'logs'

export const TABS: { tab: Tab; name: string }[] = [
  { tab: 'permissions', name: '권한' },
  { tab: 'delegations', name: '위임' },
  { tab: 'menus', name: '메뉴' },
  { tab: 'logs', name: '변경 기록' },
]

/** 화면의 조건. 탭과 고른 역할, 기록의 거르기, 위임·기록의 쪽을 주소에 남긴다(설계 5.2절). */
export interface PermissionsFilter {
  tab: Tab
  /** 권한 탭에서 보는 역할 */
  role: string
  /** 기록 탭의 거르기 */
  kind: string
  logRole: string
  page: string
}

export function readPermissionsFilter(params: URLSearchParams): PermissionsFilter {
  const tab = params.get('tab')
  return {
    tab: TABS.some((item) => item.tab === tab) ? (tab as Tab) : 'permissions',
    role: params.get('role') ?? '',
    kind: params.get('kind') ?? '',
    logRole: params.get('log_role') ?? '',
    page: params.get('page') ?? '',
  }
}

/** 화면 주소. 다른 탭의 조건은 적지 않는다. 첫 탭과 1쪽은 적지 않는다. */
export function permissionsPath(filter: Partial<PermissionsFilter>): string {
  const params = new URLSearchParams()
  const tab = filter.tab ?? 'permissions'
  if (tab !== 'permissions') params.set('tab', tab)
  if (tab === 'permissions' && filter.role) params.set('role', filter.role)
  if (tab === 'logs') {
    if (filter.kind) params.set('kind', filter.kind)
    if (filter.logRole) params.set('log_role', filter.logRole)
  }
  if ((tab === 'logs' || tab === 'delegations') && filter.page && filter.page !== '1') params.set('page', filter.page)
  const text = params.toString()
  return text ? `${PERMISSIONS_PATH}?${text}` : PERMISSIONS_PATH
}

/** 기록 조회에 보낼 조건(설계 4.5절의 이름 `kind, role, page`) */
export function logsQuery(filter: PermissionsFilter): LogsQuery {
  const query: LogsQuery = {}
  if (filter.kind) query.kind = filter.kind
  if (filter.logRole) query.role = filter.logRole
  if (filter.page) query.page = filter.page
  return query
}

export function cellKey(role: Role, menu: MenuCode, action: Action): string {
  return `${role}|${menu}|${action}`
}

/** 표에 나오는 역할. 높은 것부터 */
export function rolesInTable(table: PermissionTable): Role[] {
  const roles = new Set(table.cells.map((cell) => cell.role))
  return ROLE_ORDER.filter((role) => roles.has(role))
}

/**
 * 처음 보일 역할. 주소에 적힌 역할이 표에 있으면 그것, 없으면 내가 바꿀 수 있는 칸이 있는 첫 역할,
 * 그것도 없으면 표의 첫 역할이다.
 */
export function shownRole(table: PermissionTable, asked: string): Role | undefined {
  const roles = rolesInTable(table)
  const found = roles.find((role) => role === asked)
  if (found) return found
  return roles.find((role) => table.cells.some((cell) => cell.role === role && cell.can_change)) ?? roles[0]
}

/** 아직 저장하지 않은 켜고 끄기. 칸 열쇠 → 켤지 */
export type PermissionDraft = Record<string, boolean>

/** 칸 하나가 화면에 어떻게 보이나 */
export type GridCell =
  | { kind: 'none' }
  | { kind: 'cell'; key: string; granted: boolean; canChange: boolean; changed: boolean }

export interface GridRow {
  menu: MenuCode
  name: string
  cells: GridCell[]
  /**
   * 접근(ACCESS) 칸이 있고 꺼져 있는지(저장하지 않은 값 포함). 켜져 있으면 기능 6칸을 흐리게 보인다(Q-199).
   * 서버는 접근이 꺼지면 6기능을 다 막는다. 흐린 칸도 눌러 바꿀 수 있고 값은 그대로 저장한다.
   */
  accessOff: boolean
}

/** 고른 역할의 메뉴 × 기능 표. 줄이 없는 칸은 “–”다. */
export function permissionGrid(table: PermissionTable, role: Role, draft: PermissionDraft): GridRow[] {
  const byKey = new Map(table.cells.map((cell) => [cellKey(cell.role, cell.menu, cell.action), cell]))
  return table.menus.map((menu) => {
    const cells = ACTIONS.map((action): GridCell => {
      const key = cellKey(role, menu.code, action)
      const cell = byKey.get(key)
      if (!cell) return { kind: 'none' }
      const granted = draft[key] ?? cell.granted
      return { kind: 'cell', key, granted, canChange: cell.can_change, changed: granted !== cell.granted }
    })
    const access = cells[ACTIONS.indexOf('ACCESS')]
    return { menu: menu.code, name: menu.name, cells, accessOff: access?.kind === 'cell' && !access.granted }
  })
}

/** 흐린 칸의 설명(Q-199). 화면 읽기 프로그램에 칸마다 읽힌다. */
export const ACCESS_OFF_NOTE = '접근이 꺼져 있어 이 기능은 지금 쓸 수 없습니다. 값은 바꿔 저장할 수 있습니다.'

/** 저장에 보낼 것. 처음 값과 다른 칸만, 역할이 달라도 한 번에 보낸다. */
export function permissionChanges(table: PermissionTable, draft: PermissionDraft): PermissionChange[] {
  return table.cells
    .filter((cell) => {
      const next = draft[cellKey(cell.role, cell.menu, cell.action)]
      return next !== undefined && next !== cell.granted
    })
    .map((cell) => ({ role: cell.role, menu: cell.menu, action: cell.action, granted: !cell.granted }))
}

/** 위임에서 고를 수 있는 대상 역할. 받는 사람보다 낮은 역할(설계 3.2절) */
export function delegationTargets(granteeRole: Role | undefined): Role[] {
  if (!granteeRole) return []
  return ROLE_ORDER.slice(ROLE_ORDER.indexOf(granteeRole) + 1)
}

/**
 * 회원 위임: 대상 역할의 권한 표에 칸이 없어도 늘 맡길 수 있는 짝(설계 3.2절).
 * 회원 정보 고치기·새 비밀번호는 “그 회원의 역할·MEMBERS·UPDATE”, 계정 켜고 끄기·삭제는 “그 회원의 역할·MEMBERS·STATUS” 위임으로 한다.
 */
export const MEMBER_DELEGATION_MENU: MenuCode = 'MEMBERS'
export const MEMBER_DELEGATION_ACTIONS: Action[] = ['UPDATE', 'STATUS']
const MEMBER_MENU_NAME = '회원 관리'

/**
 * 위임에서 고를 수 있는 메뉴와 기능(설계 3.2절).
 * = 대상 역할의 권한 표 칸(“–”가 아닌 칸) + 회원 관리·수정 + 회원 관리·상태 변경
 */
export function delegationChoices(
  table: PermissionTable | undefined,
  targetRole: Role | '',
): { menu: MenuCode; name: string; actions: Action[] }[] {
  if (!table || targetRole === '') return []
  const menus = table.menus.some((menu) => menu.code === MEMBER_DELEGATION_MENU)
    ? table.menus
    : [...table.menus, { code: MEMBER_DELEGATION_MENU, name: MEMBER_MENU_NAME }]
  return menus
    .map((menu) => ({
      menu: menu.code,
      name: menu.name,
      actions: ACTIONS.filter(
        (action) =>
          (menu.code === MEMBER_DELEGATION_MENU && MEMBER_DELEGATION_ACTIONS.includes(action)) ||
          table.cells.some((cell) => cell.role === targetRole && cell.menu === menu.code && cell.action === action),
      ),
    }))
    .filter((item) => item.actions.length > 0)
}

/** 위임하기 칸에서 고른 것 */
export interface DelegationDraft {
  role: Role | ''
  menu: MenuCode | ''
  action: Action | ''
}

/** 위임 저장에 보낼 본문(설계 4.5절 `grantee_id, target_role, menu, action`). 고를 수 없는 짝이면 보내지 않는다. */
export function delegationBody(
  grantee: Grantee | undefined,
  table: PermissionTable | undefined,
  draft: DelegationDraft,
): DelegationForm | null {
  if (!grantee || draft.role === '' || draft.menu === '' || draft.action === '') return null
  if (!delegationTargets(grantee.role).includes(draft.role)) return null
  const actions = delegationChoices(table, draft.role).find((item) => item.menu === draft.menu)?.actions ?? []
  if (!actions.includes(draft.action)) return null
  return { grantee_id: grantee.id, target_role: draft.role, menu: draft.menu, action: draft.action }
}

/** 메뉴 설정에서 고치는 한 줄. 순서는 사람이 쓴 글 그대로 둔다. */
export interface MenuRow {
  code: MenuCode
  name: string
  sortOrder: string
  isActive: boolean
}

export function menuRows(menus: AdminMenu[]): MenuRow[] {
  return [...menus]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((menu) => ({ code: menu.code, name: menu.name, sortOrder: String(menu.sort_order), isActive: menu.is_active }))
}

/** 메뉴 저장에 보낼 것(설계 4.5절 `[{code, name, sort_order, is_active}]`). 숫자가 아닌 순서는 서버가 400을 준다. */
export function menuSaveBody(rows: MenuRow[]): MenuSave[] {
  return rows.map((row) => {
    const text = row.sortOrder.trim()
    return {
      code: row.code,
      name: row.name,
      sort_order: /^-?\d+$/.test(text) ? Number(text) : text,
      is_active: row.isActive,
    }
  })
}

/**
 * 메뉴 저장의 400에서 그 줄·그 칸의 이름. 서버는 보낸 배열의 순서(`3.name`)로 알려 준다.
 * `menus.3.name`처럼 앞에 이름이 붙어도 같은 칸으로 본다.
 */
export function menuFieldName(index: number, part: 'name' | 'sort_order'): string[] {
  return [`${index}.${part}`, `menus.${index}.${part}`]
}

/**
 * 메뉴 탭 칸의 읽기 프로그램용 이름 앞부분: 메뉴 이름(2026-12-09 Q-210 R-33). “대시보드 이름”, “대시보드 켜짐”처럼 뒤에 칸을 붙인다.
 * 이름이 비었으면(공백뿐) 메뉴 코드로 둔다.
 */
export function menuFieldLabel(name: string, code: string): string {
  const trimmed = name.trim()
  return trimmed === '' ? code : trimmed
}

/** 기록의 바꾼 값. 켜고 끄기는 글자로, 역할 기록은 역할 이름으로 */
export function logValueText(value: string | null, kind?: LogKind): string {
  if (value === null || value === '') return NO_CELL
  if (value === 'true') return '켜짐'
  if (value === 'false') return '꺼짐'
  if (kind === 'ROLE') return ROLE_NAMES[value as Role] ?? value
  return value
}

/** 기록의 바꾼 것(서버 `change_type`). 모르는 값은 그대로 */
export const CHANGE_TYPE_NAMES: Record<string, string> = {
  GRANT: '켜기',
  REVOKE: '끄기',
  NAME: '이름',
  SORT_ORDER: '순서',
  ACTIVE: '켜고 끄기',
  CHANGE: '역할',
}

export function changeTypeText(log: Pick<PermissionLog, 'kind' | 'change_type'>): string {
  if (log.kind === 'DELEGATION') {
    if (log.change_type === 'GRANT') return '위임'
    if (log.change_type === 'REVOKE') return '거두기'
  }
  return CHANGE_TYPE_NAMES[log.change_type] ?? log.change_type
}

/** 기록의 대상: 역할과 회원 아이디 */
export function logTargetText(log: Pick<PermissionLog, 'target_role' | 'target_login_id'>): string {
  const role = log.target_role ? (ROLE_NAMES[log.target_role] ?? log.target_role) : null
  return [role, log.target_login_id].filter(Boolean).join(' · ') || NO_CELL
}

/** 기록의 바꾼 사람. 서버 명령으로 한 일은 작업자가 없다. */
export function logActorText(log: Pick<PermissionLog, 'actor_id' | 'actor_login_id'>): string {
  return log.actor_login_id ?? SERVER_COMMAND
}

/** “거두기” 단추를 보일 줄. 서버가 본 `can_revoke`만 따른다(Q-160). 목록은 서버가 주는 대로 모두 보인다. */
export function showsRevoke(item: Pick<Delegation, 'can_revoke'>): boolean {
  return item.can_revoke === true
}

/** 위임 받는 사람 고르기의 보기. 회원 목록이 아니라 위임 목록 응답의 `candidates`를 쓴다(회원 메뉴가 없어도 고르게). */
export function delegationCandidates(data: Pick<DelegationList, 'candidates'>): Grantee[] {
  return Array.isArray(data.candidates) ? data.candidates : []
}
