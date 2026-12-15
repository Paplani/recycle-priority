import { Navigate } from 'react-router'
import { useMe } from '../auth/session.ts'
import { NoPermission } from '../components/NoPermission.tsx'
import { Loading } from '../components/states.tsx'

/** `/`로 들어오면 첫 화면으로 보낸다. 갈 곳이 없으면 권한 없음 화면. */
export function HomePage() {
  const { data } = useMe()
  if (!data) return <Loading />
  return data.first_path ? <Navigate to={data.first_path} replace /> : <NoPermission />
}
