// 수거함 한 줄의 표. 대시보드의 수거 권장 목록, 목록, 구역 상세가 함께 쓴다(설계 4.3절: 같은 모양).
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { BinRow } from '../api/dashboard.ts'
import { binPath, daysAgoText, overByText, percentText, thresholdText, zonePath } from '../lib/dashboard.ts'
import { BinType } from './BinType.tsx'
import { DataTable } from './DataTable.tsx'
import { StatusMark } from './StatusMark.tsx'
import { TimeText } from './TimeText.tsx'

/** 오른쪽에 맞추는 숫자 칸(디자인점검 D-12) */
const NUMERIC = ['적재율', '경보 기준', '넘은 폭(%p)']

export const MARK_OF_STATE = { OVER: 'over', NORMAL: 'normal', UNKNOWN: 'unknown' } as const

/** 목록에서 연 상세인지. 상세의 “목록으로”가 뒤로 가기로 돌아가 같은 자리·높이를 찾는다. */
export interface FromList {
  fromList: true
}

interface BinTableProps {
  label: string
  rows: BinRow[]
  period: string
  /** 목록 메뉴(BINS) 조회 권한이 있어야 상세를 열 수 있다. */
  canOpen: boolean
  /** 구역 칸을 보인다. 누르면 구역 상세 */
  showZone?: boolean
  /** 목록 화면에서 열었으면 붙인다. */
  fromList?: boolean
  /** 맨 끝에 더할 칸(목록의 “대기 목록에 담기”) */
  extra?: { title: string; cell: (row: BinRow) => ReactNode }
  /** 600px 이하에서 줄마다 카드(수거 권장 목록, 목록 표. 설계 5.2절) */
  cards?: boolean
}

// 1280px 창에서 열 칸이 옆으로 밀리지 않고 다 보이도록 이름(수거함 이름, 구역 이름)만 낱말 사이에서 줄을 바꾼다(styles.css .cell-wrap).
// 1024px 창에서는 목록의 상태와 “대기 목록에 담기”까지 보이도록 시각을 날짜/시각 두 줄로, 제목도 줄을 바꾼다(Q-175, DataTable fit).
export function BinTable({ label, rows, period, canOpen, showZone = false, fromList = false, extra, cards = false }: BinTableProps) {
  const state = fromList ? ({ fromList: true } satisfies FromList) : undefined
  const columns = [
    '순서',
    '수거함',
    ...(showZone ? ['구역'] : []),
    '유형',
    '적재율',
    '경보 기준',
    '넘은 폭(%p)',
    '측정 시각',
    '최근 수거 시각',
    '상태',
    ...(extra ? [extra.title] : []),
  ]

  function cells(row: BinRow) {
    const daysAgo = daysAgoText(row.days_ago)
    const zone = (
      <>
        {canOpen ? (
          <Link to={zonePath(period, row.zone_id)} state={state} className="cell-wrap">
            {row.zone_name}
          </Link>
        ) : (
          <span className="cell-wrap">{row.zone_name}</span>
        )}
        <span className="cell-sub">{row.zone_id}</span>
      </>
    )
    return [
      row.rank,
      <>
        {canOpen ? (
          <Link to={binPath(period, row.bin_id)} state={state}>
            {row.bin_id}
          </Link>
        ) : (
          <strong>{row.bin_id}</strong>
        )}
        <span className="cell-sub cell-wrap">{row.bin_name}</span>
      </>,
      ...(showZone ? [zone] : []),
      <BinType type={row.bin_type} />,
      percentText(row.fill_pct),
      thresholdText(row.threshold_pct),
      <strong>{overByText(row.over_by)}</strong>,
      <>
        <TimeText value={row.measured_at} />
        {daysAgo && <span className="cell-sub">{daysAgo}</span>}
      </>,
      <TimeText value={row.last_collected_at} />,
      <StatusMark status={MARK_OF_STATE[row.state]} />,
      ...(extra ? [extra.cell(row)] : []),
    ]
  }

  return <DataTable label={label} columns={columns} rows={rows.map(cells)} fit cards={cards} numeric={NUMERIC} />
}
