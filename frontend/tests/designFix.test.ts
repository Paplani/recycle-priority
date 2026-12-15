// 오류점검·디자인점검 고침의 화면 시험(설계 5.2절 화면 틀·5.3절 화면마다, 2026-12-08 새 디자인 2).
//   오류점검 R-4: 회원·조치 요청 상세를 없는 id 주소로 열면 목록으로 옮기고 알림, 목록을 다시 부름.
//   오류점검 R-6: 구역 목록을 받지 못하면 구역 칸을 끔.
//   디자인점검 D-1(601px 이상): 목록 표의 상태 배지가 떠 있는 챗봇 단추와 겹치지 않음, 표는 옆으로 밀리지 않음(1024·1280).
//   D-2: 같은 열의 시각이 줄마다 같게 꺾임(줄 높이가 모두 같음). D-3: 1024에서 “순서” 칸이 260px 이하(한 줄을 다 차지하지 않음).
//   D-4: 확인창의 실행 단추는 짙은 알약(btn-main), 머무는 단추는 btn. D-6: 390의 로그아웃·계정·목록으로·확인창 단추 44px 이상.
//   D-7: 메뉴 이름 칸이 열 너비만큼. D-8: 챗봇 “자주 묻는 질문”을 편 뒤 390은 11개가 대부분 보이고, 1280은 인사말이 잘리지 않음.
//   D-9: 내 점검 요청의 “조회”가 고르기 칸과 같은 줄. D-10: 상세 화면 이름표–값의 값 시작 x와 줄 간격이 같고 수거함 상세 상태는 알약.
//   D-12: 목록의 숫자 열은 오른쪽 맞춤. D-14: 사유 501자면 글자 수만 경고색.
// 화면은 tests/helpers/designFixPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
// 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [이름, 너비, 높이, 할 일]
const frames: [string, number, number, string][] = [
  ['list1280', 1280, 900, 'list'],
  ['list1024', 1024, 900, 'list'],
  ['zonesFail', 1280, 900, 'listZonesFail'],
  ['chat390', 390, 844, 'chat'],
  ['chat1280', 1280, 800, 'chat'],
  ['bin1280', 1280, 900, 'bin'],
  ['bin390', 390, 844, 'bin'],
  ['member1280', 1280, 900, 'member'],
  ['member390', 390, 844, 'member'],
  ['inspection1280', 1280, 900, 'inspection'],
  ['member404', 1280, 900, 'member404'],
  ['inspection404', 1280, 900, 'inspection404'],
  ['menus1280', 1280, 900, 'menus'],
  ['requests1280', 1280, 900, 'requests'],
]
let page: Promise<Record<string, Record<string, any>>> | undefined
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
const pageOut = () => (page ??= runPage())

/** 화면을 묶어 dir에 page.html·page.js로 쓴다. */
async function bundlePage(dir: string) {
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
      rollupOptions: { input: join(root, 'tests/helpers/designFixPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'page.js'), entry.code)
  const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
  writeFileSync(
    join(dir, 'page.html'),
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
  )
}

async function runPage(): Promise<Record<string, Record<string, any>>> {
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'design-fix-test')
  rmSync(dir, { recursive: true, force: true })
  try {
    await bundlePage(dir)
    const script = `
      const frames = ${JSON.stringify(frames)}
      const outs = {}
      const next = (index) => {
        if (index >= frames.length) return document.body.setAttribute('data-out', JSON.stringify(outs))
        const [name, width, height, mode] = frames[index]
        const frame = document.createElement('iframe')
        frame.src = 'page.html#' + mode
        frame.style.cssText = 'width:' + width + 'px;height:' + height + 'px;border:0;display:block'
        document.body.appendChild(frame)
        const tick = () => {
          const out = frame.contentDocument?.body?.getAttribute('data-out')
          if (out) {
            outs[name] = JSON.parse(out)
            frame.remove()
            next(index + 1)
          } else setTimeout(tick, 200)
        }
        frame.addEventListener('load', () => setTimeout(tick, 300))
      }
      window.addEventListener('load', () => next(0))`
    const file = join(dir, 'frames.html')
    writeFileSync(file, `<!doctype html><html><body style="margin:0"><script>${script}</script></body></html>`)
    const dom = execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--allow-file-access-from-files',
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 화면 14개가 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=200000',
        '--window-size=1400,1000',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 240_000, maxBuffer: 16 * 1024 * 1024 },
    )
    const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')) as Record<string, Record<string, any>>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const ok = (out: Record<string, Record<string, any>>, name: string) => {
  const one = out[name]
  assert.ok(one, `${name}: 결과 없음`)
  assert.equal(one.error, undefined, `${name}: ${JSON.stringify(one)}`)
  return one
}
const WARN = 'rgb(180, 83, 9)' // #B45309
const INK_TEXT = 'rgb(20, 83, 45)' // #14532D

