// 관리자 메뉴의 할 일 수(설계 5.2절 “관리자 메뉴의 할 일 수”, FR-34, Q-253·Q-256·Q-272).
// 조치 요청 관리 글자 뒤 “(새 요청 n)”, 대기 목록 글자 뒤 “(예정일 지남 n)”. 화면에 보일 글자만 정한다.
import type { Me, MenuCode } from '../api/types.ts'

/** received: 접수 상태인 요청 수, overdue: 예정일이 지난 대기 수(서버 4.9절의 칸 이름) */
export type CountKind = 'received' | 'overdue'

/** 할 일 수를 붙이는 메뉴 */
export const COUNT_MENU: Readonly<Record<CountKind, MenuCode>> = {
  received: 'ACTIONS',
  overdue: 'QUEUE',
}

const COUNT_WORD: Readonly<Record<CountKind, string>> = {
  received: '새 요청',
  overdue: '예정일 지남',
}

export const COUNT_KINDS: readonly CountKind[] = ['received', 'overdue']

/** 이 메뉴에 붙는 할 일 수. 없으면 undefined */
export function countKindOf(menu: MenuCode): CountKind | undefined {
  return COUNT_KINDS.find((kind) => COUNT_MENU[kind] === menu)
}

/**
 * 괄호 글자. 숫자를 모르거나(아직 안 셈, 셀 때 실패) 0 이하면 빈 글자(괄호를 숨김),
 * 100 이상은 “99+”(Q-256 ④, Q-272).
 */
export function countText(kind: CountKind, count: number | undefined): string {
  if (count === undefined || !Number.isFinite(count) || count <= 0) return ''
  const shown = count >= 100 ? '99+' : String(Math.floor(count))
  return `(${COUNT_WORD[kind]} ${shown})`
}

/** 메뉴 줄에 보일 글자: 관리자가 바꾼 이름이면 그 이름 뒤에 붙인다. 괄호가 없으면 이름만. */
export function menuLabel(name: string, kind: CountKind | undefined, count: number | undefined): string {
  const text = kind ? countText(kind, count) : ''
  return text ? `${name} ${text}` : name
}

/** 셀 수 있는 것: 그 메뉴가 me.menus에 있고 조회(READ)가 켜진 것만(없는 메뉴를 불러 403을 만들지 않음, Q-254) */
export function countKindsFor(me: Pick<Me, 'menus'> | undefined): CountKind[] {
  if (!me) return []
  return COUNT_KINDS.filter((kind) =>
    me.menus.some((menu) => menu.code === COUNT_MENU[kind] && menu.actions.includes('READ')),
  )
}
