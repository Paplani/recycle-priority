// 화면 QA 2차 고침(2026-12-06)에서 동작이 바뀐 곳의 시험.
// M-04(Q-178): 재조회가 서버 오류·연결 끊김으로 실패해 표가 남으면 제목 줄의 기간·올린 시각도 남는다.
// M-10(Q-187): 새로고침 실패 문구의 “(마지막 성공 시각)”은 지금 보이는 값을 받은 시각(제목 줄 “마지막 …”과 같음).
// M-32(Q-188): 11개째 저장의 409 “10개까지 저장할 수 있습니다”가 보이는 동안 단추 옆 같은 안내를 숨긴다.
// M-19: “대시보드 / 기간 비교” 탭 줄은 작업 칸 맨 위(제목 줄 위), 두 화면이 같은 자리.
// M-27: 경보 기준선이 값 글자를 지나가면 글자를 점의 반대쪽에 쓴다.
// 재확인 지적 1: 엇갈림은 앞 점 글자의 최종 자리를 보고 이어 가며, 뒤집으면 앞 점 글자와 겹칠 때는 뒤집지 않는다.
// 재확인 화면-4: 꺾은선 선분이 값 글자를 지나가지 않게(산은 위, 골은 아래). 피할 순서는 글자끼리 겹침 > 선분·기준선.
// 화면을 그리는 시험은 실제 조각을 vite로 묶어 헤드리스 Chrome에서 연다(chatbotKeys.test.ts와 같은 방법). Chrome이 없으면 건너뛴다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ApiError } from '../src/api/errors.ts'
import { labelBelow, labelSides, labelWidth, labelY, segmentCrossesBox } from '../src/lib/dashboard.ts'
import { PRESET_MAX, showsLimitHint } from '../src/lib/presets.ts'
import { refreshFailedAt, shownData } from '../src/lib/refresh.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const server = new ApiError(500, 'INTERNAL_ERROR', { message: '데이터를 불러오지 못했습니다', trace_id: 'x' })
const cut = new ApiError(0, 'NETWORK', { message: '서버에 연결할 수 없습니다' })
const forbidden = new ApiError(403, 'FORBIDDEN', { message: '권한이 없습니다' })
const limit = new ApiError(409, 'PRESET_LIMIT', { message: '10개까지 저장할 수 있습니다' })
const duplicate = new ApiError(409, 'PRESET_NAME_TAKEN', { message: '같은 이름이 있습니다' })

test('M-04: 재조회가 서버 오류·연결 끊김으로 실패하면 앞의 값이 보이는 값으로 남는다(QueryView와 같은 규칙)', () => {
  const old = { items: [1] }
  assert.equal(shownData({ data: old, error: null }), old)
  assert.equal(shownData({ data: old, error: server }), old)
  assert.equal(shownData({ data: old, error: cut }), old)
  // 그 밖의 실패는 값을 보이지 않는다(문구만).
  assert.equal(shownData({ data: old, error: forbidden }), undefined)
  // 처음 조회의 실패
  assert.equal(shownData({ data: undefined, error: server }), undefined)
  assert.equal(shownData({ data: undefined, error: null }), undefined)
})

test('M-10: 새로고침 실패 문구의 시각은 보이는 값을 받은 시각이다. 실패한 조회들의 가장 옛 시각이 아니다', () => {
  // Q-187 예: 15:03:25 앞 기간 값(기간 목록), 15:03:29 지금 값(본 조회)
  const periodsAt = Date.UTC(2026, 11, 6, 6, 3, 25)
  const mainAt = Date.UTC(2026, 11, 6, 6, 3, 29)
  assert.equal(refreshFailedAt(mainAt, [periodsAt, mainAt]), mainAt)
  assert.equal(refreshFailedAt(mainAt, [periodsAt]), mainAt)
  // 보이는 값이 아직 없으면 실패한 조회들의 가장 옛 시각
  assert.equal(refreshFailedAt(undefined, [mainAt, periodsAt]), periodsAt)
})

test('M-32: 10개 이상이면 단추 옆 안내를 보이되, 409 PRESET_LIMIT가 보이는 동안은 숨긴다', () => {
  assert.equal(PRESET_MAX, 10)
  assert.equal(showsLimitHint(undefined, null), false)
  assert.equal(showsLimitHint(9, null), false)
  assert.equal(showsLimitHint(10, null), true)
  assert.equal(showsLimitHint(11, null), true)
  assert.equal(showsLimitHint(10, limit), false)
  // 다른 오류는 안내를 숨기지 않는다.
  assert.equal(showsLimitHint(10, duplicate), true)
  assert.equal(showsLimitHint(10, cut), true)
  assert.equal(showsLimitHint(9, limit), false)
})

