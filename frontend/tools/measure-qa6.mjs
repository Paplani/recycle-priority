// 화면 QA 재확인2 P2를 잰다(확인용. 시험 명령은 아님): 챗봇을 연 좁은 창(900·1024)과 넓은 창의 대시보드에서 차트 두 개의 배치,
// 시간대 차트 폭·가로축 시각 글자 겹침, 수거함 고르기 칸, 구역 막대 이름 잘림.
// tools/measure-qa6-page.tsx를 vite로 한 파일로 묶어 헤드리스 Chrome에서 창 너비마다 iframe으로 연다.
// 쓰는 법: node tools/measure-qa6.mjs [날짜 폴더 이름(기본 2026-11-29)]   (MEASURE_CSS=<파일>이면 그 CSS로 잰다: 고치기 전 CSS와 견줄 때)
//   값은 ../docs/syncbox/<날짜>/bin_hourly.csv·bin_latest.csv에서 만든다. 서버·로그인·DB가 필요 없다. Chrome이 없으면 CHROME 환경 변수로 경로를 준다.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const day = process.argv[2] ?? '2026-11-29'

function readCsv(file) {
  const lines = readFileSync(file, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/)
  // 모든 칸이 따옴표로 싸여 있고 칸 안에 따옴표·쉼표가 없다(결과 CSV의 모양)
  const split = (line) => line.slice(1, -1).split('","')
  const head = split(lines[0])
  return lines.slice(1).map((line) => Object.fromEntries(split(line).map((value, at) => [head[at], value])))
}
const two = (value) => (value === '' ? null : Number(value).toFixed(2))
const folder = join(root, '..', 'docs', 'syncbox', day)
const hourly = readCsv(join(folder, 'bin_hourly.csv'))
const latest = readCsv(join(folder, 'bin_latest.csv'))
const period = { start: hourly[0].period_start, end: hourly[0].period_end }
const U = '2026-12-01 09:00:00'

// 구역별 초과 건수(시간대 결과의 합)
const zoneMap = new Map()
for (const row of hourly) {
  const zone = zoneMap.get(row.zone_id) ?? { zone_id: row.zone_id, zone_name: row.zone_name, over_count: 0, measurement_count: 0, over_rate: null }
  zone.over_count += Number(row.over_count)
  zone.measurement_count += Number(row.measurement_count)
  zoneMap.set(row.zone_id, zone)
}
const zones = [...zoneMap.values()]
  .map((zone) => ({ ...zone, over_rate: zone.measurement_count ? ((zone.over_count * 100) / zone.measurement_count).toFixed(2) : null }))
  .sort((a, b) => b.over_count - a.over_count || a.zone_id.localeCompare(b.zone_id))
const rows = latest.map((row, at) => ({
  rank: at + 1,
  bin_id: row.bin_id,
  bin_name: row.bin_name,
  zone_id: row.zone_id,
  zone_name: row.zone_name,
  bin_type: row.bin_type,
  fill_pct: two(row.fill_pct),
  threshold_pct: two(row.threshold_pct),
  over_by: row.is_over_threshold === '1' ? (Number(row.fill_pct) - Number(row.threshold_pct)).toFixed(2) : null,
  measured_at: row.measured_at || null,
  days_ago: null,
  last_collected_at: row.last_collected_at || null,
  state: row.fill_pct === '' ? 'UNKNOWN' : row.is_over_threshold === '1' ? 'OVER' : 'NORMAL',
}))
const ranked = [...rows].sort((a, b) => (b.over_by === null ? -1 : Number(b.over_by)) - (a.over_by === null ? -1 : Number(a.over_by)))
const first = ranked[0]
const over = rows.filter((row) => row.state === 'OVER').length
const unknown = rows.filter((row) => row.state === 'UNKNOWN').length
const measurement = zones.reduce((total, zone) => total + zone.measurement_count, 0)
const overCount = zones.reduce((total, zone) => total + zone.over_count, 0)
const main = {
  result_state: 'OK',
  period,
  uploaded_at: U,
  kpi: { over_bins: over, over_count: overCount },
  measurement_count: measurement,
  over_rate: measurement ? ((overCount * 100) / measurement).toFixed(2) : null,
  states: { over, normal: rows.length - over - unknown, unknown, total: rows.length },
  zones,
  recommended: ranked.slice(0, 5),
  bins: rows.map((row) => ({ bin_id: row.bin_id, bin_name: row.bin_name })),
  default_bin_id: first.bin_id,
}
const trend = {
  result_state: 'OK',
  period,
  uploaded_at: U,
  bin: { bin_id: first.bin_id, bin_name: first.bin_name },
  threshold_pct: first.threshold_pct,
  points: hourly
    .filter((row) => row.bin_id === first.bin_id)
    .map((row) => ({ hour_start: row.hour_start, measurement_count: Number(row.measurement_count), over_count: Number(row.over_count), avg_fill_pct: two(row.avg_fill_pct) })),
}
const dash = {
  main,
  trend,
  periods: [{ ...period, uploaded_at: U }],
  zones: { result_state: 'OK', period, uploaded_at: U, zones: zones.map(({ zone_id, zone_name }) => ({ zone_id, zone_name })) },
}

const result = await build({
  root,
  logLevel: 'silent',
  build: {
    write: false,
    emptyOutDir: false,
    modulePreload: false,
    minify: false,
    assetsInlineLimit: 1_000_000,
    rollupOptions: { input: join(root, 'tools/measure-qa6-page.tsx'), output: { codeSplitting: false } },
  },
})
const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
if (!entry) throw new Error('묶은 파일이 없음')

// [이름, 창 너비, 창 높이, 챗봇을 열지]
const frames = [
  ['900 챗봇 열림', 900, 1400, true],
  ['1024 챗봇 열림', 1024, 1400, true],
  ['1280 챗봇 열림', 1280, 1400, true],
  ['1366 챗봇 열림', 1366, 1400, true],
  ['1280', 1280, 1400, false],
  ['1024', 1024, 1400, false],
  ['390', 390, 1400, false],
]

const dir = join(root, 'node_modules', '.cache', 'measure-qa6')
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
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div><script>window.__DASH=${JSON.stringify(dash)}</script><script type="module" src="page.js"></script></body></html>`,
  )
  const iframes = frames
    .map(([name, width, height], at) => `<iframe id="f${at}" title="${name}" src="page.html" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>`)
    .join('')
  const script = `
    const frames = ${JSON.stringify(frames)};
    window.addEventListener('load', () => {
      setTimeout(() => {
        frames.forEach(([, , , chat], at) => { if (chat) document.getElementById('f' + at).contentDocument.querySelector('.chatbot-open')?.click() })
        setTimeout(() => frames.forEach((frame, at) => document.getElementById('f' + at).contentWindow.__remount()), 1000)
        setTimeout(() => {
          const out = frames.map(([name], at) => {
            const win = document.getElementById('f' + at).contentWindow
            try { return { name, ...win.__measure() } } catch (error) { return { name, error: String(error) } }
          })
          document.body.setAttribute('data-out', JSON.stringify(out))
        }, 4000)
      }, 2500)
    })`
  const file = join(dir, 'frames.html')
  writeFileSync(file, `<!doctype html><html><body style="margin:0">${iframes}<script>${script}</script></body></html>`)
  const dom = execFileSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--virtual-time-budget=30000', '--window-size=1400,1000', `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', `file://${file}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000, maxBuffer: 64 * 1024 * 1024 },
  )
  const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
  if (!raw) throw new Error('측정값을 읽지 못함')
  const out = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>'))
  for (const one of out) console.log(JSON.stringify(one))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
