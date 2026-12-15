// 로고 바꾸기(9단계, 설계_요약 “로고 바꾸기”)의 시험.
//   로그인 화면과 위쪽 띠 왼쪽의 로고가 직접 그린 “차오른 수거함” 그림(src/components/Brand.tsx)이다.
//   그림은 꾸밈이라 화면 읽기 프로그램에 숨기고(aria-hidden, focusable=false) 옆의 서비스 이름만 읽힌다. 옛 EDU 그림(img alt="EDU")은 없다.
//   그림은 정사각으로 넓은 창 28px, 좁은 창(860px 이하) 26px이고, 서비스 이름과 겹치거나 잘리지 않는다.
// 화면 시험은 tests/helpers/brandLogoPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
// 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [이름, 너비, 높이, 연 주소(page.html 뒤)]. 390은 좁은 창(860px 이하 규칙)
const frames: [string, number, number, string][] = [
  ['login1280', 1280, 800, '#login'],
  ['login390', 390, 800, '#login'],
  ['bar1280', 1280, 800, '#bar'],
  ['bar390', 390, 800, '#bar'],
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
      rollupOptions: { input: join(root, 'tests/helpers/brandLogoPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'brand-logo-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    // 화면을 하나씩 연다.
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


const NAME = '재활용 수거 우선순위'
// 시안 가(기획/로고시안/로고시안.html의 symbol A)의 rect 1개와 path 3개, 색 그대로
const PARTS = ['rect:#262626:', 'path:none:#262626', 'path:#14532d:', 'path::#b45309']
const FRAMES: [string, number][] = [
  ['login1280', 28],
  ['login390', 26],
  ['bar1280', 28],
  ['bar390', 26],
]

test('로고: 소스에 옛 EDU 그림을 쓰지 않는다', () => {
  const brand = readFileSync(join(root, 'src/components/Brand.tsx'), 'utf8')
  assert.doesNotMatch(brand, /edu-logo|alt="EDU"|<img/)
  assert.equal(existsSync(join(root, 'src/assets/edu-logo.png')), false)
})

for (const [name, size] of FRAMES) {
  test(`로고(${name}): 그림은 꾸밈으로 숨기고 서비스 이름만 보이며, ${size}px 정사각으로 이름과 겹치지 않는다`, { skip, timeout: 180_000 }, async () => {
    const out = (await pageOut())[name]!
    const all = JSON.stringify(out)
    assert.equal(out.error, undefined, all)
    assert.equal(out.title, name.startsWith('login') ? '로그인' : '내 요청', all)
    // 옛 그림이 없다
    assert.equal(out.eduImages, 0, all)
    assert.equal(out.brandImages, 0, all)
    // 그림: 꾸밈, 시안 가 그대로
    assert.equal(out.mark?.ariaHidden, 'true', all)
    assert.equal(out.mark?.focusable, 'false', all)
    assert.equal(out.mark?.viewBox, '0 0 32 32', all)
    assert.deepEqual(out.mark?.parts, PARTS, all)
    assert.equal(out.mark?.width, size, all)
    assert.equal(out.mark?.height, size, all)
    // 서비스 이름: 보이고 잘리지 않으며, 로고 띠의 글은 서비스 이름뿐
    assert.equal(out.name.text, NAME, all)
    assert.equal(out.brandText, NAME, all)
    assert.ok(out.name.width > 0, all)
    assert.ok(out.name.full <= out.name.shown, all)
    // 그림은 띠 안(음수 여백 없음)에 있고 이름의 왼쪽에 겹치지 않게 놓인다
    assert.ok(out.mark.left >= out.brandBox.left, all)
    assert.ok(out.mark.right <= out.name.left, all)
    assert.ok(out.mark.left >= 0 && out.name.right <= out.width, all)
  })
}
