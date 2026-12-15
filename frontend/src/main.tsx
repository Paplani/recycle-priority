import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { setForbiddenHandler, setLoginRequiredHandler } from './api/client.ts'
import { leaveAfter401, noteForbidden } from './auth/session.ts'
import { queryClient } from './lib/queryClient.ts'
import type { LoginState } from './pages/LoginPage.tsx'
import { router } from './router.tsx'
import './styles.css'

// 401이면 로그인 화면으로. 글은 이 창에서 로그인 정보를 받은 뒤인지와 저장·보내기인지로 고른다(설계 5.2절, Q-190·Q-191).
setLoginRequiredHandler(({ saves }) => {
  void leaveAfter401(saves, router.state.location.pathname, (notice) => {
    const state: LoginState | null = notice ? { notice } : null
    return router.navigate('/login', { replace: true, state })
  })
})

// 403이면 메뉴를 다시 물어, 사람이 누른 단추로 지금 화면의 메뉴가 없어졌음을 알면 로그인을 유지한다(Q-220).
setForbiddenHandler(({ auto }) => noteForbidden(auto, router.state.location.pathname))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
