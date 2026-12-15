// 화면 QA 재확인2 고침(2026-12-06)에서 동작이 바뀐 곳의 시험.
// P1: 실제 결과 CSV(11-28·11-29·11-30·11-30 갱신)의 수거함 전부에서 시간대 차트 값 글자가 다른 글자·꺾은선 선분·기준선·점과
//     겹치지 않고 차트 안에 있다. 재확인2 화면-3: 기준선 가까운 점의 글자는 점과 같은 쪽(기준 이하는 선 아래, 넘으면 선 위).
// 2026-12-08 새 디자인 2(설계 5.2·5.3절)로 틀이 바뀌어, 없어진 규칙을 기대하던 시험은 새 설계의 같은 뜻으로 바꿨다.
// P2(작업 칸 600px 이하면 차트 한 열) → 창 1080px 이하면 대시보드 차트 두 개를 위아래로(1081px은 나란히).
// P3(“대기 목록에 / 담기” 두 줄, 1024~1059px 칸 여백 4px) → “대기 목록에”는 어느 너비에서도 꺾지 않고, 칸 여백은 1279px 이하 6px.
//   1024px 창에서 목록 표가 옆으로 움직이지 않는지(NFR-12·Q-175)는 tests/listFit.test.ts가 실제 표로 잰다.
// 화면-5(한 열 화면에서 챗봇 칸이 화면 안으로 올라옴) → 600px 이하에서는 챗봇 창이 전체 화면이고 질문 목록·질문 칸·답이 보인다.
//   넓은 화면에서는 380×600 떠 있는 창이고 본문을 밀지 않는다.
// 화면-6: 전환 칸의 고른 칸은 두 화면 모두 흰 바탕에 본문 글자, 고르지 않은 칸은 두 화면이 다른 회색. 가로 메뉴 줄의 고른 메뉴는
//   사용자 화면 검은 알약에 흰 글자, 관리자 화면 흰 알약에 #14532D 글자(M-12). 포커스 테두리는 바탕과 다른 색.
// 화면-7: 권한 탭 단추 줄의 “바꾼 칸 N개” 글이 단추와 세로 가운데.
// 화면을 그리는 시험은 tests/helpers/screenQa5Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { labelPlaces, labelWidth } from '../src/lib/dashboard.ts'
import { chartY, checkDay, csvBins } from './helpers/labelLayout.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const DAYS = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-11-30갱신']
// 수거함 상세 시간대 차트 폭(px). 지난 틀(왼쪽 메뉴)에서 잰 폭: 챗봇을 연 900 창 258, 390 창 332, 1024 창 742, 1280 창 986, 1440 창 1146.
// 새 틀(2026-12-08 새 디자인 2, tools/measure-qa5.mjs로 잼): 390 창 326, 900 창 800, 1024 창 924, 1280·1440 창 1140.
const CHART_WIDTHS = [258, 326, 332, 742, 800, 924, 986, 1140, 1146]

test('재확인2 P1·화면-3: 실제 CSV 수거함 전부에서 값 글자가 겹치지 않고 차트 안에 있으며 기준선의 점과 같은 쪽에 있다', () => {
  for (const day of DAYS) {
    for (const width of CHART_WIDTHS) {
      const found = checkDay(day, width)
      const where = `${day} 차트 ${width}px`
      assert.ok(found.labels > 0, where)
      assert.deepEqual(found.texts, [], `${where} 글자끼리`)
      assert.deepEqual(found.segments, [], `${where} 꺾은선 선분`)
      assert.deepEqual(found.dots, [], `${where} 다른 점`)
      assert.deepEqual(found.outside, [], `${where} 차트 밖`)
      assert.deepEqual(found.side, [], `${where} 기준선 반대쪽`)
      // 기준선(굵기 1.5px)이 글자 상자에 닿거나 지나감(상자 위아래 1px 넉넉히). 11-28 B018 65.78(기준 75)만 좁은 차트에서
      // 위 글자 상자 맨 위에 0.5px 닿는다: 아래는 19.42로 내려가는 선분, 왼쪽은 세로축 글자, 오른쪽은 다음 글자라 피할 자리가 없다.
      const known = day === '2026-11-28' && width <= 332 ? ['B018 65.78'] : []
      assert.deepEqual(found.line, known, `${where} 기준선`)
    }
  }
  // 11-29 값 글자 수(9묶음 측정과 같은 306개)
  assert.equal(checkDay('2026-11-29', 986).labels, 306)
})

