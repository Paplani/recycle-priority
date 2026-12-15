import type { ReactNode } from 'react'
import { PeriodFallbackNotice } from './PeriodNotice.tsx'

interface PageProps {
  title: string
  /** 제목 아래의 작은 글: 기준 기간, 결과를 올린 시각 등 (설계 5.2절 “제목 줄”) */
  meta?: ReactNode
  /** 제목 줄 오른쪽: 조회 조건이나 단추 */
  tools?: ReactNode
  /** 작업 칸 맨 위, 제목 줄 위의 탭 줄(“대시보드 / 기간 비교”, 설계 5.3절, 화면 QA M-19) */
  tabs?: ReactNode
  children: ReactNode
}

/** 작업 칸의 제목 줄과 본문. “교육용 가상 데이터”는 위쪽 띠에 늘 있다(설계 5.2절). */
export function Page({ title, meta, tools, tabs, children }: PageProps) {
  return (
    <>
      {tabs}
      <div className="page-top">
        <div className="page-name">
          <h1>{title}</h1>
          {meta && <div className="page-meta">{meta}</div>}
        </div>
        {tools && <div className="page-head-tools">{tools}</div>}
      </div>
      {/* 반영되지 않은 기간의 주소를 가장 새 기간으로 열었을 때만(Q-205). 그 밖의 화면에서는 비어 있다. */}
      <PeriodFallbackNotice />
      {children}
    </>
  )
}

/** 아직 만들지 않은 자리. 모든 단계가 끝나면 이 조각을 쓰는 곳이 없어야 한다. */
export function Placeholder({ stage }: { stage: string }) {
  return <p className="state">{stage} 단계에서 만들 자리입니다</p>
}
