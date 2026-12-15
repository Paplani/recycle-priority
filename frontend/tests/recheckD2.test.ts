// 재점검 고침 화면 묶음 D2의 시험(요구사항 Q-230, 설계 5.2절 색·모양 줄, 5.3절 권한·메뉴 관리와 없는 주소 줄).
//   Q-230: “대시보드 / 기간 비교” 탭 바탕은 #E6E6E6(계산된 스타일).
//   재D1-1: 로그인한 뒤 없는 주소는 흰 패널 안에 “처음 화면으로”가 있고, 제목 아래 여백이 내 정보·회원 관리와 같다(getBoundingClientRect).
//   재D1-6: 쪽 정보 “1 / 6쪽 · 전체 120줄”은 테두리·바탕·그림자·둥근 모서리 없이 글자로. “이전·다음”은 알약 그대로.
//   재D1-7: 권한·메뉴 관리 메뉴 탭의 표와 “저장·되돌리기” 사이 여백이 권한 탭과 같다(getBoundingClientRect).
// 화면 시험은 tests/helpers/recheckD2Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다(Chrome은 창 너비가 500px보다 좁아지지 않아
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

/** 1280px에서 잴 화면(recheckD2Page.tsx의 SCREENS) */
const WIDE = ['dash', 'compare', 'list', 'requests', 'notFound', 'me', 'members', 'permissions', 'menus']
/** 390px(휴대폰 너비)에서도 잴 화면 */
const NARROW = ['list', 'notFound', 'me', 'members', 'permissions', 'menus']
// [이름, 너비, 높이, 할 일]
const frames: [string, number, number, string][] = [
  ...WIDE.map((mode): [string, number, number, string] => [`w-${mode}`, 1280, 900, mode]),
  ...NARROW.map((mode): [string, number, number, string] => [`n-${mode}`, 390, 844, mode]),
]

type Look = { background: string; border: string; radius: string; shadow: string; text: string }
type Out = {
  error?: string
  missed: string[]
  tabs?: Look
  tabLinks?: Look[]
  pagerInfo?: Look
  pagerLinks?: Look[]
  under?: { gap: number | null; next?: string; panel: { background: string; radius: string; holdsButton: boolean } | null }
  title?: string
  gap?: number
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckD2Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-d2-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(화면마다 10초까지). 화면 15개의 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=200000',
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
    if (process.env.RECHECK_D2_OUT) writeFileSync(process.env.RECHECK_D2_OUT, JSON.stringify(out, null, 1))
    return out
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const WHITE = 'rgb(255, 255, 255)'
const NONE = 'rgba(0, 0, 0, 0)'

function get(out: Record<string, Out>, name: string): Out {
  const one = out[name]
  assert.ok(one, `${name}: 결과 없음`)
  assert.equal(one.error, undefined, `${name}: ${JSON.stringify(one)}`)
  assert.deepEqual(one.missed, [], `${name}: 흉내 서버가 답하지 못한 주소`)
  return one
}

test('Q-230: “대시보드 / 기간 비교” 탭 바탕은 #E6E6E6(대시보드·기간 비교)', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  for (const mode of ['dash', 'compare']) {
    const one = get(out, `w-${mode}`)
    assert.equal(one.tabs!.background, 'rgb(230, 230, 230)', `${mode}: ${JSON.stringify(one.tabs)}`)
    assert.equal(one.tabLinks!.length, 2, `${mode}: 탭 두 개`)
  }
})

test('재D1-6: 쪽 정보 “1 / 6쪽 · 전체 120줄”은 알약 없이 글자로, “다음”은 알약 그대로(목록·내 점검 요청)', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  for (const name of ['w-list', 'w-requests', 'n-list']) {
    const one = get(out, name)
    const info = one.pagerInfo!
    assert.equal(info.text, '1 / 6쪽 · 전체 120줄', name)
    assert.deepEqual(
      { background: info.background, border: info.border, radius: info.radius, shadow: info.shadow },
      { background: NONE, border: '0px', radius: '0px', shadow: 'none' },
      `${name}: 쪽 정보가 알약 모양 ${JSON.stringify(info)}`,
    )
    // 누를 수 있는 “다음”은 단추 모양(흰 바탕, 1px 테두리, 알약)
    const next = one.pagerLinks!.find((link) => link.text === '다음')
    assert.ok(next, `${name}: “다음”이 없음`)
    assert.equal(next.background, WHITE, name)
    assert.equal(next.border, '1px', name)
    assert.equal(next.radius, '999px', name)
  }
})

test('재D1-1: 로그인한 뒤 없는 주소는 흰 패널 안에 “처음 화면으로”, 제목 아래 여백은 내 정보·회원 관리와 같다(1280px·390px)', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  for (const width of ['w', 'n']) {
    const missing = get(out, `${width}-notFound`)
    assert.equal(missing.title, '없는 화면입니다. 주소를 확인해 주세요')
    const under = missing.under!
    assert.ok(under.panel, `${width}: 제목 아래가 흰 패널이 아님 ${JSON.stringify(under)}`)
    assert.equal(under.panel.background, WHITE)
    assert.ok(Number.parseFloat(under.panel.radius) >= 16, JSON.stringify(under.panel))
    assert.ok(under.panel.holdsButton, `${width}: “처음 화면으로”가 패널 밖 ${JSON.stringify(under)}`)
    for (const other of ['me', 'members']) {
      const gap = get(out, `${width}-${other}`).under!.gap
      assert.ok(gap !== null && gap > 0, `${width}-${other}: ${gap}`)
      assert.equal(under.gap, gap, `${width}: 없는 주소 ${under.gap}px, ${other} ${gap}px`)
    }
  }
})

test('재D1-7: 권한·메뉴 관리 메뉴 탭의 표와 “저장·되돌리기” 사이 여백은 권한 탭과 같다(1280px·390px)', { skip, timeout: 300_000 }, async () => {
  const out = await pageOut()
  for (const width of ['w', 'n']) {
    const permissions = get(out, `${width}-permissions`).gap!
    const menus = get(out, `${width}-menus`).gap!
    assert.ok(permissions >= 12, `${width}: 권한 탭 ${permissions}px`)
    assert.equal(menus, permissions, `${width}: 메뉴 탭 ${menus}px, 권한 탭 ${permissions}px`)
  }
})
