// 로그아웃하기 전에 지금 화면에 물어본다. 화면을 옮길 때와 닫을 때는 그 화면이 직접 다룬다.
export interface LeaveGuard {
  /** 나가도 되는지 묻고, 나간다면 정리까지 마친다. */
  ask: () => Promise<boolean>
  /** 로그인이 이미 끝났다. 묻지도 정리하지도 않는다. */
  forget: () => void
}

let guard: LeaveGuard | null = null

/** 화면이 열릴 때 부르고, 돌려받은 것은 화면이 닫힐 때 부른다. */
export function setLeaveGuard(next: LeaveGuard): () => void {
  guard = next
  return () => {
    if (guard === next) guard = null
  }
}

export async function askBeforeLeave(): Promise<boolean> {
  return guard ? guard.ask() : true
}

export function forgetLeaveGuard(): void {
  guard?.forget()
  guard = null
}
