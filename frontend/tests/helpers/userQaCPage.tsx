// 사용자 입장 QA 뒤 화면 고침 셋째 묶음(Q-197·Q-198, 사용자 입장 QA P-37)의 화면 시험용 화면.
// tests/userQaC.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. 주소의 # 뒤 글자(#<할 일>)로 할 일을 고른다.
// 실제 화면 틀(src/auth/Layout.tsx: 본문 바로가기·위쪽 띠·본문)과 화면 이름 포커스(src/components/TitleFocus.tsx)를
// src/router.tsx의 Root와 같은 모양으로 넣는다. 본문은 시험용 화면 둘(“대시보드”, “목록”)이다.
//   narrow: 390px. 굴리면 첫 줄만 위에 붙고 둘째 줄은 올라감, ☰ 메뉴(첫 줄 아래로 펼침, Esc·밖 누름·메뉴 고르기로 닫힘, aria-expanded),
//           누르는 곳 44×44px(수거함 ID·구역 링크, 상세의 구역 링크, 쪽 이동, ☰, 메뉴 항목·전환 칸), 본문 바로가기,
//           경로가 바뀌면 화면 이름으로 포커스(처음 연 화면·`?` 뒤만 바뀐 것은 아님), Tab으로 간 링크가 띠 뒤에 가려지지 않음.
//   wide:   1280px. 띠 전체(위쪽 띠 + 가로 메뉴 줄)가 붙음, Tab으로 간 링크가 띠 뒤에 가려지지 않음, 본문 바로가기, 화면 이름 포커스.
// 서버는 부르지 않는다.
import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Link, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { Page } from '../../src/components/Page.tsx'
import { Pager } from '../../src/components/Pager.tsx'
import { TitleFocus } from '../../src/components/TitleFocus.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
// 관리자: 사용자 메뉴 둘과 관리자 메뉴 하나. 전환 칸(사용자 화면 / 관리자 화면)이 보인다.
queryClient.setQueryData(['me'], {
  user: { id: 1, login_id: 'test_admin', display_name: '시험 관리자', role: 'ADMIN' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ'] },
  ],
  first_path: '/dashboard',
})
window.fetch = (async () => {
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** 시험용 “대시보드”: 화면 이름이 바로 그려지고 본문이 길다. */
function DashboardScreen() {
  return (
    <Page title="대시보드">
      <p className="card" id="dash-body">
        대시보드 본문
      </p>
      <div style={{ height: 2400 }} />
    </Page>
  )
}

/** 시험용 “목록”: 데이터를 받은 것처럼 300ms 뒤에 화면 이름과 표가 그려진다. */
function ListScreen() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 300)
    return () => window.clearTimeout(timer)
  }, [])
  if (!ready) return <p className="state">불러오는 중</p>
  const rows = Array.from({ length: 12 }, (_, index) => `B${String(index + 1).padStart(3, '0')}`)
  return (
    <Page title="목록">
      <div style={{ height: 500 }} />
      <div className="table-wrap table-cards">
        <table>
          <thead>
            <tr>
              <th>수거함</th>
              <th>구역</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((id) => (
              <tr key={id}>
                <td data-label="수거함">
                  <Link id={`link-${id}`} to={`/bins/${id}`}>
                    {id}
                  </Link>
                </td>
                <td data-label="구역">
                  <Link to="/zones/PZ005" className="cell-wrap">
                    운정1동 행정복지센터
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={1} size={12} total={36} to={(page) => `/bins?page=${page}`} />
      <dl className="facts">
        <dt>구역</dt>
        <dd>
          <Link id="dd-zone" to="/zones/PZ005">
            운정1동 행정복지센터 PZ005
          </Link>
        </dd>
      </dl>
      <div style={{ height: 1600 }} />
    </Page>
  )
}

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

const mode = location.hash.slice(1)
const router = createMemoryRouter(
  [
    {
      element: <Root />,
      children: [
        {
          element: <Layout />,
          children: [
            { path: '/dashboard', element: <DashboardScreen />, handle: { menu: 'DASHBOARD' } satisfies RouteHandle },
            { path: '/bins', element: <ListScreen />, handle: { menu: 'BINS' } satisfies RouteHandle },
            { path: '/admin/members', element: <Page title="회원 관리">관리자 본문</Page>, handle: { menu: 'MEMBERS', area: 'ADMIN' } satisfies RouteHandle },
          ],
        },
      ],
    },
  ],
  { initialEntries: ['/dashboard'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const rect = (element: Element | null) => {
  const box = element!.getBoundingClientRect()
  return { top: Math.round(box.top), bottom: Math.round(box.bottom), width: Math.round(box.width), height: Math.round(box.height) }
}
const shown = (element: Element | null) => element !== null && getComputedStyle(element).display !== 'none' && element.getBoundingClientRect().height > 0
const active = () => {
  const element = document.activeElement as HTMLElement | null
  if (!element || element === document.body) return 'body'
  return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${element.className ? `.${String(element.className).split(' ')[0]}` : ''}:${(element.textContent ?? '').trim().slice(0, 12)}`
}
const toggle = () => $<HTMLButtonElement>('.menu-toggle')!
const menuOpen = () => shown($('.menu-row'))
const press = (key: string, target: EventTarget = document.activeElement ?? document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
const pointer = (target: Element) => target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
/** 위에 붙어 가리는 부분의 아래 끝 */
const coverBottom = () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) || 0

/** 화면 이름으로 포커스가 왔는지 */
const titleFocused = (name: string) => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === name

/** 본문 바로가기: 평소에는 화면 밖, 포커스를 받으면 보이고, 누르면 본문으로 포커스(주소의 # 뒤는 그대로) */
async function skipLink() {
  const skip = $<HTMLAnchorElement>('.skip-link')!
  const first = document.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')
  const hidden = rect(skip)
  skip.focus()
  await sleep(50)
  const focused = { ...rect(skip), focus: skip.matches(':focus') }
  skip.click()
  await sleep(50)
  return {
    first: first === skip,
    text: skip.textContent,
    hiddenBottom: hidden.bottom,
    focused,
    after: active(),
    hash: location.hash,
    mainTabIndex: $('main')!.getAttribute('tabindex'),
  }
}

/** Tab으로 간 곳이 띠 뒤에 가려지지 않는지: 링크를 띠 아래 끝보다 조금 위(띠 뒤)에 둔 뒤 포커스한다. */
async function focusUnderBar(id: string) {
  const link = document.getElementById(id)!
  // 메뉴를 접은 뒤라면 가리는 높이가 띠의 붙는 부분과 같아질 때까지 기다린다.
  const stuck = () => ($('.topbar')!.getBoundingClientRect().height > 0 && getComputedStyle($('.topbar')!).display !== 'contents' ? $('.topbar')! : $('.topbar-main')!)
  await waitUntil(() => Math.abs(coverBottom() - stuck().getBoundingClientRect().height) <= 1, 3_000)
  const cover = coverBottom()
  window.scrollTo({ top: link.getBoundingClientRect().top + window.scrollY - (cover - 20) })
  await sleep(50)
  const before = rect(link).top
  link.focus()
  await sleep(50)
  return { cover, before, after: rect(link).top, mainBottom: rect($('.topbar-main')).bottom, headerBottom: rect($('.topbar')).bottom }
}

async function runNarrow(out: Record<string, unknown>) {
  await waitFor(() => $('#dash-body') !== null, '대시보드가 그려지지 않음')
  await sleep(100)
  // 처음 연 화면은 포커스를 옮기지 않는다.
  out.initial = { active: active() }
  out.skip = await skipLink()
  ;(document.activeElement as HTMLElement | null)?.blur()
  window.scrollTo({ top: 0 })
  await sleep(50)

  // 맨 위: 첫 줄 아래에 둘째 줄(표시·계정)
  const top = {
    row: rect($('.topbar-row')),
    info: rect($('.topbar-info')),
    infoText: ($('.topbar-info')?.textContent ?? '').trim(),
    wideWhoShown: shown($('.who-wide')),
    narrowWhoShown: shown($('.who-narrow')),
    cover: coverBottom(),
  }
  // 굴린 뒤: 첫 줄은 위에 붙어 남고, 둘째 줄은 올라가 보이지 않는다.
  window.scrollTo({ top: 600 })
  // 굴림 알림(scroll)은 화면을 다시 그릴 때 오므로, Chrome이 바쁘면 늦는다. 같은 알림을 한 번 더 보내 기다리지 않게 한다.
  window.dispatchEvent(new Event('scroll'))
  await waitUntil(() => getComputedStyle($('.topbar-main')!).boxShadow !== 'none', 3_000)
  const scrolled = {
    scrollY: Math.round(window.scrollY),
    main: rect($('.topbar-main')),
    info: rect($('.topbar-info')),
    shadow: getComputedStyle($('.topbar-main')!).boxShadow,
    background: getComputedStyle($('.topbar-main')!).backgroundColor,
  }
  out.sticky = { top, scrolled }

  // ☰: 굴린 채로 펼치면 첫 줄 바로 아래에 펼쳐진다.
  toggle().click()
  await waitFor(menuOpen, '메뉴가 펼쳐지지 않음')
  const menuRow = $('.menu-row')!
  // 가리는 높이는 띠의 크기가 바뀐 뒤(ResizeObserver) 다시 잰다.
  await waitUntil(() => coverBottom() >= menuRow.getBoundingClientRect().bottom - 1, 3_000)
  out.open = {
    expanded: toggle().getAttribute('aria-expanded'),
    rowBottom: rect($('.topbar-row')).bottom,
    menu: rect(menuRow),
    cover: coverBottom(),
    links: [...menuRow.querySelectorAll('a')].map((one) => ({ text: one.textContent, ...rect(one) })),
  }
  // 메뉴 안(목록 칸)을 누르면 닫히지 않는다.
  pointer($('.menubar')!)
  await sleep(50)
  out.insidePress = menuOpen()
  // Esc: 닫고 ☰ 단추로 포커스
  ;($('.menubar a') as HTMLElement).focus()
  press('Escape')
  await waitUntil(() => !menuOpen(), 2_000)
  out.esc = { open: menuOpen(), active: active(), expanded: toggle().getAttribute('aria-expanded') }
  // 메뉴 목록 밖을 누르면 닫힌다.
  toggle().click()
  await waitFor(menuOpen, '메뉴가 다시 펼쳐지지 않음')
  pointer($('#dash-body')!)
  await waitUntil(() => !menuOpen(), 2_000)
  out.outsidePress = { open: menuOpen(), expanded: toggle().getAttribute('aria-expanded') }
  // 지금 화면의 메뉴를 골라도 닫힌다(경로가 같아도).
  toggle().click()
  await waitFor(menuOpen, '메뉴가 세 번째로 펼쳐지지 않음')
  ;[...menuRow.querySelectorAll<HTMLAnchorElement>('.menubar a')].find((one) => one.textContent === '대시보드')!.click()
  await waitUntil(() => !menuOpen(), 2_000)
  out.sameMenu = { open: menuOpen(), path: router.state.location.pathname }

  // 다른 메뉴를 고르면 닫히고 화면을 옮겨, 늦게 그려지는 화면 이름으로 포커스가 온다.
  toggle().click()
  await waitFor(menuOpen, '메뉴가 네 번째로 펼쳐지지 않음')
  const binsLink = [...menuRow.querySelectorAll<HTMLAnchorElement>('.menubar a')].find((one) => one.textContent === '목록·상세')!
  binsLink.focus()
  binsLink.click()
  await waitFor(() => titleFocused('목록'), '목록의 화면 이름으로 포커스가 오지 않음')
  const h1 = $('main h1')!
  out.moved = { open: menuOpen(), path: router.state.location.pathname, active: active(), tabIndex: h1.getAttribute('tabindex'), outline: getComputedStyle(h1).outlineStyle }

  // 누르는 곳 44×44px(글자 크기는 그대로)
  const sizes = (selector: string) => [...document.querySelectorAll(selector)].map((one) => ({ ...rect(one), font: getComputedStyle(one).fontSize }))
  toggle().click()
  await waitFor(menuOpen, '크기를 잴 메뉴가 펼쳐지지 않음')
  out.targets = {
    toggle: rect(toggle()),
    menu: sizes('.menubar a'),
    switches: sizes('.switch-menu a'),
    idLink: { ...rect($('#link-B001')), font: getComputedStyle($('#link-B001')!).fontSize, cellFont: getComputedStyle($('#link-B001')!.closest('td')!).fontSize },
    zoneLink: rect($('td a.cell-wrap')),
    ddLink: rect($('#dd-zone')),
    pager: sizes('.pager a'),
  }
  press('Escape', toggle())
  await waitUntil(() => !menuOpen(), 2_000)

  // `?` 뒤만 바뀌면 포커스를 옮기지 않는다(쪽 이동 링크에 둔 채).
  const next = $<HTMLAnchorElement>('.pager a')!
  next.focus()
  await router.navigate('/bins?page=2')
  await sleep(400)
  out.queryOnly = { search: router.state.location.search, active: active() }

  // Tab으로 간 링크가 위에 붙은 첫 줄 뒤에 가려지지 않는다.
  out.tab = await focusUnderBar('link-B008')
}

async function runWide(out: Record<string, unknown>) {
  await waitFor(() => $('#dash-body') !== null, '대시보드가 그려지지 않음')
  await sleep(100)
  out.initial = { active: active() }
  out.skip = await skipLink()
  out.sticky = {
    position: getComputedStyle($('.topbar')!).position,
    toggleShown: shown(toggle()),
    infoShown: shown($('.topbar-info')),
    wideWhoShown: shown($('.who-wide')),
    header: rect($('.topbar')),
    cover: coverBottom(),
  }
  // 가로 메뉴의 “목록·상세”로 옮기면 화면 이름으로 포커스
  const binsLink = [...document.querySelectorAll<HTMLAnchorElement>('.menubar a')].find((one) => one.textContent === '목록·상세')!
  binsLink.focus()
  binsLink.click()
  await waitFor(() => titleFocused('목록'), '목록의 화면 이름으로 포커스가 오지 않음')
  out.moved = { path: router.state.location.pathname, active: active() }
  // 관리자 화면으로 옮겨도(화면 틀을 새로 그림) 화면 이름으로
  const adminLink = [...document.querySelectorAll<HTMLAnchorElement>('.switch-top a')].find((one) => one.textContent === '관리자 화면')!
  adminLink.focus()
  adminLink.click()
  await waitFor(() => titleFocused('회원 관리'), '회원 관리의 화면 이름으로 포커스가 오지 않음')
  out.admin = { path: router.state.location.pathname, active: active() }
  await router.navigate(-1)
  await waitFor(() => titleFocused('목록'), '뒤로 가기 뒤 목록의 화면 이름으로 포커스가 오지 않음')
  out.tab = await focusUnderBar('link-B008')
}

async function run() {
  const out: Record<string, unknown> = { width: innerWidth, mode }
  try {
    if (mode === 'wide') await runWide(out)
    else await runNarrow(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
