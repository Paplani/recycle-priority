import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { DashboardData, PrevDay } from '../../api/dashboard.ts'
import { Icon } from '../../components/Icon.tsx'
import { NoRows } from '../../components/states.tsx'
import { diffText, diffWord } from '../../lib/bins.ts'
import { baseTimeText, diffBlankText, prevCountText, zonePath } from '../../lib/dashboard.ts'

interface KpisProps {
  data: DashboardData
  period: string
  zone: string
  canOpen: boolean
}

/** 세어 보니 0이면 0으로 보이고, 셀 줄이 없으면 글로 알린다. */
export function Kpis({ data, period, zone, canOpen }: KpisProps) {
  const { states, kpi, prev_day: prev } = data
  // 셀 줄이 없어 큰 수 대신 글을 보여도 차이 자리와 유효 관측 줄은 보인다(Q-278·291).
  const binsDiff = <PrevDiff prev={prev} which="over_bins" unit="개" />
  const countDiff = (
    <PrevDiff prev={prev} which="over_count" unit="건">
      <p className="sub">{prevCountText(data.measurement_count, prev)}</p>
    </PrevDiff>
  )
  return (
    <div className="kpis">
      <section className="kpi">
        {/* 제목 앞 둥근 아이콘(설계 5.2절 모양). 그림은 읽지 않는다. */}
        <div className="kpi-head">
          <span className="badge-ico badge-warn">
            <Icon name="bin" />
          </span>
          <h2>현재 초과 수거함 ({baseTimeText(data.period.end)} 기준)</h2>
        </div>
        {states.total === 0 ? (
          <>
            <NoRows />
            {binsDiff}
          </>
        ) : (
          <>
            <p className="big big-over">
              <span aria-hidden="true">▲</span> {kpi.over_bins}
              <small>개</small>
            </p>
            {binsDiff}
            <RatioBar states={states} />
            {/* 범례도 상태마다 색과 글자를 함께(원문 210행, NFR-08, 화면 QA M-03). */}
            <p className="sub legend-states">
              전체 {states.total}개 ·{' '}
              <span className="mark mark-over">
                <span aria-hidden="true">▲</span> 초과 {states.over}
              </span>{' '}
              ·{' '}
              <span className="mark mark-normal">
                <span aria-hidden="true">●</span> 정상 {states.normal}
              </span>{' '}
              ·{' '}
              <span className="mark mark-unknown">
                <span aria-hidden="true">?</span> 미확인 {states.unknown}
              </span>
            </p>
          </>
        )}
      </section>
      <section className="kpi">
        <div className="kpi-head">
          <span className="badge-ico">
            <Icon name="count" />
          </span>
          <h2>기간 내 초과 건수</h2>
        </div>
        {data.zones.length === 0 ? (
          <>
            <NoRows />
            {countDiff}
          </>
        ) : (
          <>
            <p className="big">
              {kpi.over_count}
              <small>건</small>
            </p>
            {countDiff}
            <p className="sub">잰 횟수로 셈. 수거함 수(개)와 다른 숫자</p>
            {canOpen && (
              <Link className="pill-link" to={zonePath(period, zone)} aria-label="초과 건수 자세히">
                자세히
              </Link>
            )}
          </>
        )}
      </section>
    </div>
  )
}

interface PrevDiffProps {
  prev: PrevDay
  which: 'over_bins' | 'over_count'
  unit: '개' | '건'
  children?: ReactNode
}

/** 전날 같은 시각과의 차이(설계 5.3절, FR-35). 글자는 기간 비교와 같은 함수로 쓰고 경고색은 쓰지 않는다(Q-265). */
function PrevDiff({ prev, which, unit, children }: PrevDiffProps) {
  const diff = prev.diff[which]
  return (
    <div className="kpi-diff">
      <p className="kpi-diff-value">
        {diffBlankText(prev.blank_reason[which]) ?? (
          <>
            <strong>{diffText(diff, unit)}</strong> {diffWord(diff)}
          </>
        )}
      </p>
      {prev.period !== null && (
        <p className="sub">
          견준 기간 {prev.period.start} ~ {prev.period.end}
        </p>
      )}
      {children}
    </div>
  )
}

/** 초과·정상·미확인 비율 막대(설계 5.3절). 숫자는 바로 아래 글에 있으므로 읽어 주지 않는다. */
function RatioBar({ states }: { states: DashboardData['states'] }) {
  const width = (count: number) => `${(count / states.total) * 100}%`
  return (
    <span className="ratio" aria-hidden="true">
      <span className="ratio-over" style={{ width: width(states.over) }} />
      <span className="ratio-normal" style={{ width: width(states.normal) }} />
      <span className="ratio-unknown" style={{ width: width(states.unknown) }} />
    </span>
  )
}
