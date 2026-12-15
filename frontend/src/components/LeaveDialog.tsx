import { useEffect, useId, useRef } from 'react'

interface LeaveDialogProps {
  open: boolean
  title: string
  /** 제목 아래 글. 빈 글자면 그리지 않는다. */
  text: string
  leaveText: string
  /** 머무는 단추의 글자. 처음 값은 “머무르기” */
  stayText?: string
  onStay: () => void
  onLeave: () => void
}

const FOCUSABLE = 'select, input, textarea, button, a[href], [tabindex]:not([tabindex="-1"])'

function canFocus(element: HTMLElement): boolean {
  return element.isConnected && !(element as HTMLButtonElement).disabled && element.getClientRects().length > 0
}

/**
 * 머무는 단추(“취소” 등)나 Esc로 닫은 뒤 포커스를 돌릴 곳: 확인창을 연 단추(재점검 E2-8, 설계 5.2절 키보드).
 * 그 단추가 꺼졌거나 사라졌으면(역할 바꾸기의 “취소”는 새 역할 칸을 되돌려 단추가 꺼짐) 그 단추가 있던 칸(section·form)의 첫 입력·단추로.
 */
function focusBack(opener: HTMLElement | null) {
  if (!opener) return
  if (canFocus(opener)) {
    opener.focus()
    return
  }
  const box = opener.closest('form, section')
  const next = box ? [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].find(canFocus) : undefined
  next?.focus()
}

/** 떠나기 전에 묻는다. Esc를 누르면 머문다. 되돌릴 수 없는 일을 한 번 더 물을 때도 쓴다. */
export function LeaveDialog({ open, title, text, leaveText, stayText = '머무르기', onStay, onLeave }: LeaveDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // 확인창을 열 때 포커스가 있던 곳(누른 단추)
  const opener = useRef<HTMLElement | null>(null)
  // 머무는 쪽으로 닫았는지. 그때만 포커스를 돌린다(실행 쪽은 화면이 바뀌므로 그 화면이 정한다).
  const stayed = useRef(false)
  useEffect(() => {
    const dialog = ref.current
    if (open) {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null
      stayed.current = false
      dialog?.showModal()
      return
    }
    if (!dialog?.open) return
    dialog.close()
    if (stayed.current) focusBack(opener.current)
    stayed.current = false
  }, [open])
  function stay() {
    stayed.current = true
    onStay()
  }
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        stay()
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {text !== '' && <p>{text}</p>}
      <div className="buttons">
        {/* 짝 단추는 둘 다 알약, 실행 단추가 머무는 단추보다 약해 보이지 않게 짙은 알약(디자인점검 D-4, 설계 385행) */}
        <button type="button" className="btn" onClick={stay}>
          {stayText}
        </button>
        <button type="button" className="btn btn-main" onClick={onLeave}>
          {leaveText}
        </button>
      </div>
    </dialog>
  )
}
