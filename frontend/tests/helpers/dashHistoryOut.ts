// tests/helpers/dashHistoryPage.tsx가 적는 결과의 모양과, 결과를 꺼내며 하는 공통 확인.
import assert from 'node:assert/strict'

export interface KpiOut {
  big: string
  diff: string
  color: string
  sub: string[]
  faults: string[]
}
export interface DashOut {
  kpis: [KpiOut, KpiOut]
  marked: string[]
  markText: string[]
  barNames: number
  notes: string[]
  few: string[]
  order: string[]
  tag: { color: string; background: string; border: string } | null
  mark?: { fill: string; stroke: string; width: string }
  recommended: string[]
  chartFaults: string[]
}
export interface Out {
  error?: string
  missed: string[]
  /** 가로로 넘친 길이(px) */
  wide: number
  dash?: DashOut
  after?: DashOut
  alert?: string[]
  autoCalls?: string[]
  body?: string
  kpiCount?: number
  detail?: { head: string[]; tag: DashOut['tag']; body: string; faults: string[] }
}

/** 본문 글자색(#14532D). 경고색(#B45309)이 아니다. */
export const TEXT_COLOR = 'rgb(20, 83, 45)'

/** 그 이름의 결과. 오류·넘침·겹침이 없는지도 본다. */
export function take(outs: Record<string, Out>, name: string): Out {
  const one = outs[name]
  assert.ok(one, `${name}: 결과 없음`)
  assert.equal(one.error, undefined, `${name}: ${JSON.stringify(one)}`)
  assert.deepEqual(one.missed, [], `${name}: 흉내 서버가 답하지 못한 주소`)
  assert.ok(one.wide <= 0, `${name}: 가로로 ${one.wide}px 넘침`)
  for (const kpi of one.dash?.kpis ?? []) assert.deepEqual(kpi.faults, [], `${name}: KPI 카드 글이 겹치거나 넘침`)
  assert.deepEqual(one.dash?.chartFaults ?? [], [], `${name}: 구역 차트 글이 겹치거나 잘림`)
  assert.deepEqual(one.detail?.faults ?? [], [], `${name}: 구역 상세 머리 글이 겹치거나 넘침`)
  return one
}
