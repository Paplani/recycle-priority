// 목록 화면 고침의 시험(설계 5.3절 목록, Q-195·Q-201, 사용자 입장 QA P-32).
//   Q-195: 결과 위 “지금 조건: …” 한 줄(조회해서 걸린 조건), 정렬이 수거 순서이고 오름차순일 때만 “수거 순서: …” 한 줄(대시보드와 같은 글).
//          “수거 권장”·“미확인” 단추는 걸린 상태 조건이 그것이면 aria-pressed와 고른 알약(검은 바탕 흰 글자, 안의 ▲도 흰 글자).
//          600px 이하에서 조회로 조건이 바뀌면 결과를 받은 뒤 결과 맨 위(“지금 조건” 줄)가 위에 붙은 띠(860px 이하는 첫 줄) 바로 아래로 온다.
//   Q-201: queued가 true인 줄은 “대기 목록에 담기” 단추 대신 “대기 중” 글자. 담은 뒤 목록을 다시 불러 “대기 중”이 보인다.
//   P-32: 구역 칸 최소 너비 셈. 실제 칸 너비는 tests/appCheckLow.test.ts가 Chrome에서 잰다.
// 화면 시험은 tests/helpers/listNowPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
// 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  nowConditionText,
  PRIORITY_RULE,
  quickFilter,
  quickPressed,
  readListFilter,
  sortsByPriority,
  zoneFieldMinWidth,
  zoneLabel,
} from '../src/lib/bins.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'
const P = '2026-11-30 00:00:00'
const filterOf = (search: string) => readListFilter(new URLSearchParams(search))

test('Q-195: “지금 조건” 줄은 걸린 조건을 짧게 보인다. 빈 조건은 전체, 검색어는 있을 때만, 구역은 이름 ID', () => {
  assert.equal(
    nowConditionText(filterOf(`period=${P}`)),
    `지금 조건: 시작 시각 ${P} · 구역 전체 · 유형 전체 · 상태 전체 · 정렬 수거 순서 오름차순`,
  )
  assert.equal(
    nowConditionText(filterOf(`period=${P}&q=%20B00%20&zone=PZ005&type=종이팩&state=OVER&sort=fill_pct&order=desc`), '운정1동 행정복지센터'),
    `지금 조건: 시작 시각 ${P} · 검색 “B00” · 구역 운정1동 행정복지센터 PZ005 · 유형 종이팩 · 상태 초과 · 정렬 적재율 내림차순`,
  )
  // 이름을 모르는 구역, 목록에 없는 값은 받은 그대로
  assert.equal(nowConditionText(filterOf(`period=${P}&zone=PZ999&state=X`)).includes('구역 PZ999 · 유형 전체 · 상태 X'), true)
})

test('Q-195: 수거 순서 줄은 정렬이 수거 순서(처음 값 포함)이고 오름차순(처음 값 포함)일 때만', () => {
  assert.equal(PRIORITY_RULE, '초과가 잦은 구역 먼저, 그 안에서 기준을 많이 넘은 순')
  assert.equal(sortsByPriority({ sort: '', order: '' }), true)
  assert.equal(sortsByPriority({ sort: 'priority', order: 'asc' }), true)
  assert.equal(sortsByPriority({ sort: 'priority', order: 'desc' }), false)
  assert.equal(sortsByPriority({ sort: '', order: 'desc' }), false)
  assert.equal(sortsByPriority({ sort: 'fill_pct', order: 'asc' }), false)
})

test('Q-195: “수거 권장”·“미확인” 단추는 걸린 상태 조건이 그것일 때 켜진다', () => {
  const all = filterOf(`period=${P}`)
  assert.equal(quickPressed(all, 'OVER'), false)
  assert.equal(quickPressed(all, 'UNKNOWN'), false)
  const over = quickFilter(all, 'OVER')
  assert.equal(quickPressed(over, 'OVER'), true)
  assert.equal(quickPressed(over, 'UNKNOWN'), false)
  // 상태 칸에서 “정상”을 골라 조회하면 둘 다 꺼진다.
  assert.equal(quickPressed({ ...over, state: 'NORMAL' }, 'OVER'), false)
})

test('사용자 입장 QA P-32: 구역 칸 최소 너비는 고른 “이름 ID” 글자 폭에 칸 여백을 더하고, 줄보다 넓어지지 않는다', () => {
  const zones = [{ zone_id: 'PZ005', zone_name: '운정1동 행정복지센터' }]
  assert.equal(zoneLabel('PZ005', zones), '운정1동 행정복지센터 PZ005')
  assert.equal(zoneLabel('PZ999', zones), 'PZ999')
  assert.equal(zoneLabel('', zones), '')
  // 한글 9자 9em + 빈칸 2개 0.6em + 숫자·영문 6자 3.72em = 13.32em
  assert.equal(zoneFieldMinWidth('운정1동 행정복지센터 PZ005'), 'min(calc(13.32em + 48px), 100%)')
  assert.equal(zoneFieldMinWidth(''), undefined)
})

// [이름, 너비, 높이, 할 일]
const frames: [string, number, number, string][] = [
  ['wide', 1280, 900, 'wide'],
  ['narrow', 390, 844, 'narrow'],
]
let page: Promise<Record<string, Record<string, any>>> | undefined
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
const pageOut = () => (page ??= runPage())

