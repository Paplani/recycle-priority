import { splitDateTime } from '../lib/format.ts'

/**
 * 표 안의 시각. 칸이 넉넉하면 한 줄, 좁으면 날짜와 시각 두 줄로 보인다(요구사항 NFR-12, Q-175).
 * 글은 그대로라 복사하면 “날짜 시각”이다. 값이 없으면 “–”.
 */
export function TimeText({ value }: { value: string | null | undefined }) {
  if (value === null || value === undefined || value === '') return <>–</>
  const parts = splitDateTime(value)
  if (!parts) return <>{value}</>
  return (
    <span className="cell-time">
      <span>{parts[0]}</span> <span>{parts[1]}</span>
    </span>
  )
}
