// 화면 QA 재확인 고침(지적 1·O1·O2) 확인용 화면(tools/measure-qa3.mjs가 vite로 묶어 헤드리스 Chrome의 iframe에서 연다). 시험 명령은 아님.
// #trend-<이름>: 실제 Trend 차트에 값을 넣어 그리고, 옆 점 값 글자끼리 겹치는지·기준선과 겹치는지 잰다.
// #ui: 실제 CSS로 꺼진 글자 단추(.link:disabled)와 줄 제목 칸(th scope=row)이 있는 표의 마지막 줄 선을 잰다.
// 재는 함수는 window.__measure()다.
import { createRoot } from 'react-dom/client'
import type { TrendData } from '../src/api/dashboard.ts'
import { segmentCrossesBox } from '../src/lib/dashboard.ts'
import { Trend } from '../src/pages/dashboard/TrendCard.tsx'

const scene = location.hash.slice(1)

/** 고객 자료처럼 기준선 바로 밑 값이 이어지는 경우들(기준 80) */
const CASES: Record<string, (string | null)[]> = {
  // 지적 1의 예: 75.00이 이어짐
  'trend-7575': ['60', '75', '75', '75', '75', '60', null, '75', '75'],
  // 기준선 바로 위·아래가 섞임
  'trend-mix': ['78', '78', '82', '76', '76', '50', '75', '70'],
  // 재확인 화면-4: 수거함 상세 B108, 2026-11-29(캡처 8-30). 값이 크게 오르내림. 기준은 75
  'trend-b108': [null, '54.91', null, null, '45.96', '20.09', null, '37.07', '57.79', '14.86', null, '98.45'],
}
/** 장면마다 경보 기준 */
const THRESHOLD: Record<string, string> = { 'trend-b108': '75.00' }

function trend(values: (string | null)[]): TrendData {
  return {
    result_state: 'OK',
    period: { start: '2026-11-30 00:00:00', end: '2026-11-30 12:00:00' },
    uploaded_at: '2026-12-01 09:00:00',
    bin: { bin_id: 'B003', bin_name: '재기용 수거함' },
    threshold_pct: THRESHOLD[scene] ?? '80.00',
    points: values.map((value, hour) => ({
      hour_start: `2026-11-30 ${String(hour).padStart(2, '0')}:00:00`,
      measurement_count: value === null ? 0 : 1,
      over_count: 0,
      avg_fill_pct: value,
    })),
  }
}

function Ui() {
  return (
    <main className="main">
      <div className="buttons">
        <button type="button" className="btn btn-main" disabled>
          저장
        </button>
        <button type="button" className="link" id="off" disabled>
          되돌리기
        </button>
        <button type="button" className="link" id="on">
          되돌리기
        </button>
      </div>
      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th scope="col">메뉴</th>
              <th scope="col">일반 사용자</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">대시보드</th>
              <td>보기</td>
            </tr>
            <tr id="last">
              <th scope="row">수거 작업 대기 목록</th>
              <td>–</td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>
  )
}

const values = CASES[scene]
createRoot(document.getElementById('root')!).render(
  values ? <main className="main"><section className="card trend"><Trend data={trend(values)} period="2026-11-30 00:00:00" canOpen={false} /></section></main> : <Ui />,
)

const r = (v: number) => Math.round(v * 10) / 10

function measure(): Record<string, unknown> {
  if (values) {
    const labels = [...document.querySelectorAll('text.chart-value')].map((el) => {
      const b = el.getBoundingClientRect()
      return { text: el.textContent, left: b.left, right: b.right, top: b.top, bottom: b.bottom }
    })
    const line = document.querySelector('.recharts-reference-line line') ?? document.querySelector('.recharts-reference-line-line')
    const lb = line?.getBoundingClientRect()
    const lineY = lb ? (lb.top + lb.bottom) / 2 : null
    // 옆 점 글자끼리 겹친 넓이(가로·세로 모두 겹칠 때)
    const pairs = labels.slice(1).map((label, at) => {
      const before = labels[at]!
      const w = Math.min(label.right, before.right) - Math.max(label.left, before.left)
      const h = Math.min(label.bottom, before.bottom) - Math.max(label.top, before.top)
      return w > 0 && h > 0 ? `${before.text}/${label.text} 겹침 ${r(w)}x${r(h)}` : null
    })
    // 꺾은선(빈 시간에서 끊긴 조각마다 M으로 시작)의 선분이 값 글자 상자를 지나가는지(재확인 화면-4)
    const svg = document.querySelector('.chart svg')!.getBoundingClientRect()
    const segments: [number, number, number, number][] = []
    for (const path of document.querySelectorAll('.recharts-line-curve')) {
      for (const piece of (path.getAttribute('d') ?? '').split('M').filter(Boolean)) {
        const xy = piece.split('L').map((pair) => pair.split(',').map(Number) as [number, number])
        for (let at = 1; at < xy.length; at += 1) segments.push([xy[at - 1]![0] + svg.left, xy[at - 1]![1] + svg.top, xy[at]![0] + svg.left, xy[at]![1] + svg.top])
      }
    }
    const crossed = labels.filter((l) => segments.some(([x1, y1, x2, y2]) => segmentCrossesBox(x1, y1, x2, y2, l))).map((l) => l.text)
    return {
      scene,
      segments: segments.length,
      segmentOverlaps: crossed,
      chartWidth: r(document.querySelector('.chart')!.getBoundingClientRect().width),
      lineY: lineY === null ? null : r(lineY),
      labels: labels.map((l) => `${l.text} y${r(l.top)}~${r(l.bottom)}${lineY !== null && lineY >= l.top && lineY <= l.bottom ? ' 선과 겹침' : ''}`),
      neighbourOverlaps: pairs.filter((p) => p !== null),
      lineOverlaps: labels.filter((l) => lineY !== null && lineY >= l.top && lineY <= l.bottom).length,
    }
  }
  const style = (selector: string, names: string[]) => {
    const el = document.querySelector(selector)!
    const cs = getComputedStyle(el)
    return Object.fromEntries(names.map((name) => [name, cs.getPropertyValue(name)]))
  }
  const look = ['color', 'text-decoration-line', 'cursor']
  return {
    scene,
    linkOff: style('#off', look),
    linkOn: style('#on', look),
    btnOff: style('.btn-main', look),
    lastRowTh: style('#last th', ['border-bottom-width', 'border-bottom-style']),
    lastRowTd: style('#last td', ['border-bottom-width', 'border-bottom-style']),
    firstRowTh: style('tbody tr:first-child th', ['border-bottom-width', 'border-bottom-style']),
  }
}

;(window as unknown as { __measure: typeof measure }).__measure = measure
