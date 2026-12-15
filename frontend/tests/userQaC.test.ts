// 사용자 입장 QA 뒤 화면 고침 셋째 묶음의 시험(설계 5.2절 화면 틀, Q-197·Q-198, 사용자 입장 QA P-37).
//   Q-198: 860px 이하에서 굴리면 위쪽 띠의 첫 줄(로고·로그아웃·☰)만 위에 붙어 남고 둘째 줄(표시·계정)은 함께 올라간다.
//          ☰로 펼친 메뉴는 첫 줄 아래로 펼치고, Esc(닫고 ☰로 포커스)·메뉴 목록 밖 누름·메뉴 고르기로 닫힌다. ☰에 aria-expanded.
//          600px 이하에서 수거함 ID·구역 링크, 쪽 이동, ☰, 메뉴 항목은 누르는 곳이 44×44px 이상(글자 크기는 그대로).
//   Q-197·P-37: 맨 처음 Tab에 보이는 “본문 바로가기”(누르면 본문으로 포커스). 경로가 바뀌면 화면 이름(h1, tabIndex=-1)으로 포커스.
//          처음 연 화면과 `?` 뒤만 바뀐 것은 옮기지 않는다. Tab으로 간 곳이 위에 붙은 띠 뒤에 가려지지 않는다(860px 초과·이하).
// 화면 시험은 tests/helpers/userQaCPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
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
  ['wide', 1280, 800, 'wide'],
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
      rollupOptions: { input: join(root, 'tests/helpers/userQaCPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'user-qa-c-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    // 포커스를 시험하므로 화면을 하나씩 연다(함께 열면 다른 화면이 포커스를 가져가 이 화면의 포커스가 풀린다).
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


const MAIN = 'main#main.main:'

test('Q-197·P-37: 맨 처음 Tab에 보이는 “본문 바로가기”. 누르면 본문으로 포커스, 주소의 # 뒤는 그대로(1280·390px)', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['wide', 'narrow']) {
    const one = out[name]!
    assert.equal(one.error, undefined, `${name}: ${JSON.stringify(one)}`)
    const s = one.skip
    assert.equal(s.first, true, `${name}: 화면 틀에서 Tab이 처음 가는 곳이 아님`)
    assert.equal(s.text, '본문 바로가기')
    // 평소에는 화면 밖, 포커스를 받으면 화면 위쪽에 보인다.
    assert.ok(s.hiddenBottom <= 0, `${name}: ${JSON.stringify(s)}`)
    assert.equal(s.focused.focus, true)
    assert.ok(s.focused.top >= 0 && s.focused.height >= 40, `${name}: ${JSON.stringify(s)}`)
    assert.ok(String(s.after).startsWith(MAIN), `${name}: ${s.after}`)
    assert.equal(s.mainTabIndex, '-1')
    assert.equal(s.hash, `#${name}`)
  }
})

test('Q-197: 경로가 바뀌면 화면 이름(h1, tabIndex=-1)으로 포커스. 처음 연 화면·`?` 뒤만 바뀐 것은 옮기지 않음', { skip, timeout: 180_000 }, async () => {
  const { wide, narrow } = await pageOut()
  assert.equal(wide!.error, undefined, JSON.stringify(wide))
  assert.equal(narrow!.error, undefined, JSON.stringify(narrow))
  // 처음 연 화면
  assert.equal(wide!.initial.active, 'body')
  assert.equal(narrow!.initial.active, 'body')
  // 메뉴로 옮김: 화면 이름이 데이터를 받은 뒤(300ms 늦게) 그려져도 그리로 온다. 테두리는 긋지 않는다.
  assert.deepEqual(wide!.moved, { path: '/bins', active: 'h1:목록' })
  assert.deepEqual(narrow!.moved, { open: false, path: '/bins', active: 'h1:목록', tabIndex: '-1', outline: 'none' })
  // 사용자 화면 → 관리자 화면(화면 틀을 새로 그림), 뒤로 가기도 같다(뒤로 가기는 wide.tab까지 가야 통과).
  assert.deepEqual(wide!.admin, { path: '/admin/members', active: 'h1:회원 관리' })
  assert.ok(wide!.tab, JSON.stringify(wide))
  // `?` 뒤만 바뀜: 쪽 이동 링크에 그대로
  assert.deepEqual(narrow!.queryOnly, { search: '?page=2', active: 'a:다음' })
})

test('Q-198: 860px 이하에서 굴리면 첫 줄만 위에 붙고 둘째 줄은 올라간다. 띠 바탕은 그대로(390px)', { skip, timeout: 180_000 }, async () => {
  const narrow = (await pageOut()).narrow!
  assert.equal(narrow.error, undefined, JSON.stringify(narrow))
  const { top, scrolled } = narrow.sticky
  // 맨 위: 첫 줄 바로 아래 둘째 줄(표시·계정). 표시·계정은 둘째 줄 것만 보인다.
  assert.equal(top.row.top, 0)
  assert.equal(top.info.top, top.row.bottom)
  assert.ok(top.infoText.startsWith('교육용 가상 데이터시험 관리자'), top.infoText)
  assert.equal(top.wideWhoShown, false)
  assert.equal(top.narrowWhoShown, true)
  assert.equal(top.cover, top.row.height)
  // 600px 굴린 뒤: 첫 줄은 위에 그대로, 둘째 줄은 화면 위로 사라짐. 바탕은 띠와 같은 흰색(0.94), 아래에 띠와 같은 옅은 선.
  assert.equal(scrolled.scrollY, 600)
  assert.equal(scrolled.main.top, 0)
  assert.equal(scrolled.main.height, top.row.height)
  assert.ok(scrolled.info.bottom <= 0, JSON.stringify(scrolled))
  assert.equal(scrolled.background, 'rgba(255, 255, 255, 0.94)')
  assert.equal(scrolled.shadow, 'rgba(0, 0, 0, 0.06) 0px 1px 0px 0px')
})

