import { Link } from 'react-router'
import type { DashboardData } from '../../api/dashboard.ts'
import { BinTable } from '../../components/BinTable.tsx'
import { NoRows } from '../../components/states.tsx'
import { PRIORITY_RULE } from '../../lib/bins.ts'
import { binsPath } from '../../lib/dashboard.ts'

interface RecommendedProps {
  data: DashboardData
  period: string
  zone: string
  canOpen: boolean
}

/** 수거 순서 앞 5개 */
export function Recommended({ data, period, zone, canOpen }: RecommendedProps) {
  const { states, recommended } = data

  return (
    <section className="card">
      <div className="card-top">
        <h2>수거 권장 목록</h2>
        {canOpen && (
          <p className="card-links">
            <Link className="pill-link" to={binsPath(period, zone, 'OVER')}>전체 {states.over}개 보기 →</Link>
            <Link className="pill-link" to={binsPath(period, zone, 'UNKNOWN')}>미확인 {states.unknown}개 따로 보기 →</Link>
          </p>
        )}
      </div>
      {recommended.length === 0 ? (
        <NoRows />
      ) : (
        <>
          <p className="sub">
            {states.over}개 중 앞 {recommended.length}개 · {PRIORITY_RULE}
          </p>
          <BinTable label="수거 권장 목록" rows={recommended} period={period} canOpen={canOpen} cards />
        </>
      )}
    </section>
  )
}
