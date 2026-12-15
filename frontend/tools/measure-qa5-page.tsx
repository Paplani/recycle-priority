// 화면 QA 재확인2 P1 확인용 화면(tools/measure-qa5.mjs가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다). 시험 명령은 아님.
// 실제 Layout(사용자 화면) 안의 실제 수거함 상세를 그리고, 수거함을 하나씩 바꿔 가며 시간대 차트의 값 글자가
// 꺾은선 선분·경보 기준선·다른 값 글자·점과 겹치는지 잰다. 값은 measure-qa5.mjs가 실제 결과 CSV
// (docs/syncbox/<날짜>/bin_hourly.csv, bin_latest.csv)에서 읽어 window.__BINS로 넣는다. 서버는 부르지 않는다.
// 다 재면 document.body의 data-out에 JSON을 쓴다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Me } from '../src/api/types.ts'
import { Layout } from '../src/auth/Layout.tsx'
import { queryClient } from '../src/lib/queryClient.ts'
import { BinDetailPage } from '../src/pages/BinDetailPage.tsx'

interface MeasureBin {
  bin_id: string
  bin_name: string
  zone_id: string
  zone_name: string
  threshold_pct: string
  period: { start: string; end: string }
  points: { hour_start: string; measurement_count: number; over_count: number; avg_fill_pct: string | null }[]
}

const BINS = (window as unknown as { __BINS: MeasureBin[] }).__BINS
const U = '2026-12-01 09:00:00'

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
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE'] },
    { code: 'CHATBOT', name: '챗봇', path: null, area: 'USER', in_nav: false, actions: ['ACCESS', 'READ'] },
  ],
  first_path: '/dashboard',
}
queryClient.setQueryData(['me'], user)
for (const bin of BINS) {
  queryClient.setQueryData(['bins', 'detail', bin.bin_id, bin.period.start], {
    result_state: 'OK',
    period: bin.period,
    uploaded_at: U,
    rank: 1,
    bin_id: bin.bin_id,
    bin_name: bin.bin_name,
    zone_id: bin.zone_id,
    zone_name: bin.zone_name,
    bin_type: '종이팩',
    fill_pct: null,
    threshold_pct: bin.threshold_pct,
    over_by: null,
    measured_at: null,
    days_ago: null,
    last_collected_at: null,
    state: 'NORMAL',
    points: bin.points,
    is_latest_period: true,
    my_request: null,
  })
}

