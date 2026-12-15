import { DashboardTabs } from '../components/DashboardTabs.tsx'
import { Dashboard } from './dashboard/Dashboard.tsx'
import { PeriodGate } from './dashboard/FirstPeriod.tsx'
import { useMenuName } from '../auth/session.ts'

export function DashboardPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('DASHBOARD', '대시보드')
  // 반영된 기간이 정해지면 대시보드가 제목 줄(기준 기간, 조회 조건)까지 그린다.
  return (
    <PeriodGate title={title} tabs={<DashboardTabs />} waitHint>
      {(period) => <Dashboard period={period} />}
    </PeriodGate>
  )
}
