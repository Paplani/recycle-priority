// 사용자 입장 QA 고침 뒤 확인(Q-197) 문제 1의 시험.
//   Q-197: 메뉴로 대시보드·목록에 가면 기간이 없는 주소라 화면이 저절로 `?period=…`로 옮긴다(src/pages/dashboard/FirstPeriod.tsx).
//          그 뒤에도 포커스가 새 화면 이름(h1)에 남는다. 처음 연 화면, 그사이 사람이 포커스를 옮긴 것, `?` 뒤만 바꾸는 조건 바꾸기는 옮기지 않는다.
// 화면 시험은 tests/helpers/userQaEPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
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

// [이름, 너비, 높이, 연 주소(page.html 뒤)]
const frames: [string, number, number, string][] = [
  ['move', 1280, 800, '?start=/requests#move'],
  ['first', 1280, 800, '?start=/dashboard#first'],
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
      rollupOptions: { input: join(root, 'tests/helpers/userQaEPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'user-qa-e-test')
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
        frame.src = 'page.html' + mode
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


const PATH_BINS = '/bins?period=2026-11-30 00:00:00'
const PATH_DASHBOARD = '/dashboard?period=2026-11-30 00:00:00'

test('Q-197: 메뉴로 목록·대시보드에 가면 저절로 기간이 붙은 뒤에도 화면 이름(h1)에 포커스가 남는다', { skip, timeout: 180_000 }, async () => {
  const { move } = await pageOut()
  // 이 두 결과는 뒤 단계의 오류보다 먼저 적히므로 먼저 본다.
  assert.deepEqual(move!.initial, { path: '/requests', active: 'body' }, JSON.stringify(move))
  assert.deepEqual(move!.bins, { reached: true, path: PATH_BINS, active: 'h1:목록' }, JSON.stringify(move))
  assert.deepEqual(move!.dashboard, { reached: true, path: PATH_DASHBOARD, active: 'h1:대시보드' }, JSON.stringify(move))
  assert.equal(move!.error, undefined, JSON.stringify(move))
})

test('Q-197: 기간을 고르는 사이 사람이 포커스를 옮겼거나, `?` 뒤만 바꾸면 화면 이름으로 옮기지 않는다', { skip, timeout: 180_000 }, async () => {
  const { move } = await pageOut()
  assert.equal(move!.error, undefined, JSON.stringify(move))
  assert.deepEqual(move!.personMoved, { path: PATH_BINS, active: 'a:대시보드·기간 비교' })
  assert.deepEqual(move!.queryOnly, { active: 'a:대시보드·기간 비교' })
})

test('Q-197: 처음 연 화면이 기간 없는 대시보드면 저절로 기간이 붙어도 포커스를 옮기지 않는다', { skip, timeout: 180_000 }, async () => {
  const { first } = await pageOut()
  assert.equal(first!.error, undefined, JSON.stringify(first))
  assert.deepEqual(first!.first, { path: PATH_DASHBOARD, active: 'body' })
})
