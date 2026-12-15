import type { ReactNode } from 'react'

interface DataTableProps {
  /** 표가 무엇인지. 화면을 읽어 주는 프로그램에 쓰인다. */
  label: string
  columns: string[]
  rows: ReactNode[][]
  /**
   * 1024px 창에서도 옆으로 움직이지 않게 맞출 표(요구사항 NFR-12, Q-175: 목록·내 점검 요청·조치 요청 목록).
   * 제목도 낱말 사이에서 줄을 바꾸고, 좁은 창에서는 칸 안 여백을 줄인다. 글자 크기는 그대로다.
   * 원본 조회·전처리 결과처럼 칸이 많은 표는 붙이지 않는다(옆으로 움직여 본다).
   */
  fit?: boolean
  /** 600px 이하에서 줄마다 둥근 카드로 보인다(설계 5.2절: 수거 권장 목록, 목록 표, 내 점검 요청 표). 칸 제목은 칸 앞에 붙는다. */
  cards?: boolean
  /** 오른쪽에 맞출 숫자 칸의 제목(소수점 자리를 맞춤, 디자인점검 D-12) */
  numeric?: string[]
}

/**
 * 칸 제목. 낱말(빈칸 사이)마다 묶어 낱말 안에서 꺾이지 않게 한다(“넘은 폭(%p)”이 “폭 / (%p)”로 떨어지지 않게, 디자인점검 D-2).
 * 글은 그대로다.
 */
function HeadText({ text }: { text: string }) {
  const words = text.split(' ')
  return (
    <>
      {words.map((word, at) => (
        <span key={at}>
          {at > 0 && ' '}
          <span className="nobr">{word}</span>
        </span>
      ))}
    </>
  )
}

/** 칸이 많으면 옆으로 밀어 본다. 키보드로도 밀 수 있다. */
export function DataTable({ label, columns, rows, fit = false, cards = false, numeric = [] }: DataTableProps) {
  const num = (column: string | undefined) => (column !== undefined && numeric.includes(column) ? 'num' : undefined)
  const className = ['table-wrap', fit && 'table-fit', cards && 'table-cards'].filter(Boolean).join(' ')
  return (
    <div className={className} role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col" className={num(column)}>
                <HeadText text={column} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, at) => (
            <tr key={at}>
              {cells.map((cell, index) => (
                <td key={columns[index]} data-label={cards ? columns[index] : undefined} className={num(columns[index])}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
