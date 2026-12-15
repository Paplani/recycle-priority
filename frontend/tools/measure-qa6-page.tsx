// 화면 QA 재확인2 P2 확인용 화면(tools/measure-qa6.mjs가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다). 시험 명령은 아님.
// 실제 Layout(사용자 화면, 챗봇 포함) 안의 실제 대시보드를 그리고, 챗봇을 열었을 때 차트 두 개의 배치(나란히·한 열),
// 시간대 차트 폭과 가로축 시각 글자 겹침, 수거함 고르기 칸이 고른 글을 다 보이는지, 구역 막대 이름이 차트 밖으로 잘리는지 잰다.
// 값은 measure-qa6.mjs가 실제 결과 CSV에서 만들어 window.__DASH로 넣는다. 서버는 부르지 않는다. 재는 함수는 window.__measure()다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { DashboardData, TrendData } from '../src/api/dashboard.ts'
import type { Me } from '../src/api/types.ts'
import { Layout } from '../src/auth/Layout.tsx'
import { queryClient } from '../src/lib/queryClient.ts'
import { DashboardPage } from '../src/pages/DashboardPage.tsx'

const DASH = (window as unknown as { __DASH: { main: DashboardData; trend: TrendData; periods: unknown[]; zones: unknown } }).__DASH
const P = DASH.main.period.start

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
window.fetch = (async () => {
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const user: Me = {
  user: { id: 1, login_id: 'measure', display_name: '홍길동', role: 'USER' },
  menus: [
    { code: 'DASHBOARD', name: '대시보드·기간 비교', path: '/dashboard', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
    { code: 'CHATBOT', name: '챗봇', path: null, area: 'USER', in_nav: false, actions: ['ACCESS', 'READ'] },
  ],
  first_path: '/dashboard',
}
queryClient.setQueryData(['me'], user)
queryClient.setQueryData(['dashboard', 'periods'], DASH.periods)
queryClient.setQueryData(['dashboard', 'zones', P], DASH.zones)
queryClient.setQueryData(['dashboard', 'main', P, ''], DASH.main)
queryClient.setQueryData(['dashboard', 'trend', P, DASH.main.default_bin_id], DASH.trend)
queryClient.setQueryData(['chatbot', 'questions'], [
  { id: 'MEANING_OVER', kind: 'MEANING', text: '초과는 무슨 뜻인가요?' },
  { id: 'NUMBER_OVER_COUNT', kind: 'NUMBER', text: '초과 건수는 몇 건인가요?' },
])

const router = createMemoryRouter(
  [
    {
      element: <Layout />,
      children: [
        { path: '/dashboard', handle: { menu: 'DASHBOARD' }, element: <DashboardPage /> },
        { path: '/blank', handle: { menu: 'DASHBOARD' }, element: <div /> },
      ],
    },
  ],
  { initialEntries: [`/dashboard?period=${encodeURIComponent(P)}`] },
)
// 챗봇을 연 뒤 대시보드를 새로 그린다. 헤드리스 Chrome에서는 칸 크기가 바뀐 것을 차트가 늦게 알아 옛 폭이 남는 때가 있다.
;(window as unknown as { __remount: () => Promise<void> }).__remount = async () => {
  await router.navigate('/blank')
  await router.navigate(`/dashboard?period=${encodeURIComponent(P)}`)
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const r = (v: number) => Math.round(v * 10) / 10

function measure(): Record<string, unknown> {
  const main = document.querySelector('.main')
  const cards = [...document.querySelectorAll('.charts > .card')]
  const lefts = new Set(cards.map((card) => Math.round(card.getBoundingClientRect().left)))
  const trend = document.querySelector('.charts .trend')
  const svg = trend?.querySelector('.chart svg')
  // 가로축 시각 글자: 이웃한 두 글자가 가로로 겹치는 쌍
  const ticks = trend ? [...trend.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((t) => t.getBoundingClientRect()) : []
  const tickPairs = ticks.slice(1).filter((tick, at) => tick.left < ticks[at]!.right).length
  // 수거함 고르기 칸: 고른 글(“B001 이름”)이 칸 안에 다 보이는지(글 폭 + 안쪽 여백·화살표 약 30px)
  const select = trend?.querySelector('select') as HTMLSelectElement | null
  let selectInfo: Record<string, unknown> | null = null
  if (select) {
    const canvas = document.createElement('canvas').getContext('2d')!
    const style = getComputedStyle(select)
    canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const text = select.selectedOptions[0]?.textContent ?? ''
    const need = canvas.measureText(text).width + 30
    const idText = text.split(' ')[0] ?? ''
    selectInfo = {
      width: r(select.getBoundingClientRect().width),
      text,
      needForAll: r(need),
      needForId: r(canvas.measureText(idText).width + 30),
      idFits: select.getBoundingClientRect().width >= canvas.measureText(idText).width + 30,
    }
  }
  // 구역 막대 이름이 차트 그림 밖으로 나가는지
  const zoneCard = cards.find((card) => card.querySelector('h2')?.textContent === '구역별 초과 건수')
  const zoneSvg = zoneCard?.querySelector('.chart svg')
  const zoneBox = zoneSvg?.getBoundingClientRect()
  const names = zoneSvg ? [...zoneSvg.querySelectorAll('text:not(.chart-value)')] : []
  const cut = zoneBox ? names.filter((name) => { const b = name.getBoundingClientRect(); return b.left < zoneBox.left - 0.5 || b.right > zoneBox.right + 0.5 }).map((name) => name.textContent) : []
  return {
    width: innerWidth,
    chat: document.querySelector('.chatbot-window') !== null,
    mainWidth: main ? r(main.getBoundingClientRect().width) : null,
    chartColumns: lefts.size,
    cardWidths: cards.map((card) => r(card.getBoundingClientRect().width)),
    trendSvgWidth: svg ? r(svg.getBoundingClientRect().width) : null,
    xTicks: ticks.length,
    xTickOverlapPairs: tickPairs,
    select: selectInfo,
    zoneNames: names.length,
    zoneNamesCut: cut,
    pageScroll: `${document.documentElement.scrollWidth}/${document.documentElement.clientWidth}`,
  }
}
;(window as unknown as { __measure: typeof measure }).__measure = measure