if (process.env.DESIGN_FIX_DUMP) {
  test('잰 값 보기', { skip, timeout: 300_000 }, async () => {
    console.log(JSON.stringify(await pageOut(), null, 1))
  })
}

test('오류점검 R-4: 회원·조치 요청 상세를 없는 id 주소로 열면 목록으로 옮기고 알림, 목록은 다시 부름', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  const member = ok(out, 'member404').notFound
  assert.equal(member.path, '/admin/members', JSON.stringify(member))
  assert.equal(member.notice, '대상을 찾을 수 없습니다. 목록을 다시 불러옵니다', JSON.stringify(member))
  assert.ok(member.listCalls >= 1, JSON.stringify(member))
  const inspection = ok(out, 'inspection404').notFound
  assert.equal(inspection.path, '/admin/inspections', JSON.stringify(inspection))
  assert.equal(inspection.notice, '조치 요청을 찾을 수 없습니다.', JSON.stringify(inspection))
  assert.ok(inspection.listCalls >= 1, JSON.stringify(inspection))
})

test('오류점검 R-6: 구역 목록을 받지 못하면 목록의 구역 칸을 끔(“전체” 하나로 열어 두지 않음)', { skip, timeout: 300_000 }, async () => {
  const { zone } = ok(await pageOut(), 'zonesFail')
  assert.equal(zone.disabled, true, JSON.stringify(zone))
  // 구역 목록이 있으면 켜져 있다
  const { fields } = ok(await pageOut(), 'list1280')
  assert.ok(fields.some((field: any) => field.label === '구역'))
})

test('디자인점검 D-1·D-12: 1024·1280 목록 표는 옆으로 밀리지 않고, 상태 배지는 챗봇 단추 왼쪽, 숫자 열은 오른쪽 맞춤', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  for (const name of ['list1024', 'list1280']) {
    const { table, opener, numeric } = ok(out, name)
    const what = `${name}: ${JSON.stringify({ table, opener, numeric })}`
    assert.equal(table.scrollWidth, table.clientWidth, what)
    assert.ok(opener, what)
    assert.ok(table.right <= opener.left, what)
    assert.ok(table.markRight <= opener.left, what)
    assert.deepEqual(numeric.heads, ['적재율', '경보 기준', '넘은 폭(%p)'], what)
    assert.deepEqual(numeric.headAlign, ['right'], what)
    assert.deepEqual(numeric.cellAlign, ['right'], what)
    assert.equal(numeric.cells, 18, what)
  }
})

test('디자인점검 D-2·D-3: 같은 열의 시각이 줄마다 같게 꺾여 줄 높이가 모두 같고, 1024에서 “순서” 칸은 260px 이하', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  for (const name of ['list1024', 'list1280']) {
    const { table, fields } = ok(out, name)
    const what = `${name}: ${JSON.stringify({ table, fields })}`
    assert.ok(Math.max(...table.rowHeights) - Math.min(...table.rowHeights) < 0.5, what)
    const order = fields.find((field: any) => field.label === '순서')
    assert.ok(order, what)
    // 고치기 전: 1024에서 둘째 줄로 내려가 한 줄(892px)을 다 차지함
    assert.ok(order.width <= 260, what)
  }
})

test('디자인점검 D-4·D-6: 확인창의 실행 단추는 짙은 알약, 머무는 단추는 보통 알약. 390에서 두 단추와 로그아웃·계정·목록으로가 44px 이상', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  for (const name of ['member1280', 'member390']) {
    const { dialog } = ok(out, name)
    const what = `${name}: ${JSON.stringify(dialog)}`
    assert.equal(dialog.length, 2, what)
    const [stay, leave] = dialog
    assert.equal(stay.className, 'btn', what)
    assert.equal(leave.className, 'btn btn-main', what)
    assert.equal(leave.text, '끄기', what)
    assert.equal(leave.radius, stay.radius, what)
    assert.notEqual(leave.background, stay.background, what)
    if (name === 'member390') for (const button of dialog) assert.ok(button.height >= 44 && button.width >= 44, what)
  }
  const { touch } = ok(out, 'bin390')
  const what = JSON.stringify(touch)
  for (const key of ['logout', 'account', 'back']) assert.ok(touch[key] && touch[key].height >= 44 && touch[key].width >= 44, `${key}: ${what}`)
})

