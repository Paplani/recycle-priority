// 별도 데이터 관리(원본 조회) 화면이 좁은 창에서 깨지지 않는지 잰다(4단계).
// 실제 컴포넌트(RawFilterForm, RawRows)와 styles.css로 탭 세 개를 그리고, 헤드리스 Chrome으로
// 화면 전체가 창보다 넓어지지 않는지(표만 틀 안에서 옆으로 밀림), 입력 칸이 틀 밖으로 나가지 않는지 본다.
// 원본 줄은 샘플 CSV에서 가장 긴 이름을 가진 줄을 넣어 그린다(data/는 읽기만 함).
// 쓰는 법: node tools/measure-raw-page.mjs [창 너비...]   (기본 375 1024 1280)
// 깨진 것이 있으면 끝 코드 1. 서버·로그인·DB가 필요 없다. Chrome이 없으면 CHROME 환경 변수로 경로를 준다.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const csvDir = join(root, '..', 'data', '재활용_수거_우선순위', '샘플 CSV')
const widths = process.argv.slice(2).map(Number).filter(Boolean)
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** CSV 앞부분(따옴표 없는 단순한 파일) */
function readCsv(name, limit) {
  const lines = readFileSync(join(csvDir, name), 'utf8').replace(/^﻿/, '').trim().split('\n').slice(0, limit + 1)
  const head = lines[0].split(',')
  return lines.slice(1).map((line) => Object.fromEntries(line.split(',').map((value, at) => [head[at], value])))
}

const trace = (row, at) => ({ ...row, file_id: 1, row_no: at + 2, loaded_at: '2026-12-04 10:00:00' })
const bins = readCsv('master.csv', 200)
  .sort((a, b) => b.bin_name.length - a.bin_name.length)
  .slice(0, 20)
  .map((row, at) => ({ ...trace(row, at), first_loaded_at: '2026-12-01 09:00:00' }))
const rows = {
  bins,
  measurements: readCsv('measurements.csv', 20).map(trace),
  collections: readCsv('collections.csv', 20).map(trace),
}

const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
let html
try {
  const React = (await import('react')).default
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router')
  const { RawFilterForm, RawRows } = await vite.ssrLoadModule('/src/pages/admin/raw/RawTab.tsx')
  const { RAW_TABS, readRawFilter } = await vite.ssrLoadModule('/src/lib/raw.ts')
  const { ApiError } = await vite.ssrLoadModule('/src/api/errors.ts')
  // 칸 아래 문구가 보일 때도 잰다(가장 긴 줄이 생김).
  const error = new ApiError(400, 'INVALID_FILTER', { message: '조회 조건을 확인해 주세요: 경보 기준 최대', field: 'threshold_max' })
  const body = RAW_TABS.map((tab) => {
    const filter = readRawFilter(tab, new URLSearchParams('from=2026-12-01&to=2026-12-03&bin_id=B001'))
    const nav =
      '<nav class="tabs tabs-wrap">' +
      RAW_TABS.map((item) => `<a href="#">${item.name} <span class="tab-file">${item.file}</span></a>`).join('') +
      '</nav>'
    const markup = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RawFilterForm, { tab, draft: filter, error, onChange() {}, onSearch() {} }),
        React.createElement(RawRows, {
          tab,
          data: { items: rows[tab.kind], total: 4321, page: 2, size: 20 },
          to: (page) => `?page=${page}`,
        }),
      ),
    )
    return `<section data-name="${tab.kind}">${nav}${markup}</section>`
  }).join('')
  const css = readFileSync(join(root, 'src/styles.css'), 'utf8')
  // 헤드리스 Chrome의 창은 500px보다 좁아지지 않는다. 더 좁은 너비는 문서 폭을 줄여 잰다(800px 아래의 스타일은 같음).
  const probe = `
    const asked = Number(new URLSearchParams(location.search).get('w'))
    if (asked && asked < window.innerWidth) { document.documentElement.style.width = asked + 'px'; document.documentElement.style.overflowX = 'hidden' }
    const view = asked && asked < window.innerWidth ? asked : document.documentElement.clientWidth
    const out = [...document.querySelectorAll('section[data-name]')].map((part) => {
      const wrap = part.querySelector('.table-wrap'); const form = part.querySelector('form').getBoundingClientRect()
      const outside = [...part.querySelectorAll('.field input, .field-error, .tabs a, .pager')]
        .filter((el) => el.getBoundingClientRect().right > Math.min(view, form.right) + 0.5 && !el.closest('.pager'))
        .map((el) => el.textContent || el.getAttribute('name'))
      return { name: part.dataset.name, table: wrap.scrollWidth, wrap: wrap.clientWidth, outside }
    })
    // 표 틀 안의 칸은 틀이 가리므로 빼고 잰다.
    const page = Math.max(...[...document.querySelectorAll('main *')].filter((el) => !el.parentElement.closest('.table-wrap')).map((el) => Math.ceil(el.getBoundingClientRect().right)))
    document.body.setAttribute('data-out', JSON.stringify({ page, view, out }))`
  html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head>
<body><main class="main"><div class="page-top"><h1>별도 데이터 관리</h1><span class="tag">교육용 가상 데이터</span></div>${body}</main><script>window.addEventListener('load', () => {${probe}})</script></body></html>`
} finally {
  await vite.close()
}

const dir = join(root, 'node_modules', '.cache', 'measure-raw-page')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const file = join(dir, 'raw.html')
writeFileSync(file, html)
let failed = false
try {
  for (const width of widths.length ? widths : [375, 1024, 1280]) {
    const dom = execFileSync(
      chrome,
      ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${width},1000`, `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', `file://${file}?w=${width}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    const raw = /data-out="([^"]*)"/.exec(dom)?.[1]
    if (!raw) throw new Error('측정값을 읽지 못함')
    const { page, view, out } = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
    const pageOk = page <= view
    console.log(`창 너비 ${width}px: 화면 폭 ${page}px / 창 ${view}px ${pageOk ? '맞음' : '넘침'}`)
    if (!pageOk) failed = true
    for (const row of out) {
      console.log(
        `  ${row.name} | 표 ${row.table}px / 틀 ${row.wrap}px ${row.table > row.wrap ? '(틀 안에서 옆으로 밀림)' : '(다 보임)'} | 틀 밖으로 나간 칸 ${row.outside.length ? row.outside.join(', ') : '없음'}`,
      )
      if (row.outside.length) failed = true
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