test('Q-198: ☰ 메뉴는 첫 줄 아래로 펼치고 Esc(☰로 포커스)·목록 밖 누름·메뉴 고르기로 닫힘, aria-expanded(390px)', { skip, timeout: 180_000 }, async () => {
  const narrow = (await pageOut()).narrow!
  assert.equal(narrow.error, undefined, JSON.stringify(narrow))
  // 굴린 채로 펼침: 첫 줄 바로 아래, 화면 안. 가리는 높이에 메뉴도 든다.
  assert.equal(narrow.open.expanded, 'true')
  assert.equal(narrow.open.menu.top, narrow.open.rowBottom)
  assert.ok(narrow.open.menu.bottom <= 844, JSON.stringify(narrow.open))
  assert.ok(narrow.open.cover >= narrow.open.menu.bottom, JSON.stringify(narrow.open))
  assert.deepEqual(
    narrow.open.links.map((one: { text: string }) => one.text),
    ['사용자 화면', '관리자 화면', '대시보드', '목록·상세'],
  )
  // 메뉴 안을 누르면 그대로
  assert.equal(narrow.insidePress, true)
  // Esc: 닫히고 ☰로 포커스
  assert.deepEqual(narrow.esc, { open: false, active: 'button.menu-toggle:', expanded: 'false' })
  // 목록 밖 누름
  assert.deepEqual(narrow.outsidePress, { open: false, expanded: 'false' })
  // 지금 화면의 메뉴를 골라도(경로가 같아도) 닫힘
  assert.deepEqual(narrow.sameMenu, { open: false, path: '/dashboard' })
  // 다른 메뉴를 고르면 닫히고 옮김
  assert.equal(narrow.moved.open, false)
})

test('Q-198: 600px 이하에서 누르는 곳 44×44px 이상, 글자 크기는 그대로(390px)', { skip, timeout: 180_000 }, async () => {
  const narrow = (await pageOut()).narrow!
  assert.equal(narrow.error, undefined, JSON.stringify(narrow))
  const t = narrow.targets
  const big = (what: string, box: { width: number; height: number }) =>
    assert.ok(box.width >= 44 && box.height >= 44, `${what}: ${JSON.stringify(box)}`)
  big('☰', t.toggle)
  for (const one of t.menu) big('메뉴 항목', one)
  for (const one of t.switches) big('전환 칸', one)
  big('수거함 ID 링크', t.idLink)
  big('구역 이름 링크', t.zoneLink)
  big('상세의 구역 링크', t.ddLink)
  assert.ok(t.pager.length > 0)
  for (const one of t.pager) big('쪽 이동', one)
  // 글자는 키우지 않음: 메뉴 14.5px, 전환 칸 13px, 표 안 링크는 칸 글자와 같음, 쪽 이동 13.5px
  assert.deepEqual([...new Set(t.menu.map((one: { font: string }) => one.font))], ['14.5px'])
  assert.deepEqual([...new Set(t.switches.map((one: { font: string }) => one.font))], ['13px'])
  assert.equal(t.idLink.font, t.idLink.cellFont)
  assert.deepEqual([...new Set(t.pager.map((one: { font: string }) => one.font))], ['13.5px'])
})

test('Q-197: Tab으로 간 링크가 위에 붙은 띠 뒤에 가려지지 않는다(1280px 띠 전체, 390px 첫 줄)', { skip, timeout: 180_000 }, async () => {
  const { wide, narrow } = await pageOut()
  assert.equal(wide!.error, undefined, JSON.stringify(wide))
  assert.equal(narrow!.error, undefined, JSON.stringify(narrow))
  // 860px 초과: 띠 전체(위쪽 띠 + 가로 메뉴 줄)가 붙고, 가리는 높이가 그 높이다.
  assert.equal(wide!.sticky.position, 'sticky')
  assert.equal(wide!.sticky.toggleShown, false)
  assert.equal(wide!.sticky.infoShown, false)
  assert.equal(wide!.sticky.wideWhoShown, true)
  assert.equal(wide!.sticky.cover, wide!.sticky.header.height)
  for (const [name, one] of [['wide', wide!], ['narrow', narrow!]] as const) {
    const tab = one.tab
    // 포커스 전에는 링크가 띠 뒤(가리는 아래 끝보다 위)에 있다.
    assert.ok(tab.before < tab.cover, `${name}: ${JSON.stringify(tab)}`)
    // 포커스 뒤에는 띠 아래로 나온다.
    assert.ok(tab.after >= tab.cover, `${name}: ${JSON.stringify(tab)}`)
  }
  // 390px에서 가리는 높이는 위에 붙은 첫 줄의 높이다.
  assert.equal(narrow!.tab.cover, narrow!.tab.mainBottom)
})
