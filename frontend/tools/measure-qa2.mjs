// 화면 QA 2차 고친 곳(M-11·17·19·20·23·27·28·29·33)의 자리와 크기를 잰다(확인용. 시험 명령은 아님).
// tools/measure-qa2-page.tsx를 vite로 한 파일로 묶어, 헤드리스 Chrome에서 창 너비마다 iframe으로 열고 그 안의 window.__measure()를 JSON으로 적는다.
// 쓰는 법: node tools/measure-qa2.mjs   (MEASURE_CSS=<파일>이면 그 CSS로 잰다: 고치기 전 CSS와 견줄 때)   서버·로그인·DB가 필요 없다. Chrome이 없으면 CHROME 환경 변수로 경로를 준다.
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

// [이름, 창 너비, 창 높이, 장면, 챗봇을 열지]
const frames = []
for (const width of [1280, 1024, 390]) {
  for (const scene of ['zone', 'bin', 'upload', 'rows', 'dash', 'compare', 'action']) frames.push([`${width} ${scene}`, width, 900, scene, false])
}
frames.push(['1280 챗봇 열림(높이 800)', 1280, 800, 'dash', true])
frames.push(['1280 챗봇 열림(높이 900)', 1280, 900, 'dash', true])
// 구역 상세 세 칸의 경계(800px 이하 한 열)와 챗봇을 연 좁은 작업 칸
frames.push(['801 zone', 801, 900, 'zone', false], ['800 zone', 800, 900, 'zone', false])
frames.push(['1280 zone 챗봇 열림', 1280, 900, 'zone', true], ['1024 zone 챗봇 열림', 1024, 900, 'zone', true])

const dir = join(root, 'node_modules', '.cache', 'measure-qa2')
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
        frames.forEach(([, , , , chat], at) => { if (chat) document.getElementById('f' + at).contentDocument.querySelector('.chatbot-open')?.click() })
        setTimeout(() => {
          const out = frames.map(([name], at) => {
            const win = document.getElementById('f' + at).contentWindow
            try { return { name, ...win.__measure() } } catch (error) { return { name, error: String(error) } }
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
