import { useParams } from 'react-router'
import { ZoneDetailView } from './bins/ZoneDetailView.tsx'
import { PeriodGate } from './dashboard/FirstPeriod.tsx'

export function ZoneDetailPage() {
  const { id = '' } = useParams()
  // 반영된 기간이 정해지면 상세가 제목 줄(기준 기간, 결과를 올린 시각)까지 그린다(설계 5.2절, 화면 QA M-20).
  return <PeriodGate title="구역 상세">{(period) => <ZoneDetailView id={id} period={period} />}</PeriodGate>
}
