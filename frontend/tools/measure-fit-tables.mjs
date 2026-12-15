// 1024px 창에서 옆으로 움직이지 않아야 하는 표 세 개를 잰다(요구사항 NFR-12, Q-175).
// 목록(/bins) 표(대기 목록 칸이 있을 때와 없을 때), 내 점검 요청 표, 조치 요청 관리 목록 표를
// 실제 컴포넌트와 styles.css로 화면 틀(위쪽 띠, 가로 메뉴 줄, 가운데 본문. 설계 5.2절 새 디자인 2) 안의 같은 자리에 그리고(목록 표는 조건 줄 아래), 헤드리스 Chrome으로
// 창 너비마다 표 틀의 scrollWidth와 clientWidth를 견준다. 창 너비는 iframe 너비로 맞춘다(작은 창도 정확히).
// 자료는 11/28 CSV에서 이름이 가장 긴 수거함·구역을 쓰고, 사람 이름은 50자(설계 3절 display_name 최대)까지 넣는다.
// 쓰는 법: node tools/measure-fit-tables.mjs [창 너비...]   (기본 1024 1280 390)
// 1024px 이상에서 옆으로 움직이는 표가 있으면 끝 코드 1. 390px은 표 틀 안에서 움직여도 된다(페이지가 넓어지면 1).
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
  const React = (await import('react')).default
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router')
  const { BinTable } = await vite.ssrLoadModule('/src/components/BinTable.tsx')
  const { queueColumn } = await vite.ssrLoadModule('/src/pages/bins/ListView.tsx')
  const { RequestTable } = await vite.ssrLoadModule('/src/pages/RequestsPage.tsx')
  const { ActionTable } = await vite.ssrLoadModule('/src/pages/admin/InspectionsPage.tsx')
  const { csvZone } = await vite.ssrLoadModule('/tests/helpers/csvDashboard.ts')
  const period = '2026-11-28 00:00:00'
  const all = csvZone('all').bins
  // 목록은 20줄씩이지만 낱말이 가장 긴 이름이 어느 쪽에 있어도 되도록 수거함 표는 120줄을 모두 그린다.
  // 점검 요청 표는 이름이 가장 긴 수거함·구역 20줄을 쓴다.
  const longest = [...all]
    .sort((a, b) => b.bin_name.length + b.zone_name.length - (a.bin_name.length + a.zone_name.length))
    .slice(0, 20)
  const statuses = ['RECEIVED', 'REVIEWING', 'DONE', 'HELD', 'CANCELLED']
  const results = { DONE: 'NEED_COLLECT', HELD: 'NEED_CHECK' }
  const reason = '오후에 보니 뚜껑이 닫히지 않을 만큼 찼습니다. 주변에 쌓인 것도 있습니다.'
  const longName = '가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바'
  const requests = longest.map((row, at) => {
    const status = statuses[at % statuses.length]
    const done = status === 'DONE' || status === 'HELD'
    return {
      id: 1000 + at,
      bin_id: row.bin_id,
      bin_name: row.bin_name,
      zone_id: row.zone_id,
      zone_name: row.zone_name,
      period_start: period,
      reason,
      status,
      result: results[status] ?? null,
      handle_reason: done ? '현장에 나가 확인한 뒤 수거 순서를 앞으로 당겼습니다.' : null,
      created_at: '2026-12-04 10:15:30',
      handled_at: done || status === 'REVIEWING' ? '2026-12-04 15:42:08' : null,
      version: 1,
      requested: null,
      requester: { id: 5, login_id: 'test_user_long01', display_name: at % 2 ? 'QA C 사용자 unknown' : longName },
      handler: done ? { id: 1, login_id: 'qa_boss', display_name: at % 3 ? '최고관리자' : longName } : null,
    }
  })
  const cancel = { allowed: true, busy: false, busyId: undefined, start: () => {} }
  const tables = [
    // 목록 화면처럼 600px 이하에서 줄마다 카드가 되는 표(cards)로 그린다.
    ['목록(대기 목록 칸 없음)', React.createElement(BinTable, { label: '목록', rows: all, period, canOpen: true, showZone: true, fromList: true, cards: true })],
    [
      '목록(대기 목록 칸 있음)',
      React.createElement(BinTable, { label: '목록', rows: all, period, canOpen: true, showZone: true, fromList: true, cards: true, extra: queueColumn(() => {}) }),
    ],
    ['내 점검 요청', React.createElement(RequestTable, { items: requests, cancel })],
    ['조치 요청 관리 목록', React.createElement(ActionTable, { items: requests, state: { fromList: true, list: '/admin/inspections' } })],
  ]
  // 목록 표는 목록 화면처럼 조건 줄(.split-side) 아래(.split-list의 .split-main)에, 나머지는 본문 바로 아래에 그린다.
  const body = tables
    .map(([name, element]) => {
      const table = `<div data-name="${name}">${renderToStaticMarkup(React.createElement(MemoryRouter, null, element))}</div>`
      return name.startsWith('목록')
        ? `<div class="split split-list"><div class="split-side"><form class="side-form"><div class="list-fields"><div class="field"><label>검색</label><input></div></div></form></div><div class="split-main">${table}</div></div>`
        : table
    })
    .join('')
  // MEASURE_CSS로 다른 styles.css(예: 고치기 전 커밋의 것)를 주면 그것으로 잰다(비교용).
  const css = readFileSync(process.env.MEASURE_CSS ?? join(root, 'src/styles.css'), 'utf8')
  html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head>