const q = (value: string) => encodeURIComponent(value)
const path = (bin: MeasureBin) => `/bins/${bin.bin_id}?period=${q(bin.period.start)}`
const router = createMemoryRouter(
  [{ element: <Layout />, children: [{ path: '/bins/:id', handle: { menu: 'BINS' }, element: <BinDetailPage /> }] }],
  { initialEntries: [path(BINS[0]!)] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

type Point = [number, number]
interface Rect {
  l: number
  r: number
  t: number
  b: number
}

/** 선분이 상자(inset만큼 안으로 줄인)를 지나는지. 화면 QA 9묶음(chart9.js)의 재는 법과 같다. */
function segHitsRect(a: Point, b: Point, box: Rect, inset: number): boolean {
  const l = box.l + inset
  const r = box.r - inset
  const t = box.t + inset
  const bt = box.b - inset
  let t0 = 0
  let t1 = 1
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const ps = [-dx, dx, -dy, dy]
  const qs = [a[0] - l, r - a[0], a[1] - t, bt - a[1]]
  for (let i = 0; i < 4; i += 1) {
    const p = ps[i]!
    const qq = qs[i]!
    if (p === 0) {
      if (qq < 0) return false
    } else {
      const u = qq / p
      if (p < 0) {
        if (u > t1) return false
        if (u > t0) t0 = u
      } else {
        if (u < t0) return false
        if (u < t1) t1 = u
      }
    }
  }
  return true
}

function measureChart() {
  const section = [...document.querySelectorAll('h2')].find((h) => h.textContent?.trim() === '시간대별 평균 적재율')
  const root = section?.closest('section') ?? document
  const svg = (root.querySelector('.chart svg.recharts-surface') ?? document.querySelector('.chart svg')) as SVGSVGElement | null
  if (!svg) return { err: 'no svg' }
  const toScreen = (el: SVGGraphicsElement, x: number, y: number): Point => {
    const m = el.getScreenCTM()!
    const p = svg.createSVGPoint()
    p.x = x
    p.y = y
    const s = p.matrixTransform(m)
    return [s.x, s.y]
  }
  const texts = [...svg.querySelectorAll('text.chart-value')].map((t) => {
    const r = t.getBoundingClientRect()
    // 그 글자의 점 가운데 y(화면). 원은 cy, 넘은 값의 삼각형은 d의 첫 점(cy-7)에서 구한다.
    const dot = t.parentElement?.querySelector<SVGGraphicsElement>('.dot')
    let dotY: number | null = null
    if (dot?.tagName === 'circle') dotY = toScreen(dot, Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy')))[1]
    else if (dot) {
      const [x, y] = (dot.getAttribute('d') ?? '').slice(1).split(/[ ,l]/).map(Number)
      dotY = toScreen(dot, x!, y! + 7)[1]
    }
    return { s: t.textContent ?? '', l: r.left, r: r.right, t: r.top, b: r.bottom, dotY }
  })
  const segs: [Point, Point][] = []
  for (const p of svg.querySelectorAll<SVGPathElement>('.recharts-line-curve')) {
    const cmds = (p.getAttribute('d') ?? '').match(/[MLZ][^MLZ]*/g) ?? []
    let prev: Point | null = null
    for (const c of cmds) {
      if (c[0] === 'Z') {
        prev = null
        continue
      }
      const [x, y] = c.slice(1).split(/[ ,]+/).filter(Boolean).map(Number)
      const pt = toScreen(p, x!, y!)
      if (c[0] === 'L' && prev) segs.push([prev, pt])
      prev = pt
    }
  }
  const refs = [...svg.querySelectorAll<SVGLineElement>('line.recharts-reference-line-line')].map((ln): [Point, Point] => [
    toScreen(ln, Number(ln.getAttribute('x1')), Number(ln.getAttribute('y1'))),
    toScreen(ln, Number(ln.getAttribute('x2')), Number(ln.getAttribute('y2'))),
  ])
  const dots = [...svg.querySelectorAll('.dot')].map((d) => {
    const r = d.getBoundingClientRect()
    return { l: r.left, r: r.right, t: r.top, b: r.bottom }
  })
  // 가로축·세로축 눈금 글자(값 글자가 비켜 가며 닿으면 안 됨)
  const ticks = [...svg.querySelectorAll('.recharts-cartesian-axis-tick-value')].map((t) => {
    const r = t.getBoundingClientRect()
    return { l: r.left, r: r.right, t: r.top, b: r.bottom }
  })
  const frame = svg.getBoundingClientRect()
  const ov = (a: Rect, b: Rect) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0
  const out = { n: texts.length, line: [] as string[], lineT: [] as string[], ref: [] as string[], refT: [] as string[], pairs: [] as string[], dot: [] as string[], axis: [] as string[], outside: [] as string[], side: [] as string[], svgW: Math.round(svg.getBoundingClientRect().width) }
  for (const text of texts) {
    for (const [a, b] of segs) {
      if (segHitsRect(a, b, text, 0)) out.line.push(text.s)
      if (segHitsRect(a, b, text, 2)) out.lineT.push(text.s)
    }
    for (const [a, b] of refs) {
      if (segHitsRect(a, b, text, 0)) out.ref.push(text.s)
      if (segHitsRect(a, b, text, 2)) out.refT.push(text.s)
    }
    for (const dot of dots) if (ov(text, dot)) out.dot.push(text.s)
    for (const tick of ticks) if (ov(text, tick)) out.axis.push(text.s)
    if (text.l < frame.left || text.r > frame.right || text.t < frame.top || text.b > frame.bottom) out.outside.push(text.s)
    // 기준선 반대쪽(재확인2 화면-3): 글자 가운데가 점과 기준선의 다른 쪽. 점이 선 위에 딱 있으면 기준 이하로 본다.
    const refY = refs[0]?.[0][1]
    if (refY !== undefined && text.dotY !== null && text.dotY < refY !== (text.t + text.b) / 2 < refY) out.side.push(text.s)
  }
  for (let i = 0; i < texts.length; i += 1) {
    for (let j = i + 1; j < texts.length; j += 1) if (ov(texts[i]!, texts[j]!)) out.pairs.push(`${texts[i]!.s}/${texts[j]!.s}`)
  }
  // 값 글자의 흰 테두리(재확인2 P1): 칠 순서와 테두리 색
  const first = svg.querySelector('text.chart-value')
  const style = first ? getComputedStyle(first) : null
  return { ...out, halo: style ? `${style.getPropertyValue('paint-order')} ${style.getPropertyValue('stroke')} ${style.getPropertyValue('stroke-width')}` : null }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function run() {
  await wait(800)
  // #chat: 챗봇을 연 좁은 작업 칸(차트가 가장 좁아짐). 수거함을 바꿀 때마다 상세를 새로 그리므로 차트가 바뀐 폭으로 그려진다.
  if (location.hash === '#chat') {
    document.querySelector<HTMLButtonElement>('.chatbot-open')?.click()
    await wait(300)
  }
  const results: Record<string, unknown>[] = []
  for (const bin of BINS) {
    await router.navigate(path(bin))
    await wait(120)
    results.push({ bin: bin.bin_id, ...measureChart() })
  }
  document.body.setAttribute('data-out', JSON.stringify({ width: `${innerWidth}${location.hash === '#chat' ? ' 챗봇 열림' : ''}`, results }))
}
void run()
