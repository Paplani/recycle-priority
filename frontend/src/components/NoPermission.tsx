import { MESSAGES } from '../api/messages.ts'
import { useLogout } from '../auth/session.ts'
import { PlainFrame } from './Brand.tsx'
import { SaveError } from './form.tsx'

/**
 * 메뉴를 쓸 권한이 없거나 조회가 꺼진 주소. “확인”을 누르면 로그아웃하고 로그인 화면으로 간다(Q-93, Q-115).
 * “권한이 없습니다” 아래에 “권한은 최고관리자에게 문의하세요. 확인을 누르면 로그아웃합니다.”(2026-12-10 Q-221, 설계 5.3절)
 */
export function NoPermission() {
  const logout = useLogout()
  return (
    <PlainFrame>
      <h1>{MESSAGES.FORBIDDEN}</h1>
      <p>{MESSAGES.FORBIDDEN_HELP}</p>
      <button type="button" className="btn" onClick={logout.run} disabled={logout.busy}>
        확인
      </button>
      <SaveError error={logout.error} onRetry={logout.run} />
    </PlainFrame>
  )
}
