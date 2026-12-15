// 화면 틀과 몇몇 조각의 크기·색을 잰다(화면 QA 1차 고침 확인용. 시험 명령은 아님).
// tools/measure-shell-page.tsx를 vite로 한 파일로 묶어, 헤드리스 Chrome에서 창 너비마다 iframe으로 열고 잰 값을 JSON으로 적는다.
// 쓰는 법: node tools/measure-shell.mjs   서버·로그인·DB가 필요 없다. Chrome이 없으면 CHROME 환경 변수로 경로를 준다.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const result = await build({
  root,
  logLevel: 'silent',
  build: {
    write: false,
    emptyOutDir: false,
    modulePreload: false,
    minify: false,
    assetsInlineLimit: 1_000_000,
    rollupOptions: { input: join(root, 'tools/measure-shell-page.tsx'), output: { codeSplitting: false } },
  },
})
const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
if (!entry) throw new Error('묶은 파일이 없음')

// [이름, 창 너비, 장면, 챗봇을 열지]
const frames = [
  ['1280 관리자', 1280, 'admin-raw', false],
  ['1280 사용자 화면(관리자)', 1280, 'admin-user', false],
  ['1280 로그인 틀', 1280, 'plain', false],
  ['1024 사용자 화면(관리자)', 1024, 'admin-user', false],
  ['1000 챗봇 열림', 1000, 'admin-user', true],
  ['801 챗봇 열림', 801, 'admin-user', true],
  ['390 관리자', 390, 'admin-raw', false],
  ['390 관리자 긴 이름', 390, 'admin-long', false],
  ['390 사용자 화면(관리자)', 390, 'admin-user', false],
  ['390 사용자', 390, 'user', false],
  ['390 로그인 틀', 390, 'plain', false],
]

// iframe 안에서 잰다. 숫자는 반올림한 px.
function probe() {
  const r = (v) => Math.round(v * 10) / 10
  const box = (el) => (el ? el.getBoundingClientRect() : null)
  const css = (el, name) => (el ? getComputedStyle(el).getPropertyValue(name) : null)
  const out = {}
  const top = document.querySelector('.topbar')
  const img = document.querySelector('.brand img')
  if (img) {
    // 로고 PNG 2172×724, 불투명 부분 x 410~1760
    const ib = box(img)
    out.logoVisibleLeft = r(ib.left + (ib.height * 410) / 724)
    out.logoHeight = r(ib.height)
  }
  if (top) {
    const tb = box(top)
    out.topbarHeight = r(tb.height)
    out.topbarContentLeft = r(tb.left + parseFloat(css(top, 'padding-left')))
    const parts = ['.tag', '.account', '.who .btn'].map((s) => top.querySelector(s))
    out.whoRowTops = [...new Set(parts.map((el) => r(box(el).top)))]
    const name = top.querySelector('.account-name')
    out.accountNameCut = name ? name.scrollWidth > name.clientWidth : null
    out.accountText = top.querySelector('.account')?.textContent
    out.logoutRight = r(box(top.querySelector('.who .btn')).right)
  }
  const plain = document.querySelector('.plain-card')
  if (plain) out.plainContentLeft = r(box(plain).left + parseFloat(css(plain, 'padding-left')))
  const under = document.getElementById('under')
  if (under) out.underTextLeft = r(box(under).left)

  const rail = document.querySelector('.rail')
  if (rail) {
    const rb = box(rail)
    out.railHeight = r(rb.height)
    const sw = document.querySelector('.area-switch')
    const foot = document.querySelector('.rail-foot')
    const nav = document.querySelector('.rail-nav')
    out.switchBox = sw ? [r(box(sw).left), r(box(sw).top), r(box(sw).right)] : null
    out.footBox = foot ? [r(box(foot).left), r(box(foot).top), r(box(foot).right)] : null
    out.navBox = [r(box(nav).left), r(box(nav).top), r(box(nav).right), r(box(nav).bottom)]
    out.navScrollLeft = r(nav.scrollLeft)
    out.navScrollWidth = nav.scrollWidth
    const cur = nav.querySelector('[aria-current="page"]')
    if (cur) {
      const cb = box(cur)
      const nb = box(nav)
      out.currentMenu = cur.textContent
      out.currentVisible = cb.left >= nb.left - 0.5 && cb.right <= nb.right + 0.5
      out.currentBg = css(cur, 'background-color')
      out.currentColor = css(cur, 'color')
      cur.focus()
      out.currentFocusVisible = cur.matches(':focus-visible')
      out.currentOutline = `${css(cur, 'outline-style')} ${css(cur, 'outline-width')} ${css(cur, 'outline-color')} offset ${css(cur, 'outline-offset')}`
      const other = nav.querySelector('a:not([aria-current])')
      other.focus()
      out.otherOutline = `${css(other, 'outline-color')} offset ${css(other, 'outline-offset')} on ${css(other, 'background-color')} / rail ${css(rail, 'background-color')}`
      other.blur()
    }
    const swCur = document.querySelector('.area-switch [aria-current="true"]')
    if (swCur) {
      out.switchCurrent = `${swCur.textContent}: bg ${css(swCur, 'background-color')} color ${css(swCur, 'color')}`
      swCur.focus()
      out.switchCurrentOutline = `${css(swCur, 'outline-color')} offset ${css(swCur, 'outline-offset')} focus-visible ${swCur.matches(':focus-visible')}`
      swCur.blur()
    }
    const main = document.querySelector('.main')
    out.mainTop = r(box(main).top)
    out.railBottom = r(rb.bottom)
    out.mainWidth = r(box(main).width)
  }
  const tabs = document.querySelector('.tabs-wrap')
  if (tabs) {
    const links = [...tabs.querySelectorAll('a')]
    out.rawTabRows = new Set(links.map((a) => r(box(a).top))).size
    const cur = tabs.querySelector('[aria-current="page"]')
    out.rawTabCurrentLine = `${css(cur, 'border-bottom-width')} ${css(cur, 'border-bottom-color')}`
    out.rawTabBottoms = links.map((a) => r(box(a).bottom))
  }
  const split = document.getElementById('split')
  if (split) {
    const side = split.querySelector('.split-side')
    const main = document.querySelector('.main')
    const mainRight = box(main).right - parseFloat(css(main, 'padding-right'))
    out.splitColumns = css(split, 'grid-template-columns')
    out.splitSideRight = r(box(side).right)
    out.mainContentRight = r(mainRight)
    out.splitOverflow = box(side).right > mainRight + 0.5 || box(split.querySelector('.split-main')).right > mainRight + 0.5
    const list = document.getElementById('split-list')
    const listSide = list.querySelector('.split-side')
    out.listQueryButton = `${r(box(list.querySelector('.buttons .btn')).width)}px / 조건 칸 ${r(box(listSide).width)}px`
    out.splitQueryButton = `${r(box(split.querySelector('.buttons .btn')).width)}px / 조건 칸 ${r(box(side).width)}px`
    const radio = document.querySelector('#radios input')
    const label = radio.closest('label')
    const rb = box(radio)
    const range = document.createRange()
    range.selectNodeContents(label)
    const textRects = [...range.getClientRects()].filter((x) => x.width > 0 && x.left > rb.right)
    out.radio = `${r(rb.width)}x${r(rb.height)} accent ${css(radio, 'accent-color')} | 원 가운데 y ${r(rb.top + rb.height / 2)} 글 가운데 y ${textRects.length ? r(textRects[0].top + textRects[0].height / 2) : '?'} | 글 줄 수 ${new Set(textRects.map((x) => r(x.top))).size} | 칸 제목 ${css(document.querySelector('#radios legend'), 'font-size')} ${css(document.querySelector('#radios legend'), 'color')} | 테두리 ${css(document.getElementById('radios'), 'border-top-style')}`
    out.checkbox = `accent ${css(document.getElementById('check'), 'accent-color')}`
    const heads = [...document.querySelectorAll('#grid thead th')]
    out.gridHead = heads.map((th) => `${th.textContent}:${css(th, 'text-align')}`).join(' ') + ` | 칸: ${css(document.querySelector('#grid td'), 'text-align')}`
    out.buttons = [...document.querySelectorAll('#btns .btn')].map(
      (b) => `${b.textContent}${b.disabled ? '(꺼짐)' : ''}${b.className.includes('warn') ? '(삭제)' : ''}: bg ${css(b, 'background-color')} border ${css(b, 'border-top-color')} color ${css(b, 'color')} opacity ${css(b, 'opacity')}`,
    )
    const facts = document.querySelector('#facts .facts')
    out.factsToButtons = r(box(document.querySelector('#facts .buttons')).top - box(facts).bottom)
    out.legend = [...document.querySelectorAll('.kpi .sub .mark')].map((m) => `${m.textContent.trim()}: ${css(m, 'color')}`)
  }
  return out
}

