import type { UseQueryResult } from '@tanstack/react-query'
import { useId } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, useYAxisScale, XAxis, YAxis, type DotItemDotProps } from 'recharts'
import type { DashboardData, NoResultAnswer, TrendData } from '../../api/dashboard.ts'
import { isServerTrouble, toApiError } from '../../api/errors.ts'
import { DataTable } from '../../components/DataTable.tsx'
import { hasNoResult, LoadError, Loading, NoResult, NoRows } from '../../components/states.tsx'
import {
  binPath,
  hasRoomBelow,
  hourText,
  labelPlaces,
  labelWidth,
  percentText,
  thresholdText,
  trendDots,
  type LabelBounds,
  type LabelSpot,
  type TrendDot,
} from '../../lib/dashboard.ts'
import { useWidth } from '../../lib/useWidth.ts'
import { Open } from './ZoneCard.tsx'

interface TrendCardProps {
  bins: DashboardData['bins']
  bin: string
  query: UseQueryResult<TrendData | NoResultAnswer>
  period: string
  canOpen: boolean
  onChoose: (bin: string) => void
  onRetry: () => void
  /** 기간을 바꿔 고른 수거함을 풀었다는 알림(Q-147). 수거함 칸 옆에 보인다. */
  note?: string
}

export function TrendCard({ bins, bin, query, period, canOpen, onChoose, onRetry, note }: TrendCardProps) {
  const id = useId()

  function body() {
    if (bins.length === 0) return <NoRows />
    if (query.error && !(query.data && isServerTrouble(toApiError(query.error)))) {
      return <LoadError error={query.error} onRetry={onRetry} />
    }
    if (!query.data) return <Loading />
    if (hasNoResult(query.data)) return <NoResult />
    return <Trend data={query.data} period={period} canOpen={canOpen} />
  }

  return (
    <section className="card trend">
      <div className="card-top">
        <h2>시간대별 평균 적재율</h2>
        {bins.length > 0 && (
          <span className="pick">
            <label htmlFor={id}>수거함</label>
            <select id={id} value={bin} onChange={(event) => onChoose(event.target.value)}>
              {bins.map((item) => (
                <option key={item.bin_id} value={item.bin_id}>
                  {item.bin_id} {item.bin_name}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      {note && (
        <p className="field-hint" role="status">
          {note}
        </p>
      )}
      {body()}
    </section>
  )
}

/**
 * 점의 값 글자. 경보 기준선이나 꺾은선이 글자를 지나가면 점의 반대쪽에 쓰되, 앞 점 글자와 겹치게는 뒤집지 않는다.
 * 위·아래가 모두 선에 걸리면 옆으로 비킨다(화면 QA M-27, 재확인 지적 1·화면-4, 재확인2 P1).
 * 그래도 선이 지나가는 경우를 위해 글자 뒤에 흰 테두리를 두른다(styles.css .chart-value).
 * 기준선 y는 차트 안에서만 구해지므로 여기서 모든 점(spots)의 자리를 한 번에 정하고 제 것(index)을 쓴다.
 */
function ValueText({ x, y, text, spots, index, threshold, bounds }: {
  x: number
  y: number
  text: string
  spots: readonly LabelSpot[]
  index: number
  threshold: string | null
  bounds: LabelBounds
}) {
  const scale = useYAxisScale()
  const lineY = threshold !== null && scale ? (scale(Number(threshold)) ?? null) : null
  // 0%의 y: 바닥 가까운 점의 글자를 점 옆에 쓸 때 가로축 글자에 닿지 않게
  const bottom = scale ? (scale(0) ?? undefined) : undefined
  const place = labelPlaces(spots, lineY, { ...bounds, bottom })[index]
  return (
    <text className="chart-value" x={x + (place?.dx ?? 0)} y={y + (place?.dy ?? -11)} textAnchor="middle">
      {text}
    </text>
  )
}

/** 세로축 글자 칸의 폭(px) */
const Y_AXIS_WIDTH = 38

/** 시간대 추이 차트. 수거함 상세도 쓴다. */
export function Trend({ data, period, canOpen }: { data: TrendData; period: string; canOpen: boolean }) {
  const { ref, width } = useWidth()
  const dots = trendDots(data)
  const empty = dots.every((dot) => dot.height === null)
  const threshold = data.threshold_pct
  const [first, last] = [data.points[0], data.points.at(-1)]

  function dot({ cx, cy, payload, key, points, index }: DotItemDotProps) {
    const item = payload as TrendDot
    if (cx === undefined || cy === undefined || item.height === null) return <g key={key} />
    // 그려진 점의 자리와 글자 폭. 빈 시간(값 없음)은 null이라 선이 끊기고 엇갈림이 거기서 다시 시작한다.
    const spots = points.map((point, at): LabelSpot => {
      const height = dots[at]?.height ?? null
      return {
        y: height === null || point.y === null ? null : point.y,
        x: point.x ?? undefined,
        width: labelWidth(dots[at]?.text ?? ''),
        roomBelow: hasRoomBelow(height),
      }
    })
    // 비킨 글자가 세로축 글자(왼쪽 Y_AXIS_WIDTH)와 차트 밖으로 나가지 않게
    const bounds = { left: Y_AXIS_WIDTH, right: width - 2 }
    const hour = hourText(item.hourStart)
    return (
      <Open
        key={key}
        to={canOpen ? binPath(period, data.bin.bin_id) : null}
        label={`${data.bin.bin_id} ${hour}시 평균 ${item.text}%${item.over ? ', 기준을 넘음' : ''}`}
      >
        {/* 600px 이하에서만 보이지 않는 넓은 누르는 자리(지름 44px, Q-231). 보이는 점과 포커스 원은 그대로 */}
        <circle className="hit-touch" cx={cx} cy={cy} r={22} />
        <circle className="hit" cx={cx} cy={cy} r={12} />
        {item.over ? (
          <path className="dot dot-over" d={`M${cx},${cy - 7}l7,12h-14z`} />
        ) : (
          <circle className="dot" cx={cx} cy={cy} r={5} />
        )}
        <ValueText x={cx} y={cy} text={item.text} spots={spots} index={index} threshold={threshold} bounds={bounds} />
      </Open>
    )
  }

  return (
    <>
      <p className="sub">{data.bin.bin_name} · 단위: %</p>
      {empty && (
        <p className="chart-note" role="status">
          이 기간에 잰 값이 없습니다
        </p>
      )}
      <div ref={ref} className="chart">
        {width > 0 && (
          <LineChart
            width={width}
            height={300}
            data={dots}
            margin={{ top: 26, right: 18, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="#e5e5e5" />
            <XAxis
              dataKey="hourStart"
              tickFormatter={hourText}
              interval={0}
              padding={{ left: 14, right: 14 }}
              tickLine={false}
              axisLine={false}
            />
            {/* 점이 하나도 없으면 이 값이 있어야 기준선이 그려진다. 점이 있을 때 켜면 글자가 잘린다. */}
            <YAxis
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              allowDataOverflow={empty}
              width={Y_AXIS_WIDTH}
              tickLine={false}
              axisLine={false}
            />
            {threshold !== null && (
              <ReferenceLine y={Number(threshold)} stroke="#b45309" strokeWidth={1.5} strokeDasharray="5 4" />
            )}
            <Line
              dataKey="height"
              type="linear"
              stroke="#3a3a3a"
              strokeWidth={2}
              connectNulls={false}
              dot={dot}
              activeDot={false}
              isAnimationActive={false}
            />
          </LineChart>
        )}
      </div>
      <p className="legend">
        {threshold !== null && (
          <span className="over-text">
            <span aria-hidden="true">- - -</span> 경보 기준 {thresholdText(threshold)}
          </span>
        )}
        <span className="over-text">
          <span aria-hidden="true">▲</span> 기준을 넘은 값
        </span>
        <span>
          <span aria-hidden="true">●</span> 넘지 않은 값
        </span>
      </p>
      <p className="sub">
        {first && last && `가로: 시(${hourText(first.hour_start)}~${hourText(last.hour_start)}시). `}
        재지 않은 시간은 선을 잇지 않음.{canOpen && ' 점을 누르면 수거함 상세가 열림'}
      </p>
      <details>
        <summary>표로 보기</summary>
        <DataTable
          label="시간대별 평균 적재율 표"
          columns={['시', '평균 적재율', '유효 관측', '초과 건수']}
          rows={data.points.map((point) => [
            `${hourText(point.hour_start)}시`,
            percentText(point.avg_fill_pct),
            `${point.measurement_count}건`,
            `${point.over_count}건`,
          ])}
        />
      </details>
    </>
  )
}
