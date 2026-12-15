// 설계.md 4.2절의 답 모양
export type Role = 'SUPER' | 'MIDDLE' | 'GENERAL' | 'USER'

export type MenuCode =
  | 'DASHBOARD'
  | 'REPLAY'
  | 'BINS'
  | 'INSPECTIONS'
  | 'CHATBOT'
  | 'PRESETS'
  | 'MEMBERS'
  | 'PERMISSIONS'
  | 'RESULTS'
  | 'RAW'
  | 'ACTIONS'
  | 'QUEUE'

export type Action = 'ACCESS' | 'READ' | 'CREATE' | 'UPDATE' | 'DOWNLOAD' | 'APPLY' | 'STATUS'

export interface Menu {
  code: MenuCode
  name: string
  /** 챗봇과 조회 조건 저장은 주소가 없다. */
  path: string | null
  area: 'USER' | 'ADMIN'
  in_nav: boolean
  actions: Action[]
}

export interface Me {
  user: { id: number; login_id: string; display_name: string; role: Role }
  menus: Menu[]
  /** 처음 보일 주소. 갈 곳이 없으면 null */
  first_path: string | null
}

export type MemberStatus = 'ACTIVE' | 'INACTIVE' | 'DELETED'
export type JoinRoute = 'SELF' | 'ADMIN'

/** 내 정보 */
export interface Profile {
  login_id: string
  display_name: string
  email: string | null
  phone: string | null
  role: Role
  status: MemberStatus
  join_route: JoinRoute
  created_at: string
}
