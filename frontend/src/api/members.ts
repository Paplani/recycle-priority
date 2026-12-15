// 회원 관리 (설계 4.5절). 응답의 칸 이름은 서버의 `backend/app/schemas/admin.py`와 같다.
import type { SignupForm } from './auth.ts'
import { request } from './client.ts'
import type { JoinRoute, MemberStatus, Role } from './types.ts'

const PATH = '/api/admin/members'

/** 목록의 한 줄. 삭제한 회원은 이름이 “삭제한 회원”이고 이메일·휴대전화가 비어 있다(Q-157). */
export interface Member {
  id: number
  login_id: string
  display_name: string
  email: string | null
  phone: string | null
  role: Role
  status: MemberStatus
  join_route: JoinRoute
  created_at: string
}

/**
 * 상세. `can_*`는 서버가 본 지금 할 수 있는 일이다. 화면은 메뉴 기능과 이 값을 함께 보고 단추를 숨긴다
 * (오류점검 R-3, `lib/members.ts`의 memberButtons). 서버가 저장할 때 다시 본다.
 */
export interface MemberDetail extends Member {
  updated_at: string
  deleted_at: string | null
  can_update: boolean
  can_change_status: boolean
  can_change_role: boolean
}

/** 목록 (설계 4.1절: `{items, total, page, size}`) */
export interface MemberList {
  items: Member[]
  total: number
  page: number
  size: number
}

/** 서버에 보낼 조회 조건. 빈 것은 보내지 않는다. */
export interface MembersQuery {
  q?: string
  role?: string
  status?: string
  page?: string
}

export function fetchMembers(query: MembersQuery, signal?: AbortSignal): Promise<MemberList> {
  return request<MemberList>(PATH, { query: { ...query }, signal })
}

export function fetchMember(id: string, signal?: AbortSignal): Promise<MemberDetail> {
  return request<MemberDetail>(`${PATH}/${encodeURIComponent(id)}`, { signal })
}

/** 등록은 가입과 같은 칸이다. 휴대전화는 선택이라 비었으면 보내지 않는다(가입과 같게). 201에 상세를 준다. */
export function createMember(form: SignupForm): Promise<MemberDetail> {
  const { phone, ...required } = form
  const body = phone.trim() === '' ? required : form
  return request<MemberDetail>(PATH, { method: 'POST', body })
}

/** 고칠 수 있는 세 칸. 휴대전화를 빈 값으로 보내면 지워진다(내 정보와 같게). */
export interface MemberEditForm {
  display_name: string
  email: string
  phone: string
}

/** 성공하면 상세를 준다. 화면은 다시 GET으로 부른다. */
export function updateMember(id: number, body: MemberEditForm): Promise<MemberDetail> {
  return request<MemberDetail>(`${PATH}/${id}`, { method: 'PATCH', body })
}

export interface IssuePasswordForm {
  new_password: string
  new_password_confirm: string
}

/** 새 비밀번호를 정한다. 서버가 그 회원의 로그인을 모두 끝낸다. 본문 없는 204 */
export function issuePassword(id: number, body: IssuePasswordForm): Promise<unknown> {
  return request<unknown>(`${PATH}/${id}/password`, { method: 'POST', body })
}

/** 계정 켜고 끄기. 성공하면 상세를 준다. */
export function setMemberActive(id: number, active: boolean): Promise<MemberDetail> {
  return request<MemberDetail>(`${PATH}/${id}/status`, { method: 'POST', body: { active } })
}

/** 회원 삭제. 되돌릴 수 없다(FR-29). 본문 없이 보내고 204를 받는다. */
export function deleteMember(id: number): Promise<unknown> {
  return request<unknown>(`${PATH}/${id}`, { method: 'DELETE' })
}

/** 역할 바꾸기. 최고관리자만, 아래 세 역할 사이에서만(설계 3.2절). 성공하면 상세를 준다. */
export function changeRole(id: number, role: Role): Promise<MemberDetail> {
  return request<MemberDetail>(`${PATH}/${id}/role`, { method: 'PUT', body: { role } })
}

/** 회원 작업 기록의 종류(서버 `member_logs.action`) */
export type MemberLogAction =
  | 'CREATE'
  | 'UPDATE'
  | 'ACTIVATE'
  | 'DEACTIVATE'
  | 'DELETE'
  | 'PASSWORD_ISSUE'
  | 'ROLE_CHANGE'

/** 회원 작업 기록 한 줄(Q-161). 서버 명령으로 한 일은 작업자가 없다(null). */
export interface MemberLog {
  id: number
  action: MemberLogAction
  /** 바꾼 칸 이름. 서버는 쉼표로 이은 글자로 준다(없으면 null). */
  changed_fields: string | string[] | null
  actor_login_id: string | null
  actor_name: string | null
  created_at: string
}

export interface MemberLogList {
  items: MemberLog[]
  total: number
  page: number
  size: number
}

/** 그 회원의 작업 기록. 최근 것부터 20줄씩(설계 4.5절, Q-161) */
export function fetchMemberLogs(id: string, page: string, signal?: AbortSignal): Promise<MemberLogList> {
  const query = page === '' ? {} : { page }
  return request<MemberLogList>(`${PATH}/${encodeURIComponent(id)}/logs`, { query, signal })
}