/** 수거함 하나의 값 글자 자리: “값:A”(점 위) “값:B”(점 아래) “값:S”(점 옆), 비켜 쓰면 +·- */
function places(day: string, id: string, width: number): string[] {
  const bin = csvBins(day).find((one) => one.id === id)!
  const step = (width - 84) / (bin.values.length - 1)
  const spots = bin.values.map((value, at) => ({
    y: value === null ? null : chartY(Number(value)),
    x: 52 + step * at,
    width: labelWidth(value ?? ''),
    roomBelow: value !== null && Number(value) >= 12,
  }))
  const result = labelPlaces(spots, chartY(bin.threshold), { left: 38, right: width - 2, bottom: chartY(0) })
  return bin.values.flatMap((value, at) => {
    if (value === null) return []
    const place = result[at]!
    const mark = place.dy === 4 ? 'S' : place.below ? 'B' : 'A'
    return [`${value}:${mark}${place.dx > 0 ? '+' : place.dx < 0 ? '-' : ''}`]
  })
}

test('재확인2 화면-3: 기준선 바로 밑 값의 글자는 선 아래, 바로 위 값의 글자는 선 위', () => {
  for (const width of [332, 986]) {
    // 11-29. 기준 85인 B011 82.39, B040 84.38과 기준 90인 B061 87.48: 고치기 전에는 글자가 선 위였다.
    assert.ok(places('2026-11-29', 'B011', width).includes('82.39:B'), `${width}`)
    assert.ok(places('2026-11-29', 'B040', width).some((one) => one.startsWith('84.38:B')), `${width}`)
    assert.ok(places('2026-11-29', 'B061', width).includes('87.48:B'), `${width}`)
    // 캡처 9-01_10·17의 B093 71.66(기준 75)은 선 아래, B017 84.55(기준 80)는 선 위
    assert.ok(places('2026-11-29', 'B093', width).some((one) => one.startsWith('71.66:B')), `${width}`)
    assert.ok(places('2026-11-29', 'B017', width).some((one) => one.startsWith('84.55:A')), `${width}`)
    // 11-30 B002 80.00은 기준 80과 같아 넘지 않은 값: 선 아래
    assert.ok(places('2026-11-30', 'B002', width).some((one) => one.startsWith('80.00:B')), `${width}`)
  }
  // 점 x를 모를 때(위·아래 가운데 자리만): 기준 80, 79.00은 위에 쓰면 선 위로 읽히므로 아래, 81.00은 위
  const y = chartY
  const plain = (percent: number) => ({ y: y(percent), roomBelow: true })
  assert.deepEqual(labelPlaces([plain(79)], y(80)).map((one) => one.below), [true])
  assert.deepEqual(labelPlaces([plain(81)], y(80)).map((one) => one.below), [false])
  // 기준선이 없으면 쪽 규칙은 보지 않는다(처음 점은 위)
  assert.deepEqual(labelPlaces([plain(79)], null).map((one) => one.below), [false])
})

const hasChrome = existsSync(chrome)
let page: Promise<Record<string, Record<string, unknown>>> | undefined
// [이름, 너비, 높이, 할 일:기다릴 ms]. 포커스를 보는 iframe은 1초씩 띄어 차례로 잰다(포커스는 창마다 하나).
const frames: [string, number, number, string][] = [
  ['narrow', 390, 844, 'chat:300'],
  ['wide', 1280, 800, 'chat:1300'],
  ['style1280', 1280, 700, 'style:2300'],
  ['style1081', 1081, 700, 'style:2600'],
  ['style1080', 1080, 700, 'style:2900'],
  ['style1024', 1024, 700, 'style:3200'],
]
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
const pageOut = () => (page ??= runPage())