test('M-27: 기준선이 값 글자 자리를 지나가면 반대쪽에 쓴다', () => {
  // 점 y=100. 위 글자는 77~92, 아래 글자는 108~123에 걸친다고 본다.
  assert.equal(labelBelow(100, false, null, true), false)
  assert.equal(labelBelow(100, false, 88, true), true) // 75.00 위에 80% 선(약 12px 위): 아래로
  assert.equal(labelBelow(100, true, 115, true), false) // 아래 글자를 지나면 위로
  assert.equal(labelBelow(100, false, 60, true), false) // 멀면 그대로
  assert.equal(labelBelow(100, true, 140, true), true)
  assert.equal(labelBelow(100, false, 100, true), false) // 점을 지나는 선은 글자와 겹치지 않음
  assert.equal(labelBelow(100, false, 88, false), false) // 아래에 자리가 없으면 그대로
})

test('재확인 지적 1: 기준선 바로 밑 값이 이어져도 옆 글자를 같은 쪽에 쓰지 않는다', () => {
  // 차트 높이 300, 위 여백 26, 가로축 30 → 0~100%가 26~270px(1%당 2.44px). 75.00의 점 y는 87, 80% 선은 74.8.
  const y = (percent: number) => 26 + (100 - percent) * 2.44
  const spot = (percent: number | null) => ({ y: percent === null ? null : y(percent), roomBelow: percent !== null && percent >= 12 })
  const line80 = y(80)
  // 75.00, 75.00, 기준 80: 첫 글자는 선을 피해 아래로, 둘째는 아래로 뒤집으면 첫 글자와 겹치므로 위(선과 겹침)에 둔다.
  assert.deepEqual(labelSides([spot(75), spot(75)], line80), [true, false])
  assert.deepEqual(labelSides([spot(75), spot(75), spot(75), spot(75)], line80), [true, false, true, false])
  // 이어진 옆 글자끼리 같은 쪽·같은 높이가 아니다(겹치지 않음).
  for (const values of [[75, 75], [75, 75, 75], [50, 75, 75], [78, 78, 78]]) {
    const sides = labelSides(values.map(spot), line80)
    for (let at = 1; at < values.length; at += 1) {
      const gap = Math.abs(labelY(y(values[at]!), sides[at]!) - labelY(y(values[at - 1]!), sides[at - 1]!))
      assert.ok(gap >= 15, `${values.join(',')}의 ${at}번째 글자가 앞 글자와 ${gap}px`)
    }
  }
  // 앞 글자가 멀리 있으면(50 다음 75, 기준 70) 지금처럼 선을 피해 뒤집는다.
  assert.deepEqual(labelSides([spot(50), spot(75)], y(70)), [false, false])
  assert.equal(labelBelow(y(75), true, y(70), true), false)
  // 빈 시간 뒤에는 엇갈림이 처음부터: 기준선이 없으면 trendDots의 번갈아 쓰기와 같다.
  assert.deepEqual(labelSides([spot(50), spot(50), spot(50), spot(null), spot(50)], null), [false, true, false, false, false])
  // 바닥 가까운 점은 아래 자리가 없어 위에 쓴다.
  assert.deepEqual(labelSides([spot(50), spot(3)], null), [false, false])
})

test('재확인 화면-4: 값이 크게 오르내려도 꺾은선 선분이 값 글자를 지나가지 않게 쓴다', () => {
  // 수거함 상세 B108, 2026-11-29(캡처 8-30). 기준 75. 차트 높이 300 → 0~100%가 26~270px.
  const values = [null, 54.91, null, null, 45.96, 20.09, null, 37.07, 57.79, 14.86, null, 98.45]
  const y = (percent: number) => 26 + (100 - percent) * 2.44
  // 차트 너비 332(390 창)와 1206(1280 창): 점은 52px부터 (너비-32)px까지 고르게
  for (const chartWidth of [332, 1206]) {
    const step = (chartWidth - 32 - 52) / (values.length - 1)
    const spots = values.map((value, at) => ({
      y: value === null ? null : y(value),
      x: 52 + step * at,
      width: labelWidth(value === null ? '' : value.toFixed(2)),
      roomBelow: value !== null && value >= 12,
    }))
    const sides = labelSides(spots, y(75))
    // 07시 37.07(오르기 전)은 아래, 08시 57.79(산)는 위, 09시 14.86(골)은 아래
    assert.deepEqual([sides[7], sides[8], sides[9]], [true, false, true], `차트 ${chartWidth}px`)
    // 어느 글자 상자도 선분이 지나가지 않는다
    for (const [at, spot] of spots.entries()) {
      if (spot.y === null) continue
      const [from, to] = sides[at] ? [8, 23] : [-23, -8]
      const box = { left: spot.x - spot.width / 2, right: spot.x + spot.width / 2, top: spot.y + from, bottom: spot.y + to }
      for (let next = 1; next < spots.length; next += 1) {
        const [a, b] = [spots[next - 1]!, spots[next]!]
        if (a.y === null || b.y === null) continue
        assert.equal(segmentCrossesBox(a.x, a.y, b.x, b.y, box), false, `차트 ${chartWidth}px ${values[at]} 글자를 ${next - 1}→${next} 선분이 지남`)
      }
    }
  }
  // 선분 자르기: 지나감, 닿기만 함, 비켜 감
  const box = { left: 0, right: 10, top: 0, bottom: 10 }
  assert.equal(segmentCrossesBox(-5, 5, 15, 5, box), true)
  assert.equal(segmentCrossesBox(-5, -5, 0, 0, box), false)
  assert.equal(segmentCrossesBox(-5, 20, 15, 20, box), false)
  // x가 없으면 선분은 보지 않는다(앞 시험들과 같음). 앞 글자와의 겹침이 선과의 겹침보다 먼저: 60 다음 75, 기준 80
  const plain = (percent: number) => ({ y: y(percent), roomBelow: true })
  assert.deepEqual(labelSides([plain(60), plain(75)], y(80)), [false, false])
})

