// 로고 바꾸기(9단계, 설계_요약 “로고 바꾸기”)의 화면 시험용 화면.
// tests/brandLogo.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다.
// 실제 로그인 화면(src/auth/GuestLayout.tsx + src/pages/LoginPage.tsx)과 실제 화면 틀(src/auth/Layout.tsx의 위쪽 띠)을
// src/router.tsx와 같은 모양으로 넣는다. 서버는 부르지 않는다(로그인 확인은 401, 나머지 요청은 답을 받지 못한다).
// 로고 그림(.brand svg)이 꾸밈으로 숨겨졌는지, 옛 EDU 그림이 없는지, 서비스 이름이 보이고 그림과 겹치지 않는지 잰다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { GuestLayout } from '../../src/auth/GuestLayout.tsx'
import { Layout } from '../../src/auth/Layout.tsx'
import { Page } from '../../src/components/Page.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { LoginPage } from '../../src/pages/LoginPage.tsx'
import '../../src/styles.css'
import { waitFor } from './waitFor.ts'

const mode = location.hash.slice(1)

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
if (mode === 'bar') {
  queryClient.setQueryData(['me'], {
    user: { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
    menus: [{ code: 'INSPECTIONS', name: '내 요청', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] }],
    first_path: '/requests',
  })
}
window.fetch = (async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/api/auth/me')) {
    return new Response(JSON.stringify({ code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const router = createMemoryRouter(
  [
    {
      element: <Outlet />,
      children: [
        { element: <GuestLayout />, children: [{ path: '/login', element: <LoginPage /> }] },
        { element: <Layout />, children: [{ path: '/requests', element: <Page title="내 요청">요청 본문</Page>, handle: { menu: 'INSPECTIONS' } }] },
      ],
    },
  ],
  { initialEntries: [mode === 'bar' ? '/requests' : '/login'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const box = (rect: DOMRect) => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height })
const textBox = (node: Node) => {
  const range = document.createRange()
  range.selectNodeContents(node)
  return range.getBoundingClientRect()
}

async function run() {
  const out: Record<string, unknown> = { mode, width: innerWidth }
  try {
    const where = mode === 'bar' ? '.topbar .brand' : '.plain-card .brand'
    await waitFor(() => document.querySelector(where) !== null && document.querySelector('main h1') !== null, `${where}가 그려지지 않음`)
    await sleep(200)
    const brand = document.querySelector<HTMLElement>(where)!
    const mark = brand.querySelector('svg')
    const name = brand.querySelector<HTMLElement>('strong')!
    out.title = document.querySelector('main h1')?.textContent
    out.brands = document.querySelectorAll('.brand').length
    out.eduImages = document.querySelectorAll('img[alt="EDU"]').length
    out.brandImages = brand.querySelectorAll('img').length
    out.brandText = brand.textContent
    out.name = { text: name.textContent, shown: name.clientWidth, full: name.scrollWidth, ...box(textBox(name)) }
    out.brandBox = box(brand.getBoundingClientRect())
    if (mark) {
      out.mark = {
        ariaHidden: mark.getAttribute('aria-hidden'),
        focusable: mark.getAttribute('focusable'),
        viewBox: mark.getAttribute('viewBox'),
        parts: [...mark.children].map((one) => `${one.tagName}:${one.getAttribute('fill') ?? ''}:${one.getAttribute('stroke') ?? ''}`),
        ...box(mark.getBoundingClientRect()),
      }
    }
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
