import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Bar, BarChart, XAxis, YAxis, type BarShapeProps } from 'recharts'
import type { DashboardData, ZoneCount } from '../../api/dashboard.ts'
import { MESSAGES } from '../../api/messages.ts'
import { DataTable } from '../../components/DataTable.tsx'
import { REPEAT_MARK, RepeatOverMark, RepeatOverTag } from '../../components/RepeatOverTag.tsx'
import { NoRows } from '../../components/states.tsx'
import { binsPath, labelWidth, rateText, repeatReason } from '../../lib/dashboard.ts'
import { useWidth } from '../../lib/useWidth.ts'

interface ZoneCardProps {
  zones: ZoneCount[]
  repeatState: DashboardData['repeat_state']
  period: string
  canOpen: boolean
}

// 구역 이름의 자리. 좁으면 이름을 막대 위에 쓴다.
const NAME_WIDTH = 240
const BAR_HEIGHT = 16
/** 막대 끝에서 값 글자까지, 값 글자에서 “반복 초과” 글자표까지(px) */
const VALUE_GAP = 8

export function ZoneCard({ zones, repeatState, period, canOpen }: ZoneCardProps) {
  const { ref, width } = useWidth()
  const wide = width >= 480
  const rowHeight = wide ? 34 : 48
  const repeats = zones.flatMap((zone) => {
    const reason = repeatReason(zone.repeat)
    return reason === null ? [] : [{ zone, reason }]
  })
  // 막대 끝의 값 자리. 반복 초과 막대가 있으면 글자표 자리도 비운다.
  const endWidth = repeats.length > 0 ? 44 + REPEAT_MARK.width : 44
  // 막대는 모두 회색. 가장 많은 구역도 따로 칠하지 않는다(설계 5.2절 “색 쓰는 곳”, 화면 QA M-13 사용자 결정).

  function shape({ x, y, width: length, height, payload }: BarShapeProps) {
    const item = payload as ZoneCount
    const middle = y + height / 2
    const barY = wide ? middle - BAR_HEIGHT / 2 : middle + 1
    const textY = wide ? middle + 4 : middle - 6
    const valueX = x + length + VALUE_GAP
    const reason = repeatReason(item.repeat)
    const label = `${item.zone_name} ${item.zone_id} 초과 ${item.over_count}건${reason === null ? '' : `, 반복 초과: ${reason}`}`
    return (
      <Open to={canOpen ? binsPath(period, item.zone_id) : null} label={label}>
        <rect className="hit" x={x - (wide ? NAME_WIDTH : 0)} y={y} width={width - 8} height={height} />
        <text x={wide ? x - 10 : x} y={textY} textAnchor={wide ? 'end' : 'start'}>
          {item.zone_name} <tspan className="chart-id">{item.zone_id}</tspan>
        </text>
        <line className="axis" x1={x} x2={x} y1={y} y2={y + height} />
        <rect className="bar" x={x} y={barY} width={length} height={BAR_HEIGHT} />
        <text className="chart-value" x={valueX} y={barY + 12}>
          {item.over_count}
        </text>
        {reason !== null && (
          <RepeatOverMark x={valueX + labelWidth(String(item.over_count)) + VALUE_GAP} middle={barY + BAR_HEIGHT / 2} />
        )}
      </Open>
    )
  }

  const few = repeatState === 'FEW_PERIODS' && <p className="sub repeat-few">{MESSAGES.REPEAT_FEW_PERIODS}</p>
  return (
    <section className="card">
      <h2>구역별 초과 건수</h2>
      {zones.length === 0 ? (
        <>
          <NoRows />
          {few}
        </>
      ) : (
        <>
          <p className="sub">단위: 건{canOpen && ' · 막대를 누르면 그 구역의 목록이 열림'}</p>
          <div ref={ref} className="chart">
            {width > 0 && (
              <BarChart
                layout="vertical"
                width={width}
                height={zones.length * rowHeight}
                data={zones}
                margin={{ top: 0, right: endWidth, bottom: 0, left: wide ? NAME_WIDTH : 4 }}
                barCategoryGap={0}
                accessibilityLayer={false}
              >
                <XAxis type="number" hide domain={[0, (max: number) => Math.max(max, 1)]} />
                <YAxis type="category" dataKey="zone_id" hide />
                <Bar dataKey="over_count" shape={shape} isAnimationActive={false} />
              </BarChart>
            )}
          </div>
          {/* 까닭은 막대 줄에 들어가지 않아 차트 바로 아래에 구역마다 한 줄(설계 5.3절) */}
          {repeats.length > 0 && (
            <ul className="repeat-notes">
              {repeats.map(({ zone, reason }) => (
                <li key={zone.zone_id}>
                  <RepeatOverTag /> {zone.zone_name} {zone.zone_id} · {reason}
                </li>
              ))}
            </ul>
          )}
          {few}
          <details>
            <summary>표로 보기</summary>
            <DataTable
              label="구역별 초과 건수 표"
              columns={['구역', '초과 건수', '유효 관측', '초과 비율']}
              rows={zones.map((zone) => [
                `${zone.zone_name} ${zone.zone_id}`,
                `${zone.over_count}건`,
                `${zone.measurement_count}건`,
                rateText(zone.over_rate),
              ])}
            />
          </details>
        </>
      )}
    </section>
  )
}

/** 차트 안에서 누르는 곳. 열 수 없으면 글과 그림만 보인다. */
export function Open({ to, label, children }: { to: string | null; label: string; children: ReactNode }) {
  if (to === null) {
    return (
      <g role="img" aria-label={label}>
        {children}
      </g>
    )
  }
  return (
    <Link className="chart-link" to={to} aria-label={label}>
      {children}
    </Link>
  )
}