const hasChrome = existsSync(chrome)

async function runPage(): Promise<Record<string, unknown>> {
  const { build } = await import('vite')
  const result = await build({
    root,
    logLevel: 'silent',
    build: {
      write: false,
      emptyOutDir: false,
      modulePreload: false,
      minify: false,
      rollupOptions: { input: join(root, 'tests/helpers/screenQa2Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  const dir = join(root, 'node_modules', '.cache', 'screen-qa2-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    const file = join(dir, 'page.html')
    writeFileSync(file, `<!doctype html><html lang="ko"><head><meta charset="utf-8">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`)
    const dom = execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--allow-file-access-from-files',
        // 화면은 요소가 나타날 때까지 기다린다(처음 10초·재조회 뒤 5초까지). 그 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=30000',
        '--window-size=1280,900',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 },
    )
    const raw = /data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&')) as Record<string, unknown>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('화면: 탭 줄 자리(M-19), 10개 안내(M-32), 새로고침 실패 시각(M-10), 목록 제목 줄(M-04)', { skip: hasChrome ? false : 'Chrome 없음', timeout: 120_000 }, async () => {
  const steps = await runPage()
  assert.equal(steps.error, undefined)
  // M-19: 대시보드와 기간 비교 모두 탭 줄이 맨 위, 바로 아래가 제목 줄. 높이도 같다.
  assert.deepEqual(steps.dashTabs, { firstIsTabs: true, nextIsTitle: true, top: 0 })
  assert.deepEqual(steps.compareTabs, { firstIsTabs: true, nextIsTitle: true, top: 0 })
  // M-32: 저장 전에는 단추 옆 안내 한 번, 409 뒤에는 오류 문구 한 번(단추 옆 안내는 숨김). 저장 칸은 머무름.
  // Q-226: 10개면 단추가 꺼지고 안내는 “10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.”, 409도 같은 글.
  assert.deepEqual(steps.limitBefore, { count: 1, hint: '10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.', disabled: true })
  const after = steps.limitAfter as { count: number; alert: string | null; hint: string | null }
  assert.equal(after.count, 1)
  assert.ok(after.alert?.includes('10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.'), String(after.alert))
  assert.equal(after.hint, null)
  // M-10: 문구의 시각 = 제목 줄 “마지막 …” = 본 조회 값을 받은 시각(t2). 앞 기간 목록을 받은 시각(t1)이 아니다.
  const dash = steps.dashRefresh as { notice: string | null; caption: string | null }
  assert.ok(dash.notice?.includes(`새로고침하지 못했습니다. ${String(steps.t2)} 값입니다`), String(dash.notice))
  assert.ok(dash.caption?.includes(`(마지막 ${String(steps.t2)})`), String(dash.caption))
  assert.notEqual(steps.t1, steps.t2)
  // M-04: 목록 재조회가 끊겨도 표와 함께 제목 줄의 기간·올린 시각이 남고, 실패 문구가 보인다.
  const list = steps.listRefresh as { notice: string | null; caption: string | null; rows: number }
  assert.ok(list.notice?.includes(`새로고침하지 못했습니다. ${String(steps.t2)} 값입니다`), String(list.notice))
  assert.ok(list.caption?.includes('기간 2026-11-30 00:00:00 ~ 2026-12-01 00:00:00'), String(list.caption))
  assert.ok(list.caption?.includes('결과를 올린 시각 2026-12-01 09:00:00'), String(list.caption))
  assert.equal(list.rows, 1)
})