test('디자인점검 D-7: 메뉴 관리의 이름 칸은 열 너비만큼이고 긴 이름이 칸 안에서 잘리지 않음', { skip, timeout: 300_000 }, async () => {
  const { names } = ok(await pageOut(), 'menus1280')
  const what = JSON.stringify(names)
  assert.equal(names.length, 3, what)
  for (const one of names) {
    assert.ok(Math.abs(one.width - one.cell) <= 1, what)
    assert.ok(one.scrollWidth <= one.clientWidth, what)
  }
})

test('디자인점검 D-8: 챗봇 “자주 묻는 질문”을 펴면 390(전체 화면)은 질문 11개가 대부분 보이고, 1280(380×600 창)은 인사말이 잘리지 않음', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  const narrow = ok(out, 'chat390').chat
  const said = JSON.stringify(narrow)
  // 고치기 전: 질문 칸 280px에 7개, 위 대화 칸은 인사말 아래가 약 240px 빔. 지금은 11개가 다 보이고 빈 곳은 절반쯤(844px 높이에서 약 120px)
  assert.ok(narrow.whole === 11, said)
  assert.ok(narrow.lines.bottom - narrow.greeting.bottom <= 140, said)
  assert.ok(narrow.greeting.bottom <= narrow.lines.bottom, said)
  const wide = ok(out, 'chat1280').chat
  const what = JSON.stringify(wide)
  assert.equal(wide.window.width, 380, what)
  // 인사말이 대화 칸 안에 다 보이고 굴리지 않아도 됨
  assert.equal(wide.linesScroll.scrollTop, 0, what)
  assert.ok(wide.greeting.top >= wide.lines.top && wide.greeting.bottom <= wide.lines.bottom, what)
  // 질문 11개도 굴리지 않고 다 보임(실제 앱 점검 낮음 L-5 그대로)
  assert.equal(wide.whole, 11, what)
  assert.ok(wide.panelScroll.scrollHeight <= wide.panelScroll.clientHeight, what)
})

test('디자인점검 D-9: 내 점검 요청의 “조회”는 고르기 칸과 같은 줄', { skip, timeout: 300_000 }, async () => {
  const { requests } = ok(await pageOut(), 'requests1280')
  const what = JSON.stringify(requests)
  assert.equal(requests.submit.bottom, requests.select.bottom, what)
  assert.ok(requests.submit.left > requests.select.right, what)
})

test('디자인점검 D-10: 수거함·회원·조치 요청 상세의 이름표–값은 값 시작 x와 줄 간격이 같고, 수거함 상세 상태는 표와 같은 알약', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  const lefts: number[] = []
  for (const name of ['bin1280', 'member1280', 'inspection1280']) {
    const { facts } = ok(out, name)
    const what = `${name}: ${JSON.stringify(facts)}`
    assert.equal(facts.ddLeft.length, 1, what)
    lefts.push(facts.ddLeft[0])
    // 값이 한 줄인 줄끼리의 줄 간격은 같다(고치기 전: 수거함 상세 “유형” 줄만 33px, 다른 줄 28~29px). 화면 위치의 소수 반올림만 허용.
    const single = facts.pitch.filter((one: any) => one.single).map((one: any) => one.pitch)
    assert.ok(single.length >= 4, what)
    assert.ok(Math.max(...single) - Math.min(...single) < 0.5, what)
  }
  // 세 화면의 이름표 열 너비가 같아 값 시작 자리가 같다(고치기 전: 1280에서 x 142·155·171)
  const widths = ['bin1280', 'member1280', 'inspection1280'].map((name) => ok(out, name).facts.dtWidth)
  assert.equal(new Set(widths).size, 1, JSON.stringify({ widths, lefts }))
  assert.equal(new Set(lefts).size, 1, JSON.stringify({ widths, lefts }))
  const { mark } = ok(out, 'bin1280')
  assert.equal(mark.radius, '999px', JSON.stringify(mark))
  assert.notEqual(mark.background, 'rgba(0, 0, 0, 0)', JSON.stringify(mark))
  assert.match(mark.text, /^[▲●?] (초과|정상|미확인)$/, JSON.stringify(mark))
})

test('디자인점검 D-14: 수거함 상세 사유 501자면 글자 수만 경고색·굵게, 500자는 그대로', { skip, timeout: 300_000 }, async () => {
  const { reason } = ok(await pageOut(), 'bin1280')
  const what = JSON.stringify(reason)
  assert.equal(reason.at500, false, what)
  assert.ok(reason.over, what)
  assert.equal(reason.over.color, WARN, what)
  assert.equal(reason.over.weight, '700', what)
  assert.ok(reason.over.text.includes('501'), what)
  assert.notEqual(reason.over.color, INK_TEXT)
})