async function runPage(): Promise<Record<string, Record<string, any>>> {
  const { build } = await import('vite')
  const result = await build({
    root,
    logLevel: 'silent',
    build: {
      write: false,
      emptyOutDir: false,
      modulePreload: false,
      minify: false,
      assetsInlineLimit: 1_000_000,
      rollupOptions: { input: join(root, 'tests/helpers/listNowPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'list-now-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    const iframes = frames
      .map(([name, width, height, mode]) => `<iframe id="${name}" src="page.html#${mode}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>`)
      .join('')
    const names = JSON.stringify(frames.map(([name]) => name))
    const script = `
      const tick = () => {
        const outs = ${names}.map((name) => [name, document.getElementById(name).contentDocument?.body?.getAttribute('data-out')])
        if (outs.every(([, out]) => out)) document.body.setAttribute('data-out', JSON.stringify(Object.fromEntries(outs.map(([name, out]) => [name, JSON.parse(out)]))))
        else setTimeout(tick, 200)
      }
      window.addEventListener('load', () => setTimeout(tick, 500))`
    const file = join(dir, 'frames.html')
    writeFileSync(file, `<!doctype html><html><body style="margin:0">${iframes}<script>${script}</script></body></html>`)
    const dom = execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--allow-file-access-from-files',
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 그 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=60000',
        '--window-size=1400,1000',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
    )
    const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')) as Record<string, Record<string, any>>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const INK = 'rgb(38, 38, 38)' // --ink #262626
const WHITE = 'rgb(255, 255, 255)'
const WARN = 'rgb(180, 83, 9)' // --warn #B45309

test('Q-195·Q-201: 목록 화면의 “지금 조건” 줄, 수거 순서 줄, 켜진 단추, “대기 중”(1280px)', { skip, timeout: 180_000 }, async () => {
  const wide = (await pageOut()).wide!
  assert.equal(wide.error, undefined, JSON.stringify(wide))

  // 처음: 구역만 걸림. 수거 순서 오름차순이라 순서 줄이 있다. 두 단추 모두 꺼짐(흰 알약, ▲은 경고색).
  assert.equal(wide.first.now, `지금 조건: 시작 시각 ${P} · 구역 운정1동 행정복지센터 PZ005 · 유형 전체 · 상태 전체 · 정렬 수거 순서 오름차순`)
  assert.equal(wide.first.rule, true)
  assert.equal(wide.first.over.pressed, 'false')
  assert.equal(wide.first.unknown.pressed, 'false')
  assert.equal(wide.first.over.mark, WARN)
  assert.notEqual(wide.first.over.background, INK)

  // “수거 권장”: 그 단추만 켜지고 검은 바탕 흰 글자, ▲도 흰 글자. 대기 중인 B002는 단추 대신 “대기 중” 글자.
  assert.ok(wide.over.now.includes('상태 초과'), wide.over.now)
  assert.equal(wide.over.rule, true)
  assert.deepEqual(wide.over.over, { pressed: 'true', background: INK, color: WHITE, mark: WHITE })
  assert.equal(wide.over.unknown.pressed, 'false')
  assert.deepEqual(wide.over.cells, { B001: '단추:대기 목록에 담기', B002: '글자:대기 중' })

  // B001을 담으면 목록을 다시 불러 B001도 “대기 중”
  assert.equal(wide.added.posted, 1, JSON.stringify(wide.added))
  assert.deepEqual(wide.added.cells, { B001: '글자:대기 중', B002: '글자:대기 중' })

  // 내림차순: 순서 줄이 없다(“초과가 잦은 구역 먼저”가 맞지 않음). 상태는 그대로 초과라 “수거 권장”은 켜져 있다.
  assert.ok(wide.desc.now.endsWith('정렬 수거 순서 내림차순'), wide.desc.now)
  assert.equal(wide.desc.rule, false)
  assert.equal(wide.desc.over, 'true')

  // “미확인”: 그 단추만 켜진다. “미확인”은 수거 순서 오름차순으로 다시 본다(quickFilter).
  assert.ok(wide.unknown.now.includes('상태 미확인'), wide.unknown.now)
  assert.equal(wide.unknown.rule, true)
  assert.equal(wide.unknown.over, 'false')
  assert.equal(wide.unknown.unknown.pressed, 'true')
  assert.equal(wide.unknown.unknown.background, INK)
  assert.equal(wide.unknown.unknown.color, WHITE)
})

test('Q-195·Q-198: 600px 이하에서 조회하면 결과를 받은 뒤 “지금 조건” 줄이 위에 붙은 띠의 첫 줄 바로 아래로 온다(390px)', { skip, timeout: 180_000 }, async () => {
  const narrow = (await pageOut()).narrow!
  assert.equal(narrow.error, undefined, JSON.stringify(narrow))
  const { before, after } = narrow.narrow
  // 조회 전에는 “조회” 단추 근처에 있어 결과 줄이 화면 아래쪽이다.
  assert.ok(before.nowTop > after.bar + 100, JSON.stringify(narrow.narrow))
  // 조회 뒤: 페이지 맨 위로 가지 않고 결과 맨 위가 위에 붙은 첫 줄 바로 아래(8px 띄움). 첫 줄에 가려지지 않는다.
  assert.ok(after.bar > 40 && after.bar < 80, JSON.stringify(narrow.narrow))
  assert.ok(after.scrollY > 0, JSON.stringify(narrow.narrow))
  assert.ok(Math.abs(after.nowTop - after.bar - 8) <= 2, JSON.stringify(narrow.narrow))
})
