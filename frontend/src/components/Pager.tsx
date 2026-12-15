import { Link } from 'react-router'

interface PagerProps {
  page: number
  size: number
  total: number
  /** 그 쪽의 주소 */
  to: (page: number) => string
  /** 쪽을 옮겨도 남길 주소 상태(회원 상세의 돌아갈 목록 등) */
  state?: unknown
  /** 쪽을 옮겨도 방문 기록을 쌓지 않는다(상세 안의 목록. “목록으로”가 뒤로 가기를 쓰므로) */
  replace?: boolean
}

export function Pager({ page, size, total, to, state, replace }: PagerProps) {
  const last = Math.max(1, Math.ceil(total / size))
  return (
    <nav className="pager" aria-label="쪽">
      {page > 1 && <Link to={to(Math.min(page - 1, last))} state={state} replace={replace}>이전</Link>}
      <span>
        {page} / {last}쪽 · 전체 {total.toLocaleString('ko-KR')}줄
      </span>
      {page < last && <Link to={to(page + 1)} state={state} replace={replace}>다음</Link>}
    </nav>
  )
}
