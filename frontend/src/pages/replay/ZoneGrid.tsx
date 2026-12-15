// 지난 자료 재생의 구역 15줄 × 수거함 8칸 (설계 5.3절 “칸 모양”·“칸 누르기”·“좁은 화면”, FR-32)
import { memo, useState, type ReactNode } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { StatusMark } from '../../components/StatusMark.tsx'
import type { ReplayCell, ReplayZoneView } from '../../lib/replay.ts'
import { BinPopover } from './BinPopover.tsx'

/** 작은 칸을 연 수거함과 그 칸(닫으면 포커스가 돌아갈 곳) */
export interface OpenBin {
  binId: string
  button: HTMLButtonElement
}

interface ZoneGridProps {
  zones: ReplayZoneView[]
  openBin: OpenBin | null
  /** 칸을 누름. 칸 120개를 다시 그리지 않도록 늘 같은 함수여야 한다. */
  onPick: (binId: string, button: HTMLButtonElement) => void
  onClose: () => void
}

export function ZoneGrid({ zones, openBin, onPick, onClose }: ZoneGridProps) {
  // 좁은 화면에서 펼친 구역. 여러 줄을 함께 펼칠 수 있다(Q-244).
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const toggle = (zoneId: string) =>
    setExpanded((before) => {
      const next = new Set(before)
      if (!next.delete(zoneId)) next.add(zoneId)
      return next
    })
  return (
    <div className="card zone-grid">
      {zones.map((zone) => {
        const open = openBin && zone.cells.find((cell) => cell.binId === openBin.binId)
        return (
          <ZoneRow
            key={zone.zoneId}
            zone={zone}
            expanded={expanded.has(zone.zoneId)}
            onToggle={() => toggle(zone.zoneId)}
            openBinId={open ? open.binId : null}
            onPick={onPick}
          >
            {/* 그 줄 안에 두어, 작은 칸 다음의 Tab이 다음 줄로 이어지게 한다. */}
            {open && <BinPopover key={open.binId} cell={open} button={openBin.button} onClose={onClose} />}
          </ZoneRow>
        )
      })}
    </div>
  )
}

interface ZoneRowProps {
  zone: ReplayZoneView
  expanded: boolean
  onToggle: () => void
  openBinId: string | null
  onPick: ZoneGridProps['onPick']
  children: ReactNode
}

/** 넓은 화면은 이름·8칸·초과 수, 860px 이하는 요약 단추와 펼친 4칸 × 2줄(어느 쪽을 보일지는 styles.css가 정함) */
function ZoneRow({ zone, expanded, onToggle, openBinId, onPick, children }: ZoneRowProps) {
  const { zoneId, zoneName, counts, cells } = zone
  const cellsId = `zone-cells-${zoneId}`
  return (
    <div className={expanded ? 'zone-row zone-expanded' : 'zone-row'}>
      <h2 className="zone-name">
        {zoneName} <span>{zoneId}</span>
      </h2>
      <h2 className="zone-summary">
        <button type="button" aria-expanded={expanded} aria-controls={cellsId} onClick={onToggle}>
          <span className="zone-summary-name">
            {zoneName} {zoneId}
          </span>
          <span className="zone-summary-dot">{' · '}</span>
          <span className="zone-summary-counts">
            <StatusMark status="over" /> {counts.over}
            {' · '}
            <StatusMark status="normal" /> {counts.normal}
            {' · '}
            <StatusMark status="unknown" /> {counts.unknown}
            {' · '}측정 전 {counts.unmeasured}
          </span>
          <Icon name="chev" className="ico chev" />
        </button>
      </h2>
      <div id={cellsId} className="zone-cells">
        {cells.map((cell) => (
          <BinCell key={cell.binId} cell={cell} open={cell.binId === openBinId} onPick={onPick} />
        ))}
      </div>
      <p className={counts.over > 0 ? 'zone-over mark-over' : 'zone-over'}>초과 {counts.over}개</p>
      {children}
    </div>
  )
}

interface BinCellProps {
  cell: ReplayCell
  open: boolean
  onPick: ZoneGridProps['onPick']
}

/** 칸에 보이는 것이 같으면 다시 그리지 않는다(재생 중에는 5분 칸마다 cell이 새로 만들어진다). */
function sameCell(before: BinCellProps, after: BinCellProps): boolean {
  return (
    before.open === after.open &&
    before.onPick === after.onPick &&
    before.cell.binId === after.cell.binId &&
    before.cell.state === after.cell.state &&
    before.cell.fillText === after.cell.fillText &&
    before.cell.collectedShort === after.cell.collectedShort &&
    before.cell.thresholdText === after.cell.thresholdText
  )
}

const BinCell = memo(function BinCell({ cell, open, onPick }: BinCellProps) {
  const { name, className, body } = face(cell)
  return (
    <button
      type="button"
      className={`bin-cell ${className}${open ? ' bin-open' : ''}`}
      aria-label={`${cell.binId} ${name}`}
      aria-haspopup="dialog"
      onClick={(event) => onPick(cell.binId, event.currentTarget)}
    >
      <span className="bin-id">{cell.binId}</span>
      {body}
    </button>
  )
}, sameCell)

/** 칸의 네 모양과 읽기 프로그램 이름 */
function face(cell: ReplayCell): { name: string; className: string; body: ReactNode } {
  if (cell.state === 'UNMEASURED') {
    return { name: '측정 전', className: 'bin-unmeasured', body: <span className="bin-none">측정 전</span> }
  }
  if (cell.state === 'UNKNOWN') {
    return {
      name: `미확인 ${cell.collectedShort}`,
      className: 'bin-unknown',
      body: (
        <>
          <StatusMark status="unknown" />
          <span className="bin-collected">
            <EmptyBin />
            {cell.collectedShort}
          </span>
        </>
      ),
    }
  }
  const over = cell.state === 'OVER'
  return {
    name: `${over ? '초과' : '정상'} ${cell.fillText} 기준 ${cell.thresholdText}`,
    className: over ? 'bin-over' : 'bin-normal',
    body: (
      <>
        <StatusMark status={over ? 'over' : 'normal'} />
        <span className="bin-fill">{cell.fillText}</span>
        <span className="bin-bar">
          <span className={over ? 'ratio-over' : 'ratio-normal'} style={{ width: `${cell.fillPct}%` }} />
          <span className="bin-limit" style={{ left: `${cell.thresholdPct}%` }} />
        </span>
      </>
    ),
  }
}

/** 수거해서 비운 통(Q-233). 뜻은 옆의 글자가 말한다. */
function EmptyBin() {
  return (
    <svg className="bin-empty" viewBox="0 0 18 20" aria-hidden="true" focusable="false">
      <path d="M1.5 4.5h15M6.5 4.5V2h5v2.5M3.2 4.5l1.1 12.2A1.8 1.8 0 0 0 6.1 18.4h5.8a1.8 1.8 0 0 0 1.8-1.7l1.1-12.2" />
    </svg>
  )
}
