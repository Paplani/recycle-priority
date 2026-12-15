import { Link } from 'react-router'
import { MESSAGES } from '../api/messages.ts'
import { Shell } from '../auth/Layout.tsx'
import { useGuestCheck } from '../auth/session.ts'
import { PlainFrame } from '../components/Brand.tsx'
import { Page } from '../components/Page.tsx'
import { Loading } from '../components/states.tsx'

/**
 * 화면의 없는 주소(설계 5.2절 오류 표, Q-111·Q-204).
 * 로그인했으면 위쪽 띠와 메뉴 줄이 있는 틀의 본문에, 아니면(로그인 확인이 실패해도) 메뉴 없는 가운데 상자에 보인다.
 * 로그인하지 않은 사람을 로그인 화면으로 보내지 않는다(그래서 401에도 머무는 로그인 확인을 쓴다).
 */
export function NotFoundPage() {
  const check = useGuestCheck()
  if (check.isPending) {
    return (
      <PlainFrame>
        <Loading />
      </PlainFrame>
    )
  }
  const button = (
    <Link className="btn" to="/">
      처음 화면으로
    </Link>
  )
  // 로그인했으면 다른 화면처럼 제목 줄(Page) 아래 흰 패널 안에 단추를 둔다. 제목 아래 여백도 다른 화면과 같다(설계 5.3절, 재D1-1).
  return check.data ? (
    <Shell me={check.data} area="USER">
      <Page title={MESSAGES.NO_SCREEN}>
        <div className="card">{button}</div>
      </Page>
    </Shell>
  ) : (
    <PlainFrame>
      <h1>{MESSAGES.NO_SCREEN}</h1>
      {button}
    </PlainFrame>
  )
}
