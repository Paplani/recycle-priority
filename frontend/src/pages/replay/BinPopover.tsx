// 지난 자료 재생에서 칸을 누르면 겹쳐 뜨는 작은 칸 (설계 5.3절 “칸 누르기”, Q-243·275·279·285)
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { StatusMark } from '../../components/StatusMark.tsx'
import type { ReplayCell } from '../../lib/replay.ts'

/** 화면 가장자리와 작은 칸, 누른 칸과 작은 칸의 사이(px) */
const EDGE = 12
const SPACE = 6
/** 누르면 포커스를 받아 그대로 쓰는 것. main·제목처럼 tabindex="-1"인 자리는 넣지 않는다. */
const PRESSABLE = 'button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, label, summary, [tabindex]:not([tabindex="-1"])'

/**
 * 작은 칸의 자리. 누른 칸의 아래에 두고, 아래가 모자라고 위가 넉넉하면 위에 둔다. 옆은 화면 안으로 민다.
 * 위에 붙은 띠가 가리는 높이는 Header.tsx가 재어 둔 `--bar-h`다(860px 이하는 띠 상자가 풀려 있어 첫 줄의 높이).
 */
function placeNear(button: HTMLElement, box: HTMLElement): { left: number; top: number } {
  const frame = box.offsetParent!.getBoundingClientRect()
  const cell = button.getBoundingClientRect()
  const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) || 0
  const { offsetWidth: width, offsetHeight: height } = box
  const page = document.documentElement.clientWidth
  const left = Math.max(EDGE, Math.min(cell.left + cell.width / 2 - width / 2, page - EDGE - width))
  const below = cell.bottom + SPACE
  const above = cell.top - SPACE - height
  const top = below + height > window.innerHeight - EDGE && above >= bar ? above : below
  return { left: left - frame.left, top: top - frame.top }
}

interface BinPopoverProps {
  cell: ReplayCell
  /** 누른 칸. 닫으면 포커스가 이리로 돌아간다. */
  button: HTMLButtonElement
  onClose: () => void
}

export function BinPopover({ cell, button, onClose }: BinPopoverProps) {
  const box = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const update = () => {
      // 화면이 좁아지거나 줄을 접어 누른 칸이 보이지 않으면 작은 칸도 닫는다.
      if (button.getClientRects().length === 0) close.current()
      else if (box.current) setPlace(placeNear(button, box.current))
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [button])

  // 자리를 잡은 뒤에 포커스를 옮기고, 화면 밖으로 나간 곳이 있으면 보이게 굴린다.
  const placed = place !== null
  useEffect(() => {
    if (!placed) return
    title.current?.focus({ preventScroll: true })
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [placed])

  // Esc와 바깥 누름. 챗봇 창의 Esc는 챗봇 창이 받는다. 다른 칸을 누르면 그 칸의 누름이 작은 칸을 바꾼다.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('.chatbot-window')) return
      event.preventDefault()
      close.current()
      button.focus()
    }
    const onPress = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || box.current?.contains(event.target) || event.target.closest('.bin-cell')) return
      close.current()
      // 누를 수 있는 것을 눌렀으면 포커스는 그곳에 둔다. 빈 곳이면 브라우저가 본문(main)으로 옮긴 뒤에 그 칸으로 돌린다.
      if (event.target.closest(PRESSABLE)) return
      const back = () => void setTimeout(() => button.focus({ preventScroll: true }))
      back()
      // 터치는 손을 뗀 뒤의 mousedown에서 포커스가 본문으로 옮겨지므로 그때 한 번 더 돌린다. 굴리거나 다른 곳을 누르면 그만둔다.
      const ended = new AbortController()
      const once = { once: true, signal: ended.signal }
      document.addEventListener('mousedown', back, once)
      for (const type of ['pointerdown', 'pointercancel']) document.addEventListener(type, () => ended.abort(), once)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPress)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPress)
    }
  }, [button])

  return (
    <div ref={box} className="bin-popover" role="dialog" aria-labelledby="bin-popover-title" style={place ?? { visibility: 'hidden' }}>
      <div className="bin-popover-head">
        <h3 id="bin-popover-title" ref={title} tabIndex={-1}>
          {cell.binId} <span>{cell.binName}</span>
        </h3>
        <button
          type="button"
          className="bin-popover-close"
          onClick={() => {
            onClose()
            button.focus()
          }}
        >
          <Icon name="x" />
          <span className="sr-only">닫기</span>
        </button>
      </div>
      <dl className="facts">
        <dt>상태</dt>
        <dd>
          <StateText state={cell.state} />
        </dd>
        <dt>적재율</dt>
        <dd>{cell.fillText}</dd>
        <dt>기준</dt>
        <dd>{cell.thresholdText}</dd>
        <dt>잰 시각</dt>
        <dd>{cell.measuredText}</dd>
        <dt>지난 시간</dt>
        <dd>{cell.agoText}</dd>
        <dt>마지막 수거 시각</dt>
        <dd>{cell.collectedText}</dd>
      </dl>
    </div>
  )
}

function StateText({ state }: { state: ReplayCell['state'] }) {
  if (state === 'UNMEASURED') return <span className="mark bin-none">측정 전</span>
  return <StatusMark status={state === 'OVER' ? 'over' : state === 'NORMAL' ? 'normal' : 'unknown'} />
}
