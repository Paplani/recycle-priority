// 재점검 고침 화면 묶음 D1의 시험(요구사항 Q-231·Q-198·NFR-12·더-36, 설계 5.2절 “누르는 곳은 모두 44px 이상”).
//   390px(휴대폰 너비)에서 화면마다 보이는 누르는 곳(단추·링크(글 링크·서비스 이름·챗봇 닫기·질문 단추)·입력·고르기·체크 칸·펼치기)을 모두 모아
//   getBoundingClientRect로 너비·높이가 44px 이상인지 잰다. 권한·메뉴 관리 표도 든다.
//   차트 점은 누르는 자리(링크)만 44px 이상이고 보이는 점의 크기는 1280px과 같다.
//   1280px에서는 좁은 화면 규칙이 넘어오지 않는다(입력 칸 높이 40px, 차트의 누르는 자리 그대로).
// 화면 시험은 tests/helpers/recheckD1Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다(Chrome은 창 너비가 500px보다 좁아지지 않아
// 390px은 iframe 너비로 잰다). Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

/** 390px에서 잴 화면(recheckD1Page.tsx의 SCREENS) */
const NARROW = [
  'login', 'signup', 'notFound',
  'dash', 'compare', 'list', 'bin', 'zone', 'requests', 'me', 'meEdit', 'mePassword', 'chat', 'menu',
  'members', 'memberNew', 'member', 'permissions', 'menus', 'delegations', 'logs', 'results', 'raw', 'inspections', 'inspection', 'queue',
]
/** 1280px에서 견줄 화면 */
const WIDE = ['login', 'dash', 'permissions', 'menus']
// [이름, 너비, 높이, 할 일]
const frames: [string, number, number, string][] = [
  ...NARROW.map((mode): [string, number, number, string] => [`n-${mode}`, 390, 844, mode]),
  ...WIDE.map((mode): [string, number, number, string] => [`w-${mode}`, 1280, 800, mode]),
]

type Item = { what: string; width: number; height: number }
type Size = { width: number; height: number }
type Out = {
  error?: string
  missed: string[]
  items: Item[]
  field: number | null
  dots?: (Size & { dot: Size; touch: boolean })[]
  checks?: { input: Size; rows: number[] }
}

let page: Promise<Record<string, Out>> | undefined
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
const pageOut = () => (page ??= runPage())

async function runPage(): Promise<Record<string, Out>> {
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckD1Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-d1-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    // 화면을 하나씩 연다(함께 열면 포커스·시간을 서로 빼앗는다).
    const script = `
      const frames = ${JSON.stringify(frames)}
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
        // 화면은 요소가 나타날 때까지 기다린다(화면마다 10초까지). 화면 29개의 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=400000',
        '--window-size=1400,1000',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 300_000, maxBuffer: 32 * 1024 * 1024 },
    )
    const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    const out = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')) as Record<string, Out>
    if (process.env.RECHECK_D1_OUT) writeFileSync(process.env.RECHECK_D1_OUT, JSON.stringify(out, null, 1))
    return out
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('Q-231: 390px에서 화면마다 누르는 곳은 모두 44×44px 이상(단추·링크·입력·고르기·체크 칸, 권한·메뉴 관리 표 포함)', { skip, timeout: 360_000 }, async () => {
  const out = await pageOut()
  const small: string[] = []
  for (const mode of NARROW) {
    const one = out[`n-${mode}`]
    assert.ok(one, `${mode}: 결과 없음`)
    assert.equal(one.error, undefined, `${mode}: ${JSON.stringify(one)}`)
    assert.deepEqual(one.missed, [], `${mode}: 흉내 서버가 답하지 못한 주소`)
    assert.ok(one.items.length > 0, `${mode}: 잰 요소가 없음`)
    for (const item of one.items) {
      if (item.width < 44 || item.height < 44) small.push(`${mode} ${item.what} ${item.width}×${item.height}`)
    }
  }
  assert.deepEqual(small, [], `44px보다 작은 누르는 곳 ${small.length}개`)
})

test('Q-231: 390px에서 꼭 들어 있어야 할 누르는 곳을 쟀다(글 링크·서비스 이름·챗봇 닫기·질문 단추·체크 칸·순서 칸)', { skip, timeout: 360_000 }, async () => {
  const out = await pageOut()
  const has = (mode: string, part: string) =>
    assert.ok(out[`n-${mode}`]!.items.some((item) => item.what.includes(part)), `${mode}: ${part}을 재지 않음 ${JSON.stringify(out[`n-${mode}`]!.items.map((item) => item.what))}`)
  has('login', '회원가입')
  has('dash', 'brand-link')
  has('chat', '닫기')
  has('chat', 'chip')
  has('chat', 'faq-toggle')
  has('permissions', 'input[checkbox]')
  has('menus', 'order-input')
  has('menus', 'input[checkbox]')
  has('dash', 'chart-link')
  has('inspection', 'input[radio]')
})

test('Q-231: 차트 점은 누르는 자리만 넓히고 보이는 점 크기는 그대로(390px·1280px)', { skip, timeout: 360_000 }, async () => {
  const out = await pageOut()
  const narrow = out['n-dash']!.dots!
  const wide = out['w-dash']!.dots!
  assert.equal(narrow.length, 12, JSON.stringify(narrow))
  assert.equal(wide.length, 12, JSON.stringify(wide))
  for (const one of narrow) assert.ok(one.width >= 44 && one.height >= 44, JSON.stringify(one))
  // 보이는 점은 390px과 1280px이 같은 크기(원 10px 안팎, 넘은 점은 세모)
  assert.deepEqual(
    narrow.map((one) => one.dot),
    wide.map((one) => one.dot),
  )
  // 넓은 누르는 자리는 390px에서만 그려지고 1280px의 누르는 자리(원 지름 24px과 값 글자)는 그대로
  assert.ok(narrow.every((one) => one.touch), JSON.stringify(narrow))
  assert.ok(wide.every((one) => !one.touch), JSON.stringify(wide))
  for (const one of wide) assert.ok(one.height < 44, JSON.stringify(one))
})

test('Q-231: 권한 표의 보이는 체크 칸은 390px·1280px 모두 18px 그대로, 누르는 곳(label)만 390px에서 44px', { skip, timeout: 360_000 }, async () => {
  const out = await pageOut()
  assert.deepEqual(out['n-permissions']!.checks!.input, { width: 18, height: 18 })
  assert.deepEqual(out['w-permissions']!.checks!.input, { width: 18, height: 18 })
  const wideLabels = out['w-permissions']!.items.filter((item) => item.what.startsWith('label.check-hit'))
  assert.ok(wideLabels.length > 0)
  for (const one of wideLabels) assert.ok(one.width <= 18 && one.height <= 18, JSON.stringify(one))
})

test('Q-231: 1280px에는 좁은 화면 규칙이 넘어오지 않는다(입력 칸 높이 40px)', { skip, timeout: 360_000 }, async () => {
  const out = await pageOut()
  for (const mode of WIDE) {
    const one = out[`w-${mode}`]!
    assert.equal(one.error, undefined, `${mode}: ${JSON.stringify(one)}`)
  }
  assert.equal(out['w-login']!.field, 40)
  assert.ok((out['n-login']!.field ?? 0) >= 44, JSON.stringify(out['n-login']!.field))
})
