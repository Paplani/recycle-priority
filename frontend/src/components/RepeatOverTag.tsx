// “반복 초과” 글자표(설계 5.3절, FR-36). 경고색을 쓰지 않고 흰 바탕, 굵은(2px) 테두리, 본문 글자색으로만 구별한다.

const LABEL = '반복 초과'

/** 글에 쓰는 글자표: 대시보드 구역 차트 아래 까닭 줄, 구역 상세의 구역 이름 옆 */
export function RepeatOverTag() {
  return <span className="repeat-tag">{LABEL}</span>
}

/** 차트 안 글자표의 크기(px, 테두리까지) */
export const REPEAT_MARK = { width: 64, height: 20 } as const

/** 차트(SVG) 안에 그리는 같은 글자표. x: 왼쪽 끝, middle: 세로 가운데 */
export function RepeatOverMark({ x, middle }: { x: number; middle: number }) {
  const { width, height } = REPEAT_MARK
  return (
    <g className="repeat-mark">
      <rect x={x + 1} y={middle - height / 2 + 1} width={width - 2} height={height - 2} rx={height / 2 - 1} />
      <text x={x + width / 2} y={middle + 4} textAnchor="middle">
        {LABEL}
      </text>
    </g>
  )
}