const dir = join(root, 'node_modules', '.cache', 'measure-shell')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
try {
  writeFileSync(join(dir, 'page.js'), entry.code)
  const cssFile = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  const css = cssFile ? String(cssFile.source) : readFileSync(process.env.MEASURE_CSS ?? join(root, 'src/styles.css'), 'utf8')
  writeFileSync(
    join(dir, 'page.html'),
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
  )
  const iframes = frames
    .map(([name, width, scene], at) => `<iframe id="f${at}" title="${name}" src="page.html#${scene}" style="width:${width}px;height:900px;border:0;display:block"></iframe>`)
    .join('')
  const script = `
    const frames = ${JSON.stringify(frames)};
    const probe = ${probe.toString()};
    window.addEventListener('load', () => {
      setTimeout(() => {
        frames.forEach(([, , , chat], at) => { if (chat) document.getElementById('f' + at).contentDocument.querySelector('.chatbot-open')?.click() })
        setTimeout(() => {
          const out = frames.map(([name], at) => {
            const win = document.getElementById('f' + at).contentWindow
            try { return { name, ...win.eval('(' + probe.toString() + ')()') } } catch (error) { return { name, error: String(error) } }
          })
          document.body.setAttribute('data-out', JSON.stringify(out))
        }, 1500)
      }, 2500)
    })`
  const file = join(dir, 'frames.html')
  writeFileSync(file, `<!doctype html><html><body style="margin:0">${iframes}<script>${script}</script></body></html>`)
  const dom = execFileSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--virtual-time-budget=15000', '--window-size=1400,1000', `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', `file://${file}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 },
  )
  const raw = /data-out="([^"]*)"/.exec(dom)?.[1]
  if (!raw) throw new Error('측정값을 읽지 못함')
  const out = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>'))
  console.log(JSON.stringify(out, null, 1))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
