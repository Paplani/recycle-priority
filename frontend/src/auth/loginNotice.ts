// 401을 받아 로그인 화면으로 갈 때 붙일 글(설계 5.2절 오류 표의 401 세 줄, 요구사항 6절, Q-190·Q-191).
//   - 이 창에서 로그인 정보(/api/auth/me 또는 로그인의 답)를 받은 뒤의 조회 401: “다시 로그인해 주세요”
//   - 그 뒤의 저장·보내기 401(로그아웃은 빼고): “로그인이 끝나 보내지 못했습니다”
//   - 이 창에서 아직 로그인 정보를 받지 못한 401(처음 온 사람, 새로 연 창·새로고침)과 스스로 로그아웃: 문구 없음
// 표시는 이 창의 메모리에만 둔다. 브라우저 저장소에는 남기지 않는다(새로 연 창·새로고침은 늘 문구 없음).
import { MESSAGES } from '../api/messages.ts'

let signedIn = false

/** 이 창에서 로그인 정보를 받았다(로그인 확인 성공, 로그인 성공). */
export function markSignedIn(): void {
  signedIn = true
}

/** 로그인이 끝났다(스스로 로그아웃, 401로 로그인 화면에 감). 그 뒤의 401에는 문구를 붙이지 않는다. */
export function markSignedOut(): void {
  signedIn = false
}

/** 이 창에서 로그인 정보를 받은 뒤인지 */
export function isSignedInHere(): boolean {
  return signedIn
}

/**
 * 401을 받았을 때 로그인 화면에 붙일 글. 없으면 undefined.
 * saves는 저장·보내기 요청인지(api/client.ts의 saves. 로그인·로그아웃·챗봇 묻기는 저장이 아니다).
 */
export function noticeFor401(saves: boolean): string | undefined {
  if (!signedIn) return undefined
  return saves ? MESSAGES.LOGIN_ENDED_UNSENT : MESSAGES.LOGIN_AGAIN
}

/** 가입한 뒤 로그인 화면에 넘길 것: 알림 글과 아이디 칸에 채울 가입한 아이디(Q-199). 서버가 준 아이디를 먼저 쓴다. */
export function signedUpState(answer: { login_id?: string } | null | undefined, typed: string) {
  return { notice: '가입했습니다. 로그인해 주세요', good: true, loginId: answer?.login_id || typed }
}
