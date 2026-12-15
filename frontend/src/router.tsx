import { createBrowserRouter, Outlet, ScrollRestoration, type RouteObject } from 'react-router'
import type { MenuCode } from './api/types.ts'
import { GuestLayout } from './auth/GuestLayout.tsx'
import { Layout, type RouteHandle } from './auth/Layout.tsx'
import { ChartLeftover } from './components/ChartLeftover.tsx'
import { TitleFocus } from './components/TitleFocus.tsx'
import { InspectionDetailPage } from './pages/admin/InspectionDetailPage.tsx'
import { InspectionsPage } from './pages/admin/InspectionsPage.tsx'
import { MemberDetailPage } from './pages/admin/MemberDetailPage.tsx'
import { MemberNewPage } from './pages/admin/MemberNewPage.tsx'
import { MembersPage } from './pages/admin/MembersPage.tsx'
import { PermissionsPage } from './pages/admin/PermissionsPage.tsx'
import { QueuePage } from './pages/admin/QueuePage.tsx'
import { RawPage } from './pages/admin/RawPage.tsx'
import { ResultsPage } from './pages/admin/ResultsPage.tsx'
import { BinDetailPage } from './pages/BinDetailPage.tsx'
import { BinsPage } from './pages/BinsPage.tsx'
import { ComparePage } from './pages/ComparePage.tsx'
import { CrashPage } from './pages/CrashPage.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { MePage } from './pages/MePage.tsx'
import { MePasswordPage } from './pages/MePasswordPage.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { ReplayPage } from './pages/ReplayPage.tsx'
import { RequestsPage } from './pages/RequestsPage.tsx'
import { SignupPage } from './pages/SignupPage.tsx'
import { ZoneDetailPage } from './pages/ZoneDetailPage.tsx'

function user(path: string, menu: MenuCode, element: React.ReactNode): RouteObject {
  return { path, element, handle: { menu } satisfies RouteHandle }
}

function admin(path: string, menu: MenuCode, element: React.ReactNode): RouteObject {
  return { path: `/admin${path}`, element, handle: { menu, area: 'ADMIN' } satisfies RouteHandle }
}

function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
      {/* 화면을 옮기면 화면 이름으로 포커스(Q-197) */}
      <TitleFocus />
      {/* 차트 화면을 떠나면 recharts가 남긴 글자 재기 span을 지운다(재점검 E1-14) */}
      <ChartLeftover />
    </>
  )
}

// 주소는 설계 5.1절과 같다.
export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <CrashPage />,
    children: [
      {
        element: <GuestLayout />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/signup', element: <SignupPage /> },
        ],
      },
      {
        element: <Layout />,
        children: [
          { path: '/', element: <HomePage />, handle: { bare: true } satisfies RouteHandle },
          user('/dashboard', 'DASHBOARD', <DashboardPage />),
          user('/compare', 'DASHBOARD', <ComparePage />),
          user('/replay', 'REPLAY', <ReplayPage />),
          user('/bins', 'BINS', <BinsPage />),
          user('/bins/:id', 'BINS', <BinDetailPage />),
          user('/zones/:id', 'BINS', <ZoneDetailPage />),
          user('/requests', 'INSPECTIONS', <RequestsPage />),
          { path: '/me', element: <MePage /> },
          { path: '/me/password', element: <MePasswordPage /> },
          admin('/members', 'MEMBERS', <MembersPage />),
          admin('/members/new', 'MEMBERS', <MemberNewPage />),
          admin('/members/:id', 'MEMBERS', <MemberDetailPage />),
          admin('/permissions', 'PERMISSIONS', <PermissionsPage />),
          admin('/results', 'RESULTS', <ResultsPage />),
          admin('/raw', 'RAW', <RawPage />),
          admin('/inspections', 'ACTIONS', <InspectionsPage />),
          admin('/inspections/:id', 'ACTIONS', <InspectionDetailPage />),
          admin('/queue', 'QUEUE', <QueuePage />),
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
