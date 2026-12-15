import { NavLink } from 'react-router'
import { useMenuName } from '../auth/session.ts'

/**
 * 대시보드와 기간 비교는 메뉴가 하나(DASHBOARD)라서 화면 안에서 오간다.
 * 대시보드 탭 이름은 관리자가 메뉴 이름을 처음 이름에서 바꿨을 때만 그 이름이고(Q-199),
 * 기간 비교는 정한 이름 그대로다.
 */
export function DashboardTabs() {
  const dashboard = useMenuName('DASHBOARD', '대시보드')
  return (
    <nav className="tabs tabs-seg" aria-label="대시보드와 기간 비교">
      <NavLink to="/dashboard">{dashboard}</NavLink>
      <NavLink to="/compare">기간 비교</NavLink>
    </nav>
  )
}
