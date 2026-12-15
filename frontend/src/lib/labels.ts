// 코드값을 화면에 보일 글자로 바꾼다.
import type { ResultKind } from '../api/results.ts'
import type { JoinRoute, MemberStatus, Role } from '../api/types.ts'

export const ROLE_NAMES: Record<Role, string> = {
  SUPER: '최고관리자',
  MIDDLE: '중간관리자',
  GENERAL: '일반 관리자',
  USER: '사용자',
}

export const STATUS_NAMES: Record<MemberStatus, string> = {
  ACTIVE: '활성',
  INACTIVE: '비활성',
  DELETED: '삭제', // 이름은 서버가 “삭제한 회원”으로 준다(Q-157)
}

export const JOIN_ROUTE_NAMES: Record<JoinRoute, string> = {
  SELF: '직접 가입',
  ADMIN: '관리자 등록',
}

export const RESULT_KIND_NAMES: Record<ResultKind, string> = {
  bin_latest: '최신 상태',
  bin_hourly: '시간대 집계',
}
