import { Navigate, Outlet } from 'react-router'
import { PlainFrame } from '../components/Brand.tsx'
import { Loading } from '../components/states.tsx'
import { useGuestCheck } from './session.ts'

/** 로그인과 가입 화면. 이미 로그인했으면 첫 화면으로 보낸다. 확인하지 못해도 화면은 보인다. */
export function GuestLayout() {
  const check = useGuestCheck()
  if (check.isPending) {
    return (
      <PlainFrame>
        <Loading />
      </PlainFrame>
    )
  }
  return check.data ? <Navigate to="/" replace /> : <Outlet />
}
