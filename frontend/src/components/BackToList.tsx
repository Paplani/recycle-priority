import { Link, useLocation, useNavigate } from 'react-router'
import type { FromList } from './BinTable.tsx'

/** 목록에서 열었으면 뒤로 가서 같은 조건·같은 높이로 돌아간다(설계 5.2절). 아니면 목록을 새로 연다. */
export function BackToList({ to }: { to: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const fromList = (location.state as Partial<FromList> | null)?.fromList === true
  return fromList ? (
    <button type="button" className="btn btn-small" onClick={() => void navigate(-1)}>
      목록으로
    </button>
  ) : (
    <Link className="btn btn-small" to={to}>
      목록으로
    </Link>
  )
}