async function runPage(): Promise<Record<string, Record<string, unknown>>> {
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
      rollupOptions: { input: join(root, 'tests/helpers/screenQa5Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  const dir = join(root, 'node_modules', '.cache', 'screen-qa5-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(iframe마다 처음 10초·챗봇 단계마다 5초까지). 그 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=40000',
        '--window-size=1400,1000',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
    )
    const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')) as Record<string, Record<string, unknown>>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

type Box = { top: number; bottom: number; height: number; left: number; right: number; width: number } | null

test('새 디자인 2 화면-5: 390 화면에서 챗봇 창은 전체 화면이고, 질문 목록·질문 칸이 보이며 답을 받은 뒤에도 답과 질문 칸이 보인다', { skip: hasChrome ? false : 'Chrome 없음', timeout: 180_000 }, async () => {
  const out = await pageOut()
  const narrow = out.narrow!
  assert.equal(narrow.error, undefined, JSON.stringify(out))
  assert.equal(narrow.width, 390)
  const height = narrow.height as number
  const inView = (box: Box, name: string) => {
    assert.ok(box, `${name} 없음`)
    assert.ok(box.top >= 0 && box.bottom <= height && box.left >= 0 && box.right <= 390, `${name} ${JSON.stringify(box)} / 화면 390×${height}`)
  }
  const opened = narrow.opened as Record<string, Box | string | number>
  // 포커스는 창 제목
  assert.equal(opened.focus, 'chatbot-title')
  // 전체 화면(600px 이하): 창이 화면을 꼭 채운다. 화면을 밀어 올리지 않는다.
  const panel = opened.panel as Box
  assert.deepEqual(panel && { top: panel.top, left: panel.left, width: panel.width, height: panel.height }, { top: 0, left: 0, width: 390, height })
  assert.equal(opened.scrollY, 0)
  inView(opened.title as Box, '창 제목')
  inView(opened.faqToggle as Box, '“자주 묻는 질문” 단추')
  inView(opened.form as Box, '질문 칸')
  const faq = narrow.faq as Record<string, Box>
  inView(faq.questions!, '질문 목록의 마지막 질문')
  inView(faq.form!, '질문 목록을 편 뒤 질문 칸')
  const answered = narrow.answered as Record<string, Box | number>
  inView(answered.answer as Box, '답')
  inView(answered.form as Box, '답을 받은 뒤 질문 칸')
})

test('새 디자인 2 화면-5: 1280 화면에서 챗봇 창은 오른쪽 아래 380×600 떠 있는 창이고 본문을 밀지 않는다', { skip: hasChrome ? false : 'Chrome 없음', timeout: 180_000 }, async () => {
  const wide = (await pageOut()).wide!
  assert.equal(wide.error, undefined, JSON.stringify(wide))
  assert.equal(wide.width, 1280)
  const height = wide.height as number
  const before = wide.before as Record<string, Box>
  const opened = wide.opened as Record<string, Box | string | number>
  assert.equal(opened.focus, 'chatbot-title')
  assert.equal(opened.scrollY, 0)
  // 380×600 근처(창 높이 800에서 600), 오른쪽 아래
  const panel = opened.panel as Box
  assert.ok(panel, '창 없음')
  assert.ok(Math.abs(panel.width - 380) <= 2, JSON.stringify(panel))
  assert.ok(Math.abs(panel.height - 600) <= 2, JSON.stringify(panel))
  assert.ok(panel.right <= 1280 && panel.right >= 1280 - 40, JSON.stringify(panel))
  assert.ok(panel.top >= 0 && panel.bottom <= height, JSON.stringify(panel))
  // 본문을 밀지 않는다: 본문 자리와 폭이 열기 전과 같다
  assert.deepEqual(opened.main, before.main)
  // 둥근 단추는 창 아래에 그대로 보여 다시 눌러 닫을 수 있다
  const opener = opened.opener as Box
  assert.ok(opener && opener.top >= panel.bottom && opener.bottom <= height, JSON.stringify({ opener, panel }))
  const form = opened.form as Box
  assert.ok(form && form.bottom <= panel.bottom, JSON.stringify(form))
  const answered = wide.answered as Record<string, Box | number>
  assert.equal(answered.scrollY, 0)
  const answer = answered.answer as Box
  assert.ok(answer && answer.top >= panel.top && answer.bottom <= panel.bottom, JSON.stringify(answer))
})

type Cell = { current: boolean; background: string; color: string; outline: string }

const WHITE = 'rgb(255, 255, 255)'
const TEXT = 'rgb(20, 83, 45)' // #14532D

/** 포커스 테두리가 보이고 그 칸의 보이는 바탕과 다른 색 */
function outlineVisible(cells: Cell[], area: string) {
  for (const cell of cells) {
    assert.match(cell.outline, /^solid 2px /, `${area} ${JSON.stringify(cell)}`)
    assert.ok(!cell.outline.endsWith(cell.background), `${area} 포커스 테두리가 바탕과 같은 색: ${JSON.stringify(cell)}`)
  }
}

test('새 디자인 2 화면-6: 전환 칸의 고른 칸은 두 화면 모두 흰 바탕에 본문 글자, 고르지 않은 칸은 두 화면이 다른 회색', { skip: hasChrome ? false : 'Chrome 없음', timeout: 180_000 }, async () => {
  const style = (await pageOut()).style1280!
  assert.equal(style.error, undefined, JSON.stringify(style))
  for (const area of ['user', 'admin']) {
    const cells = style[area] as Cell[]
    assert.equal(cells.length, 2, area)
    const chosen = cells.find((cell) => cell.current)!
    assert.equal(chosen.background, WHITE, area)
    assert.equal(chosen.color, TEXT, area)
    outlineVisible(cells, area)
  }
  const userOther = (style.user as Cell[]).find((cell) => !cell.current)!
  const adminOther = (style.admin as Cell[]).find((cell) => !cell.current)!
  // 고르지 않은 칸: 사용자 화면은 옅은 회색 알약 위, 관리자 화면은 짙은 회색 알약 위(글자는 밝은 회색)
  assert.equal(userOther.background, 'rgb(230, 230, 230)') // #E6E6E6
  assert.equal(adminOther.background, 'rgb(58, 58, 58)') // #3A3A3A
  assert.notEqual(userOther.color, WHITE)
  assert.equal(adminOther.color, 'rgb(237, 237, 237)') // #EDEDED
})

test('새 디자인 2 M-12: 가로 메뉴 줄의 고른 메뉴는 사용자 화면 검은 알약에 흰 글자, 관리자 화면은 어두운 줄 위 흰 알약에 본문 글자', { skip: hasChrome ? false : 'Chrome 없음', timeout: 180_000 }, async () => {
  const style = (await pageOut()).style1280!
  const user = style.userMenu as Cell[]
  const admin = style.adminMenu as Cell[]
  const userChosen = user.find((cell) => cell.current)!
  assert.equal(userChosen.background, 'rgb(38, 38, 38)') // #262626
  assert.equal(userChosen.color, WHITE)
  const adminChosen = admin.find((cell) => cell.current)!
  assert.equal(adminChosen.background, WHITE)
  assert.equal(adminChosen.color, TEXT)
  const adminOther = admin.find((cell) => !cell.current)!
  assert.equal(adminOther.background, 'rgb(38, 38, 38)') // 메뉴 줄 바탕
  assert.equal(adminOther.color, 'rgb(237, 237, 237)')
  outlineVisible(user, 'user 메뉴')
  outlineVisible(admin, 'admin 메뉴')
})

test('재확인2 화면-7: 권한 탭 단추 줄의 안내 글이 단추와 세로 가운데', { skip: hasChrome ? false : 'Chrome 없음', timeout: 180_000 }, async () => {
  const row = (await pageOut()).style1280!.buttonsRow as Record<string, number>
  assert.ok(Math.abs(row.caption! - row.save!) <= 1, JSON.stringify(row))
  assert.ok(Math.abs(row.undo! - row.save!) <= 1, JSON.stringify(row))
})

test('새 디자인 2 차트·표 칸: 창 1080px 이하는 차트 한 열(1081px은 두 열), “대기 목록에”는 꺾지 않고 칸 여백은 1279px 이하 6px', { skip: hasChrome ? false : 'Chrome 없음', timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['style1280', 'style1081', 'style1080', 'style1024']) assert.equal(out[name]!.error, undefined, name)
  // 설계 5.3절 대시보드: 차트 2개 나란히, 1080px 이하는 위아래
  assert.equal(out.style1280!.charts, 2)
  assert.equal(out.style1081!.charts, 2)
  assert.equal(out.style1080!.charts, 1)
  assert.equal(out.style1024!.charts, 1)
  // “대기 목록에 / 담기”: 낱말 묶음 안에서 꺾지 않는다(화면 QA 재확인 화면-6)
  for (const name of ['style1024', 'style1080', 'style1081', 'style1280']) assert.equal((out[name]!.queue as Record<string, string>).nobr, 'nowrap', name)
  // 칸 여백: 1279px 이하 6px, 1280px 기본 10px
  for (const name of ['style1024', 'style1080', 'style1081']) assert.equal((out[name]!.queue as Record<string, string>).padding, '6px', name)
  assert.equal((out.style1280!.queue as Record<string, string>).padding, '10px')
})
