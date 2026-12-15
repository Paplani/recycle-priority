// 화면 QA 재확인 화면-1·2·3을 잰다(확인용. 시험 명령은 아님): 좁은 작업 칸의 큰 숫자 줄 수, 메뉴 띠의 현재 메뉴 밀어 두기(390으로 바로 열 때와 1280에서 390으로 줄일 때),
// 390에서 연 챗봇 칸과 포커스. tools/measure-qa2-page.tsx(실제 Layout 안의 실제 화면)를 vite로 한 파일로 묶어, 헤드리스 Chrome에서 창 너비마다 iframe으로 열고 그 안의 window.__measure()를 JSON으로 적는다.
// 쓰는 법: node tools/measure-qa4.mjs   (MEASURE_CSS=<파일>이면 그 CSS로 잰다: 고치기 전 CSS와 견줄 때)   서버·로그인·DB가 필요 없다. Chrome이 없으면 CHROME 환경 변수로 경로를 준다.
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
    rollupOptions: { input: join(root, 'tools/measure-qa2-page.tsx'), output: { codeSplitting: false } },
  },
})
const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
if (!entry) throw new Error('묶은 파일이 없음')

// [이름, 창 너비, 창 높이, 장면, 챗봇을 열지, 그린 뒤 줄일 너비]
const frames = []
for (const width of [900, 1024]) {
  for (const scene of ['compare', 'dash', 'zone']) frames.push([`${width} ${scene} 챗봇 열림`, width, 900, scene, true, 0])
}
frames.push(['1280 compare', 1280, 900, 'compare', false, 0], ['1280 dash', 1280, 900, 'dash', false, 0])
for (const scene of ['queue', 'actions']) {
  frames.push([`390 ${scene} 바로 열기`, 390, 900, scene, false, 0], [`1280→390 ${scene} 줄이기`, 1280, 900, scene, false, 390])
}
frames.push(['390 dash 챗봇 열림(사용자)', 390, 900, 'dash', true, 0])

const dir = join(root, 'node_modules', '.cache', 'measure-qa4')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
try {
  writeFileSync(join(dir, 'page.js'), entry.code)
  const cssFile = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  const css = process.env.MEASURE_CSS
    ? readFileSync(process.env.MEASURE_CSS, 'utf8')
    : cssFile
      ? String(cssFile.source)
      : readFileSync(join(root, 'src/styles.css'), 'utf8')
  writeFileSync(
    join(dir, 'page.html'),
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
  )
  const iframes = frames
    .map(([name, width, height, scene], at) => `<iframe id="f${at}" title="${name}" src="page.html#${scene}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>`)
    .join('')
  const script = `
    const frames = ${JSON.stringify(frames)};
    window.addEventListener('load', () => {
      setTimeout(() => {
        frames.forEach(([, , , , chat, shrink], at) => {
          const frame = document.getElementById('f' + at)
          if (chat) frame.contentDocument.querySelector('.chatbot-open')?.click()
          if (shrink) frame.style.width = shrink + 'px'
        })
        setTimeout(() => {
          const out = frames.map(([name], at) => {
            const win = document.getElementById('f' + at).contentWindow
            try { return { name, ...win.__measure4() } } catch (error) { return { name, error: String(error) } }
          })
          document.body.setAttribute('data-out', JSON.stringify(out))
        }, 1500)
      }, 2500)
    })`
  const file = join(dir, 'frames.html')
  writeFileSync(file, `<!doctype html><html><body style="margin:0">${iframes}<script>${script}</script></body></html>`)
  const dom = execFileSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--virtual-time-budget=20000', '--window-size=1400,1000', `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', `file://${file}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 },
  )
  const raw = /data-out="([^"]*)"/.exec(dom)?.[1]
  if (!raw) throw new Error('측정값을 읽지 못함')
  const out = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>'))
  console.log(JSON.stringify(out, null, 1))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
