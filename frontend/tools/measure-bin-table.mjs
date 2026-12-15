// 수거함 표(BinTable)가 창 너비에서 옆으로 밀리지 않고 다 보이는지 잰다(2단계 qa 지적 1).
// 실제 컴포넌트와 styles.css로 11/28 CSV 자료(가장 긴 줄 포함)를 그리고, 헤드리스 Chrome으로 표 폭과 표 틀 폭을 견준다.
// 쓰는 법: node tools/measure-bin-table.mjs [창 너비...]   (기본 1280 800)
// 표는 모두 .card 안에 그린다(구역 상세와 같음). 목록 화면은 카드 밖이라 틀이 더 넓어(1280에서 1182px) 여기서 다 보이면 목록도 다 보인다.
// 1280px 이상에서 옆으로 밀리는 표가 있으면 끝 코드 1.
// 서버·로그인·DB가 필요 없다. Chrome이 없으면 CHROME 환경 변수로 경로를 준다.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const widths = process.argv.slice(2).map(Number).filter(Boolean)
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
let html
try {
  // 라이브러리는 Node가 직접 불러 화면 코드와 같은 것을 쓴다(vite는 SSR에서 node_modules를 바깥에 둔다).
  const React = (await import('react')).default
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router')
  const { BinTable } = await vite.ssrLoadModule('/src/components/BinTable.tsx')
  const { csvBinList, csvZone } = await vite.ssrLoadModule('/tests/helpers/csvDashboard.ts')
  const period = '2026-11-28 00:00:00'
  const all = csvZone('all').bins
  const zone = csvZone('PZ001').bins
  // 목록은 20줄씩이라, 글자가 가장 긴 줄이 들어 있도록 전체 120줄을 함께 그린다.
  const tables = [
    ['목록(구역 칸 있음, 1쪽)', { label: '목록', rows: csvBinList('', 1).items, showZone: true }],
    ['구역 상세 전체(구역 칸 있음, 120줄)', { label: '전체', rows: all, showZone: true }],
    ['구역 상세 PZ001(구역 칸 없음)', { label: '구역', rows: zone, showZone: false }],
    ['대시보드 수거 권장(구역 칸 없음)', { label: '권장', rows: all.slice(0, 10), showZone: false }],
  ]
  const body = tables
    .map(
      ([name, props]) =>
        `<section class="card" data-name="${name}">` +
        renderToStaticMarkup(
          React.createElement(
            MemoryRouter,
            null,
            React.createElement(BinTable, { ...props, period, canOpen: true, fromList: true }),
          ),
        ) +
        '</section>',
    )
    .join('')
  const css = readFileSync(join(root, 'src/styles.css'), 'utf8')
  const probe = `
    const out = [...document.querySelectorAll('section[data-name]')].map((card) => {
      const wrap = card.querySelector('.table-wrap'); const table = wrap.querySelector('table')
      const heads = [...table.querySelectorAll('th')]
      const last = heads[heads.length - 1].getBoundingClientRect(); const box = wrap.getBoundingClientRect()
      return { name: card.dataset.name, table: table.scrollWidth, wrap: wrap.clientWidth,
        scroll: wrap.scrollWidth > wrap.clientWidth, lastColumn: heads[heads.length - 1].textContent,
        lastVisible: last.right <= box.right + 0.5, rowHeight: Math.round(table.querySelector('tbody tr').getBoundingClientRect().height), cols: heads.map((h) => h.textContent + ':' + Math.round(h.getBoundingClientRect().width)).join(' ') }
    })
    document.body.setAttribute('data-out', JSON.stringify(out))`
  html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head>
<body><main class="main">${body}</main><script>window.addEventListener('load', () => {${probe}})</script></body></html>`
} finally {
  await vite.close()
}

// 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
const dir = join(root, 'node_modules', '.cache', 'measure-bin-table')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const file = join(dir, 'table.html')
writeFileSync(file, html)
let failed = false
try {
  for (const width of widths.length ? widths : [1280, 800]) {
    const dom = execFileSync(
      chrome,
      ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${width},1000`, `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', `file://${file}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    const raw = /data-out="([^"]*)"/.exec(dom)?.[1]
    if (!raw) throw new Error('측정값을 읽지 못함')
    const out = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
    console.log(`창 너비 ${width}px`)
    for (const row of out) {
      console.log(
        `  ${row.scroll ? '밀림' : '다 보임'} | ${row.name} | 표 ${row.table}px / 틀 ${row.wrap}px | 마지막 칸 “${row.lastColumn}” ${row.lastVisible ? '보임' : '잘림'} | 첫 줄 높이 ${row.rowHeight}px\n    칸 너비 ${row.cols}`,
      )
      if (width >= 1280 && row.scroll) failed = true
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
