// 오류점검·디자인점검 고침의 확인 캡처. tests/helpers/designFixPage.tsx(흉내 서버)를 vite로 묶어 헤드리스 Chrome으로 찍는다.
// 쓰는 법: node tools/capture-design-fix.mjs <내보낼 폴더>
// 헤드리스 Chrome은 창이 500px보다 좁아지지 않아 390px 화면은 500px 창 가운데 390px iframe으로 찍고 sips로 가운데를 자른다.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const outDir = resolve(process.argv[2] ?? 'design-fix-shots')

// [파일 이름, 할 일, 너비, 높이]
const shots = [
  ['목록_1280', 'list', 1280, 900],
  ['목록_1024', 'list', 1024, 900],
  ['확인창_계정끄기_1280', 'member', 1280, 900],
  ['확인창_계정끄기_390', 'member', 390, 844],
  ['메뉴_맨위에서연_390', 'menu', 390, 844],
  ['챗봇_자주묻는질문_390', 'chat', 390, 844],
  ['챗봇_자주묻는질문_1280', 'chat', 1280, 800],
  ['수거함상세_1280', 'bin', 1280, 900],
  ['수거함상세_390', 'bin', 390, 844],
  ['조치요청상세_1280', 'inspection', 1280, 900],
]

const dir = join(root, 'node_modules', '.cache', 'design-fix-shot')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
mkdirSync(outDir, { recursive: true })
try {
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
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  writeFileSync(join(dir, 'page.js'), entry.code)
  const style = css ? `<style>${String(css.source)}</style>` : ''
  writeFileSync(
    join(dir, 'page.html'),
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
  )
  for (const [name, mode, width, height] of shots) {
    const narrow = width < 500
    let target = `file://${join(dir, 'page.html')}#${mode}:shot`
    if (narrow) {
      const wrap = join(dir, `wrap-${name}.html`)
      writeFileSync(
        wrap,
        `<!doctype html><html><body style="margin:0;background:#fff"><iframe src="page.html#${mode}:shot" style="display:block;margin-left:${(500 - width) / 2}px;width:${width}px;height:${height}px;border:0"></iframe></body></html>`,
      )
      target = `file://${wrap}`
    }
    const file = join(outDir, `${name}.png`)
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--allow-file-access-from-files',
        '--virtual-time-budget=15000',
        `--window-size=${narrow ? 500 : width},${height}`,
        `--user-data-dir=${join(dir, 'profile')}`,
        `--screenshot=${file}`,
        target,
      ],
      { stdio: 'ignore', timeout: 90_000 },
    )
    if (narrow) execFileSync('sips', ['--cropToHeightWidth', String(height), String(width), file], { stdio: 'ignore' })
    console.log(file)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
