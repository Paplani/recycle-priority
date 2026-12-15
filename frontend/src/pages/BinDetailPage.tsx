import { useParams } from 'react-router'
import { BinDetailView } from './bins/BinDetailView.tsx'
import { PeriodGate } from './dashboard/FirstPeriod.tsx'

export function BinDetailPage() {
  const { id = '' } = useParams()
  // 반영된 기간이 정해지면 상세가 제목 줄(기준 기간, 결과를 올린 시각)까지 그린다(설계 5.2절, 화면 QA M-20).
  return <PeriodGate title="수거함 상세">{(period) => <BinDetailView id={id} period={period} />}</PeriodGate>
}
