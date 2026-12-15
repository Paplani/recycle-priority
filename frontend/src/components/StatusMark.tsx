// 상태는 색과 글자를 함께 쓴다.
const MARKS = {
  over: { sign: '▲', text: '초과' },
  normal: { sign: '●', text: '정상' },
  unknown: { sign: '?', text: '미확인' },
} as const

export function StatusMark({ status }: { status: keyof typeof MARKS }) {
  const { sign, text } = MARKS[status]
  return (
    <span className={`mark mark-${status}`}>
      <span aria-hidden="true">{sign}</span> {text}
    </span>
  )
}
