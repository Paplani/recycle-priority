import { useSearchParams } from 'react-router'
import { DashboardTabs } from '../components/DashboardTabs.tsx'
import { Page } from '../components/Page.tsx'
import { PeriodFallbackProvider } from '../components/PeriodNotice.tsx'
import { CompareView } from './bins/CompareView.tsx'

export function ComparePage() {
  const [params] = useSearchParams()
  // 반영되지 않은 고른 기간에서 옮겨 왔으면 제목 줄 밑에 알린다(2026-12-09 Q-205).
  return (
    <PeriodFallbackProvider period={params.get('period') ?? ''}>
      <Page title="기간 비교" tabs={<DashboardTabs />}>
        <CompareView />
      </Page>
    </PeriodFallbackProvider>
  )
}
