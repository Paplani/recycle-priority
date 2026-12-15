import { PeriodGate } from './dashboard/FirstPeriod.tsx'
import { ListView } from './bins/ListView.tsx'
import { useMenuName } from '../auth/session.ts'

export function BinsPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('BINS', '목록')
  // 반영된 기간이 정해지면 목록이 제목 줄(기준 기간, 정렬)까지 그린다.
  return (
    <PeriodGate title={title} waitHint>
      {() => <ListView />}
    </PeriodGate>
  )
}
