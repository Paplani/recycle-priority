// 사용자 입장 QA 2차 고침의 시험(설계 5.2절 화면 틀·5.3절 목록, Q-195·Q-198).
//   P-1(Q-198): 600px 이하 카드 안 단추(내 점검 요청의 “취소”)의 누르는 곳이 44×44px 이상.
//   P-2: 860px 이하에서 굴린 채 ☰를 열고 닫아도 본문의 보이는 자리가 그대로(펼친 메뉴는 첫 줄 아래에 겹쳐 뜸).
//        맨 위에서 열면 띠 두 줄(첫 줄과 둘째 줄) 아래에 펼친다(디자인점검 D-15). Esc·바깥 누름으로 닫힘, aria-expanded, 가리는 높이(--bar-h).
//   P-3: 860px 이하에서 펼친 메뉴와 붙은 첫 줄의 바탕이 흰색으로 차 있어 뒤의 본문 글이 비치지 않음. 860px 넘는 띠는 그대로.
//   질문 1(Q-195): 600px 이하 목록에서 같은 조건으로 다시 “조회”해도 결과를 받은 뒤 결과 맨 위(“지금 조건” 줄)로 굴림. 600px 넘으면 굴리지 않음.
// 화면 시험은 tests/helpers/userQaFPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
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
  ['narrow', 390, 844, 'narrow'],
  ['mid', 860, 900, 'mid'],
  ['wide', 1280, 800, 'wide'],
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
      rollupOptions: { input: join(root, 'tests/helpers/userQaFPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'user-qa-f-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    // 굴림·메뉴 열기를 보므로 화면을 하나씩 연다.
    const list = JSON.stringify(frames)
    const script = `
      const frames = ${list}
      const outs = {}
      const next = (index) => {
        if (index >= frames.length) return document.body.setAttribute('data-out', JSON.stringify(outs))
        const [name, width, height, mode] = frames[index]
        const frame = document.createElement('iframe')
        frame.id = name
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



const WHITE = 'rgb(255, 255, 255)'
const BAR_BG = 'rgba(255, 255, 255, 0.94)' // 띠의 바탕(닫혔을 때·860px 초과)
const CLEAR = 'rgba(0, 0, 0, 0)'
const ok = (out: Record<string, any>, name: string) => {
  const one = out[name]!
  assert.equal(one.error, undefined, `${name}: ${JSON.stringify(one)}`)
  return one
}

test('Q-198·사용자 입장 QA 2차 P-1: 600px 이하 카드 안 “취소” 단추의 누르는 곳이 44×44px 이상, 글자 크기는 그대로(390px)', { skip, timeout: 180_000 }, async () => {
  const { cancel } = ok(await pageOut(), 'narrow')
  assert.equal(cancel.card, 'grid', JSON.stringify(cancel))
  assert.ok(cancel.width >= 44 && cancel.height >= 44, JSON.stringify(cancel))
  // 글자 크기는 바꾸지 않음(고치기 전과 같은 12.5px)
  assert.equal(cancel.font, '12.5px')
})

test('사용자 입장 QA 2차 P-2: 860px 이하에서 굴린 채 ☰를 열고 닫아도 본문의 자리가 그대로, 메뉴는 첫 줄 아래에 겹쳐 뜸(390·860px)', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const [name, runs] of [['narrow', ['scrolledEsc', 'scrolledOutside']], ['mid', ['scrolledEsc']]] as const) {
    const one = ok(out, name)
    for (const run of runs) {
      const { before, open, closed } = one[run]
      const what = `${name} ${run}: ${JSON.stringify(one[run])}`
      assert.equal(before.scrollY, 900, what)
      // 열었을 때: 굴린 양·“지금 조건” 줄의 자리·문서 높이가 그대로
      assert.deepEqual([open.scrollY, open.nowTop, open.docH], [before.scrollY, before.nowTop, before.docH], what)
      assert.equal(open.over, true, what)
      assert.equal(open.expanded, 'true', what)
      // 메뉴는 붙은 첫 줄 바로 아래, 첫 줄의 높이는 그대로, 화면 안
      assert.equal(open.menu.top, open.rowBottom, what)
      assert.equal(open.mainBottom, open.rowBottom, what)
      assert.ok(open.menu.height > 100 && open.menu.bottom <= (name === 'narrow' ? 844 : 900), what)
      // 가리는 높이(--bar-h)에 펼친 메뉴도 든다. 닫으면 첫 줄 높이로 돌아온다.
      assert.equal(open.cover, open.menu.bottom, what)
      assert.equal(closed.cover, closed.mainHeight, what)
      // 닫은 뒤에도 그대로
      assert.deepEqual([closed.scrollY, closed.nowTop, closed.docH], [before.scrollY, before.nowTop, before.docH], what)
      assert.equal(closed.expanded, 'false', what)
    }
    // Esc로 닫으면 ☰로 포커스
    assert.equal(one.scrolledEsc.closed.active, 'menu-toggle')
  }
})

test('디자인점검 D-15·사용자 입장 QA 2차 P-2: 맨 위에서 열면 띠 두 줄(첫 줄과 둘째 줄) 아래에 펼치고, 닫으면 처음 자리(390·860px)', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['narrow', 'mid']) {
    const { before, open, closed } = ok(out, name).atTop
    const what = `${name}: ${JSON.stringify({ before, open, closed })}`
    assert.equal(before.scrollY, 0, what)
    assert.equal(open.over, false, what)
    assert.equal(open.expanded, 'true', what)
    // 둘째 줄은 첫 줄 바로 아래 그대로, 메뉴는 둘째 줄 바로 아래
    assert.equal(open.infoTop, open.rowBottom, what)
    assert.equal(open.menu.top, open.infoBottom, what)
    assert.ok(open.menu.height > 100, what)
    // 맨 위에서 펼친 메뉴는 본문과 함께 굴러가므로 가리는 높이(--bar-h)는 첫 줄만
    assert.equal(open.cover, open.mainHeight, what)
    // 본문은 메뉴 높이만큼 내려간다(지금 모양). 닫으면 돌아온다.
    assert.equal(open.nowTop - before.nowTop, open.menu.height, what)
    assert.deepEqual([closed.scrollY, closed.nowTop, closed.docH], [before.scrollY, before.nowTop, before.docH], what)
    assert.equal(closed.expanded, 'false', what)
  }
})

test('사용자 입장 QA 2차 P-3: 860px 이하에서 펼친 메뉴와 첫 줄의 바탕은 흰색으로 차 있고, 닫으면·860px 넘는 띠는 그대로(390·860·1280px)', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const [name, run] of [['narrow', 'scrolledEsc'], ['narrow', 'scrolledOutside'], ['mid', 'scrolledEsc']] as const) {
    const { open, closed } = ok(out, name)[run]
    const what = `${name} ${run}: ${JSON.stringify({ open, closed })}`
    assert.equal(open.mainBg, WHITE, what)
    assert.equal(open.menuBg, WHITE, what)
    // 메뉴 항목 자리를 누르면 메뉴 항목이 맞는다(본문 위에 떠 있음)
    assert.equal(open.hitInMenu, true, what)
    assert.equal(closed.closedBg, BAR_BG, what)
    assert.equal(closed.mainBg, BAR_BG, what)
  }
  const { bar } = ok(out, 'wide')
  assert.deepEqual(bar, { toggleShown: false, headerBg: BAR_BG, headerPosition: 'sticky', mainBg: CLEAR, menuBg: CLEAR, menuPosition: 'static' })
})

test('Q-195·사용자 입장 QA 2차 질문 1: 600px 이하 목록에서 같은 조건으로 다시 “조회”해도 결과를 받은 뒤 “지금 조건” 줄로 굴림, 600px 넘으면 그대로(390·860·1280px)', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  const narrow = ok(out, 'narrow').same
  const what = JSON.stringify(narrow)
  assert.equal(narrow.after.calls, narrow.before.calls + 1, what)
  assert.ok(narrow.before.nowTop > narrow.after.bar + 100, what)
  assert.ok(narrow.after.scrollY > narrow.before.scrollY, what)
  // 붙은 첫 줄 바로 아래(8px 띄움)
  assert.ok(Math.abs(narrow.after.nowTop - narrow.after.bar - 8) <= 2, what)
  for (const name of ['mid', 'wide']) {
    const { before, after } = ok(out, name).same
    const said = `${name}: ${JSON.stringify({ before, after })}`
    assert.equal(after.calls, before.calls + 1, said)
    assert.deepEqual([after.scrollY, after.nowTop], [before.scrollY, before.nowTop], said)
  }
})
