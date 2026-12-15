// 회원 관리 화면의 규칙 (설계 3.1·3.2·4.5·5.2절)
import type { ApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import type { MemberDetail, MemberLog, MemberLogAction, MembersQuery } from '../api/members.ts'
import type { MemberStatus, Role } from '../api/types.ts'

/** 목록의 조건. 주소(`?q=...`)에 남긴다(설계 5.2절). 없는 것은 빈 글자다. */
export interface MemberFilter {
  q: string
  role: string
  status: string
  page: string
}

const URL_NAMES: (keyof MemberFilter)[] = ['q', 'role', 'status', 'page']

export const MEMBERS_PATH = '/admin/members'

export function readMemberFilter(params: URLSearchParams): MemberFilter {
  const read = (name: keyof MemberFilter) => params.get(name) ?? ''
  return { q: read('q'), role: read('role'), status: read('status'), page: read('page') }
}

/** 목록 화면의 주소. 빈 값과 1쪽은 적지 않는다. */
export function membersPath(filter: MemberFilter): string {
  const params = new URLSearchParams()
  for (const name of URL_NAMES) {
    const value = filter[name]
    if (value === '' || (name === 'page' && value === '1')) continue
    params.set(name, value)
  }
  const text = params.toString()
  return text ? `${MEMBERS_PATH}?${text}` : MEMBERS_PATH
}

/** 서버에 보낼 조건(설계 4.5절의 이름). 주소에 적힌 값을 고치지 않고 보낸다. 틀리면 서버가 400을 준다. */
export function membersQuery(filter: MemberFilter): MembersQuery {
  const query: MembersQuery = {}
  for (const name of URL_NAMES) if (filter[name] !== '') query[name] = filter[name]
  return query
}

/** 조회 단추. 조건이 바뀌면 처음 쪽부터 본다. */
export function searchMemberFilter(draft: MemberFilter): MemberFilter {
  return { ...draft, page: '' }
}

export function memberPagePath(filter: MemberFilter, page: number): string {
  return membersPath({ ...filter, page: String(page) })
}

export function memberPath(id: number): string {
  return `${MEMBERS_PATH}/${id}`
}

/** 높은 것부터 (NFR-07) */
export const ROLE_ORDER: Role[] = ['SUPER', 'MIDDLE', 'GENERAL', 'USER']

/** 나보다 낮은 역할 */
export function rolesBelow(role: Role): Role[] {
  return ROLE_ORDER.slice(ROLE_ORDER.indexOf(role) + 1)
}

/** 목록에서 고를 수 있는 역할. 자기보다 낮은 역할만 보이고 최고관리자는 모두 본다(Q-22). */
export function visibleRoles(role: Role): Role[] {
  return role === 'SUPER' ? ROLE_ORDER : rolesBelow(role)
}

/** 역할 바꾸기에서 고를 수 있는 역할. 최고관리자 아래 세 역할 사이에서만(설계 3.2절) */
export const CHANGEABLE_ROLES: Role[] = ['MIDDLE', 'GENERAL', 'USER']

export const STATUS_OPTIONS: MemberStatus[] = ['ACTIVE', 'INACTIVE', 'DELETED']

/** 상세에서 연 단추가 404를 받으면 그 회원이 지워진 것이다. 목록을 다시 불러온다(요구사항 6절, Q-107). */
export function goesBackToList(error: ApiError): boolean {
  return error.status === 404
}

/** 목록에서 연 상세인지와 돌아갈 목록 주소 */
export interface MemberFromList {
  fromList: true
  list: string
}

/** 목록 화면에 보일 알림(404로 돌아왔을 때나 등록한 뒤) */
export interface MembersNotice {
  notice: string
  good?: boolean
}

/** 404를 받은 상세가 돌아갈 목록 주소. 목록에서 왔으면 그 조건 그대로 */
export function listToReturn(state: unknown): string {
  const from = state as Partial<MemberFromList> | null
  return from?.fromList === true && typeof from.list === 'string' && from.list.startsWith(MEMBERS_PATH)
    ? from.list
    : MEMBERS_PATH
}

/** 상세에서 고칠 수 있는 회원인지. 삭제한 회원은 읽기만 한다(Q-157). 무엇을 해도 404라 단추를 보이지 않는다. */
export function canBeChanged(status: MemberStatus): boolean {
  return status !== 'DELETED'
}

/** 상세에서 보일 단추. 메뉴 기능(`can`)과 서버가 준 지금 할 수 있는 일(`can_*`)을 함께 본다(오류점검 R-3, FR-23·Q-86).
 * 서버는 대상이 최고관리자이거나 삭제된 회원이면 `can_*`를 모두 false로 준다.
 *   edit: 정보 고치기·새 비밀번호(`can_update`), status: 계정 켜고 끄기·삭제(`can_change_status`), role: 역할 바꾸기(`can_change_role`, 최고관리자만) */
export function memberButtons(
  member: Pick<MemberDetail, 'status' | 'can_update' | 'can_change_status' | 'can_change_role'>,
  can: (action: 'UPDATE' | 'STATUS') => boolean,
  isSuper: boolean,
): { edit: boolean; status: boolean; role: boolean } {
  const changeable = canBeChanged(member.status)
  return {
    edit: changeable && can('UPDATE') && member.can_update,
    status: changeable && can('STATUS') && member.can_change_status,
    role: changeable && isSuper && member.can_change_role,
  }
}

/** 켜고 끄기 단추 글자 */
export function activeButtonText(status: MemberStatus): string {
  return status === 'ACTIVE' ? '계정 끄기' : '계정 켜기'
}

/** 확인창에서 회원을 가리키는 말: 표시 이름 뒤에 괄호로 아이디(2026-12-09 Q-210 R-31). 예: “최고관리자(qa_super)” */
export function memberWho(name: string, loginId: string): string {
  return `${name}(${loginId})`
}

/** 역할을 바꾸기 전에 묻는 창(요구사항 6절, Q-194·Q-210). 단추는 “바꾸기”·“취소” */
export function roleConfirmTitle(name: string, loginId: string, roleName: string): string {
  return `${memberWho(name, loginId)}의 역할을 ${roleName}로 바꿀까요?`
}

/** 계정을 끄기 전에 묻는 창(요구사항 6절, Q-194·Q-210). 켤 때는 묻지 않는다. 단추는 “끄기”·“취소” */
export function offConfirmText(name: string, loginId: string): { title: string; text: string } {
  return { title: `${memberWho(name, loginId)} 계정을 끌까요?`, text: '끄면 이 회원은 로그인할 수 없습니다.' }
}

/**
 * 404로 목록에 돌아갈 때 목록 위에 보일 알림. 서버가 준 문구 그대로다(2026-12-09 Q-205 R-30):
 * 지운 회원을 저장하면 “삭제된 회원입니다. 목록을 다시 불러옵니다.”, 없는 회원 id면 “대상을 찾을 수 없습니다. 목록을 다시 불러옵니다”.
 * 서버 문구가 비었으면 없는 대상의 문구를 쓴다.
 */
export function notFoundNotice(error: ApiError): string {
  return error.message.trim() !== '' ? error.message : MESSAGES.NOT_FOUND_RELOAD
}

// ── 회원 작업 기록 (Q-161) ──

/** 작업 이름. 값은 서버의 `member_logs.action`(3단계 서버 보고서 결정) */
export const MEMBER_LOG_ACTION_NAMES: Record<MemberLogAction, string> = {
  CREATE: '등록',
  UPDATE: '정보 수정',
  ACTIVATE: '켜기',
  DEACTIVATE: '끄기',
  DELETE: '삭제',
  PASSWORD_ISSUE: '새 비밀번호',
  ROLE_CHANGE: '역할 변경',
}

/** 바꾼 칸 이름. 모르는 칸은 서버 이름 그대로 보인다. */
export const MEMBER_FIELD_NAMES: Record<string, string> = {
  display_name: '표시 이름',
  email: '이메일',
  phone: '휴대전화',
  status: '상태',
  password_hash: '비밀번호',
  role: '역할',
}

export const SERVER_COMMAND = '서버 명령'

export function memberLogActionText(action: string): string {
  return MEMBER_LOG_ACTION_NAMES[action as MemberLogAction] ?? action
}

/** 바꾼 칸. 서버는 `display_name,email`처럼 쉼표로 이어 준다. 없으면 빈 글자 */
export function memberLogFieldsText(fields: MemberLog['changed_fields']): string {
  if (fields === null || fields === undefined) return ''
  const names = Array.isArray(fields) ? fields : fields.split(',')
  return names
    .map((name) => name.trim())
    .filter((name) => name !== '')
    .map((name) => MEMBER_FIELD_NAMES[name] ?? name)
    .join(', ')
}

/** 누가. 서버 명령으로 한 일은 작업자가 없다. */
export function memberLogActorText(log: Pick<MemberLog, 'actor_login_id' | 'actor_name'>): string {
  if (log.actor_login_id === null && log.actor_name === null) return SERVER_COMMAND
  return [log.actor_name, log.actor_login_id].filter((part) => part !== null && part !== '').join(' ')
}

/** 상세 화면의 기록 쪽. 주소 `?log_page=`에 남기고 1쪽은 적지 않는다. */
export function memberLogPage(params: URLSearchParams): string {
  return params.get('log_page') ?? ''
}

export function memberLogPagePath(id: number, page: number): string {
  return page <= 1 ? memberPath(id) : `${memberPath(id)}?log_page=${page}`
}

/** 내 정보·회원 상세에서 고치는 세 칸(설계 4.5절) */
export interface EditedFacts {
  display_name: string
  email: string
  phone: string
}

/**
 * 고친 정보를 보냈는데 답을 못 받은 뒤 “지금 상태 확인”(2026-12-09 Q-203, 재점검 E1-2·E2-1): 지금 값에 보낸 값이 들어갔는지.
 * 서버가 저장할 때처럼 맞춰 견준다(backend app/schemas/member.py): 표시 이름은 앞뒤 빈칸을 뺌,
 * 이메일은 앞뒤 빈칸을 빼고 소문자, 휴대전화는 빈칸과 -를 빼고 비면 없음.
 */
export function editLanded(
  sent: EditedFacts,
  now: { display_name: string; email: string | null; phone: string | null },
): boolean {
  const phone = sent.phone.replace(/[\s-]/g, '')
  return (
    now.display_name === sent.display_name.trim() &&
    (now.email ?? '') === sent.email.trim().toLowerCase() &&
    (now.phone ?? '') === phone
  )
}