<body><div class="shell shell-chat"><header class="topbar"><div class="topbar-row wrap"><span class="brand"><strong>재활용 수거 우선순위</strong></span></div>
<div class="menu-row"><div class="wrap"><nav class="menubar"><a aria-current="page">목록</a></nav></div></div></header>
<main class="main wrap">${body}</main></div></body></html>`
} finally {
  await vite.close()
}

const probe = (list) => `
  const out = ${JSON.stringify(list)}.map((width) => {
    const doc = document.getElementById('w' + width).contentDocument
    const tables = [...doc.querySelectorAll('[data-name]')].map((box) => {
      const wrap = box.querySelector('.table-wrap'); const table = wrap.querySelector('table')
      const heads = [...table.querySelectorAll('th')]; const edge = wrap.getBoundingClientRect().right + 0.5
      const hidden = heads.filter((th) => th.getBoundingClientRect().right > edge).map((th) => th.textContent)
      const rows = [...table.querySelectorAll('tbody tr')].map((tr) => tr.getBoundingClientRect().height)
      // 낱말 안에서 꺾인 곳(화면 QA M-16): 칸 제목·단추·상태·처리 결과 글의 낱말마다 줄 상자가 둘 이상이면 꺾인 것
      const broken = []
      // 칸 제목은 낱말마다 묶은 조각(DataTable HeadText)을 본다.
      for (const el of table.querySelectorAll('th .nobr, td .btn, td .mark, td')) {
        if (el.matches('td') && el.querySelector('*')) continue
        const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()) ?? el.firstChild
        if (!node || node.nodeType !== 3) continue
        const text = node.textContent
        let at = 0
        for (const word of text.split(' ')) {
          if (word) {
            const range = doc.createRange()
            range.setStart(node, at)
            range.setEnd(node, at + word.length)
            const lines = new Set([...range.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)))
            if (lines.size > 1) broken.push(word)
          }
          at += word.length + 1
        }
      }
      // 칸 안 단추의 줄 수(화면 QA 재확인 화면-6: “대기/목록에/담기” 3줄)
      const btnLines = [...table.querySelectorAll('td .btn')].map((btn) => {
        // 단추 안 글 조각(안쪽 span 속 글 포함)을 세로로 겹치는 것끼리 한 줄로 묶어 센다. 요소 상자는 빼고 글만 본다.
        const rects = []
        const walker = doc.createTreeWalker(btn, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const range = doc.createRange()
          range.selectNodeContents(node)
          rects.push(...[...range.getClientRects()].filter((x) => x.width > 0))
        }
        rects.sort((a, b) => a.top - b.top)
        let count = 0
        let bottom = -Infinity
        for (const rect of rects) {
          if (rect.top >= bottom - 1) count += 1
          bottom = Math.max(bottom, rect.bottom)
        }
        return count
      })
      return { name: box.dataset.name, btnMax: btnLines.length ? Math.max(...btnLines) : 0, scroll: wrap.scrollWidth, client: wrap.clientWidth, hidden, broken: [...new Set(broken)],
        rowMax: Math.round(Math.max(...rows)), rowMin: Math.round(Math.min(...rows)),
        cols: heads.map((th) => th.textContent + ':' + Math.round(th.getBoundingClientRect().width)).join(' ') }
    })
    return { width, page: doc.documentElement.scrollWidth, tables }
  })
  document.body.setAttribute('data-out', JSON.stringify(out))`

// 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
const dir = join(root, 'node_modules', '.cache', 'measure-fit-tables')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'tables.html'), html)
const list = widths.length ? widths : [1024, 1280, 390]
const frames = list.map((width) => `<iframe id="w${width}" src="tables.html" style="width:${width}px;height:900px;border:0;display:block"></iframe>`).join('')
const file = join(dir, 'frames.html')
writeFileSync(file, `<!doctype html><html><body style="margin:0">${frames}<script>window.addEventListener('load', () => {${probe(list)}})</script></body></html>`)
let failed = false
try {
  const dom = execFileSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--window-size=1400,1000', `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', `file://${file}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const raw = /data-out="([^"]*)"/.exec(dom)?.[1]
  if (!raw) throw new Error('측정값을 읽지 못함')
  const out = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
  for (const { width, page, tables } of out) {
    console.log(`창 너비 ${width}px (문서 가로 폭 ${page}px${page > width ? ', 페이지가 넓어짐' : ''})`)
    if (page > width) failed = true
    for (const row of tables) {
      const moves = row.scroll > row.client
      console.log(
        `  ${moves ? '옆으로 움직임' : '다 보임'} | ${row.name} | scrollWidth ${row.scroll}px / clientWidth ${row.client}px | 틀 밖 칸 ${row.hidden.length ? row.hidden.join(', ') : '없음'} | 줄 높이 ${row.rowMin}~${row.rowMax}px | 낱말 안 꺾임 ${row.broken.length ? row.broken.join(', ') : '없음'}${row.btnMax ? ` | 단추 글자 최대 ${row.btnMax}줄` : ''}\n    칸 너비 ${row.cols}`,
      )
      if (width >= 1024 && moves) failed = true
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
