// 사용자 입장 QA 고침 뒤 확인(Q-197) 문제 1의 화면 시험용 화면.
// tests/userQaE.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다.
// 실제 화면 틀(src/auth/Layout.tsx), 화면 이름 포커스(src/components/TitleFocus.tsx), 실제 대시보드·목록 화면
// (src/pages/DashboardPage.tsx, src/pages/BinsPage.tsx)을 src/router.tsx의 Root와 같은 모양으로 넣는다.
// 기간 목록(/api/periods)만 답하고, 나머지 요청은 답을 받지 못한다(화면 이름은 그래도 그려진다).
// 기간 목록의 답은 시험이 잡아 둘 수 있다(holdPeriods → openGate). 흉내 fetch 안에서 타이머로 늦추면 헤드리스 Chrome에서
// 화면을 연 지 몇 초 뒤부터 답이 오지 않는 일이 있어 쓰지 않는다(열린 문으로 답하는 것도 그 뒤에는 오지 않을 수 있어, 단계마다 오래 기다리지 않는다).
// 메뉴로 대시보드·목록에 가면 기간이 없는 주소라 화면이 저절로 `?period=…`로 옮기는데, 그 뒤에도 화면 이름(h1)에 포커스가 남는지 본다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { Page } from '../../src/components/Page.tsx'
import { TitleFocus } from '../../src/components/TitleFocus.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { BinsPage } from '../../src/pages/BinsPage.tsx'
import { DashboardPage } from '../../src/pages/DashboardPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const PERIOD = '2026-11-30 00:00:00'

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
// 기간 목록은 앱처럼 화면을 열 때마다 새로 받는다(처음 기간은 새로 받은 목록으로만 고른다).
queryClient.setQueryDefaults(['dashboard', 'periods'], { staleTime: 0 })
queryClient.setQueryData(['me'], {
  user: { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드·기간 비교', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'INSPECTIONS', name: '내 요청', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
  ],
  first_path: '/requests',
})
/** 기간 목록의 답을 잡아 두는 문. 열 때까지 답하지 않는다. */
let gate: Promise<void> | null = null
let openGate = () => {}
function holdPeriods() {
  gate = new Promise((done) => {
    openGate = () => {
      gate = null
      done()
    }
  })
}
window.fetch = (async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/api/periods')) {
    if (gate) await gate
    return new Response(JSON.stringify([{ start: PERIOD, end: '2026-12-01 00:00:00', uploaded_at: '2026-12-01 09:00:00' }]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** src/router.tsx의 Root와 같다. */
function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
      <TitleFocus />
    </>
  )
}

const router = createMemoryRouter(
  [
    {
      element: <Root />,
      children: [
        {
          element: <Layout />,
          children: [
            { path: '/dashboard', element: <DashboardPage />, handle: { menu: 'DASHBOARD' } satisfies RouteHandle },
            { path: '/bins', element: <BinsPage />, handle: { menu: 'BINS' } satisfies RouteHandle },
            { path: '/requests', element: <Page title="내 요청">요청 본문</Page>, handle: { menu: 'INSPECTIONS' } satisfies RouteHandle },
          ],
        },
      ],
    },
  ],
  { initialEntries: [new URLSearchParams(location.search).get('start') ?? '/requests'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const active = () => {
  const element = document.activeElement as HTMLElement | null
  if (!element || element === document.body) return 'body'
  return `${element.tagName.toLowerCase()}:${(element.textContent ?? '').trim().slice(0, 12)}`
}
const where = () => `${router.state.location.pathname}${decodeURIComponent(router.state.location.search).replaceAll('+', ' ')}`
const hasPeriod = () => router.state.location.search.includes('period=')
const menuLink = (text: string) => [...document.querySelectorAll<HTMLAnchorElement>('.menubar a')].find((one) => one.textContent === text)!
/** 기간이 붙고, 그 뒤 화면 이름으로 포커스가 오는지 본다. 끝에 잠깐 더 기다려 포커스가 그대로인지 본다. */
async function settle(title: string) {
  await waitFor(hasPeriod, `${title}: 주소에 기간이 붙지 않음`)
  const reached = await waitUntil(() => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === title, 3_000)
  await sleep(300)
  return { reached, path: where(), active: active() }
}

async function runMove(out: Record<string, unknown>) {
  await waitFor(() => $('main h1')?.textContent === '내 요청', '내 요청이 그려지지 않음')
  await sleep(100)
  out.initial = { path: where(), active: active() }

  // 메뉴(누름) → 목록: 주소에 기간이 저절로 붙은 뒤에도 화면 이름에
  let link = menuLink('목록·상세')
  link.focus()
  link.click()
  out.bins = await settle('목록')

  // 메뉴(누름) → 대시보드
  link = menuLink('대시보드·기간 비교')
  link.focus()
  link.click()
  out.dashboard = await settle('대시보드')

  // 다시 내 요청으로 갔다가 메뉴로 목록에. 이번에는 기간을 고르는 동안 사람이 다른 메뉴 링크로 포커스를 옮긴다.
  link = menuLink('내 요청')
  link.focus()
  link.click()
  await waitFor(() => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === '내 요청', '내 요청의 화면 이름으로 포커스가 오지 않음')
  holdPeriods()
  link = menuLink('목록·상세')
  link.focus()
  link.click()
  // 화면 이름으로 포커스가 온 뒤(기간을 받기 전) 사람이 다른 메뉴 링크로 포커스를 옮긴다. 그다음 기간 목록이 답한다.
  await waitFor(() => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === '목록', '목록의 화면 이름으로 포커스가 오지 않음')
  const other = menuLink('대시보드·기간 비교')
  other.focus()
  await sleep(100)
  openGate()
  await waitFor(hasPeriod, '목록: 주소에 기간이 붙지 않음(사람이 옮긴 경우)')
  await waitUntil(() => $('main h1')?.textContent === '목록', 3_000)
  await sleep(300)
  out.personMoved = { path: where(), active: active() }

  // `?` 뒤만 바꾸는 조건 바꾸기: 포커스를 옮기지 않는다(메뉴 링크에 둔 채).
  other.focus()
  await router.navigate(`/bins?period=${encodeURIComponent(PERIOD)}&page=2`)
  await sleep(400)
  out.queryOnly = { active: active() }
}

/** 처음 연 화면이 기간 없는 대시보드면, 저절로 기간이 붙어도 포커스를 옮기지 않는다. */
async function runFirst(out: Record<string, unknown>) {
  await waitFor(hasPeriod, '처음 연 대시보드: 주소에 기간이 붙지 않음')
  await waitFor(() => $('main h1') !== null, '처음 연 대시보드의 화면 이름이 그려지지 않음')
  await sleep(300)
  out.first = { path: where(), active: active() }
}

async function run() {
  const mode = location.hash.slice(1)
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'first') await runFirst(out)
    else await runMove(out)
  } catch (error) {
    out.error = `${String(error)} (주소 ${where()}, 포커스 ${active()})`
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
