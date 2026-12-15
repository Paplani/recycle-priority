// 화면 QA 재확인2 P1을 잰다(확인용. 시험 명령은 아님): 실제 결과 CSV의 수거함 전부를 실제 수거함 상세(사용자 화면)에 그려,
// 시간대 차트의 값 글자가 꺾은선 선분·경보 기준선·다른 값 글자·점과 겹치는 수를 창 너비마다 센다.
// tools/measure-qa5-page.tsx를 vite로 한 파일로 묶어 헤드리스 Chrome에서 창 너비마다 iframe으로 연다.
// 쓰는 법: node tools/measure-qa5.mjs [날짜 폴더 이름(기본 2026-11-29)] [결과 JSON 파일]
//   날짜 폴더는 ../docs/syncbox/<날짜>/bin_hourly.csv·bin_latest.csv. 서버·로그인·DB가 필요 없다. Chrome이 없으면 CHROME 환경 변수로 경로를 준다.
//   재는 법은 화면 QA 9묶음(chart9.js)과 같다: line·ref는 글자 상자에 선이 닿거나 지나감, lineT·refT는 상자를 2px 줄여도 지나감.
//   side는 글자 가운데가 그 점과 기준선의 다른 쪽에 있음(재확인2 화면-3).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const day = process.argv[2] ?? '2026-11-29'
const outFile = process.argv[3]

/** 따옴표로 싼 CSV(SYNCBOX가 내보낸 모양)를 줄마다 객체로 */
function readCsv(file) {
  const lines = readFileSync(file, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/)
  // 모든 칸이 따옴표로 싸여 있고 칸 안에 따옴표·쉼표가 없다(결과 CSV의 모양)
  const split = (line) => line.slice(1, -1).split('","')
  const head = split(lines[0])
  return lines.slice(1).map((line) => Object.fromEntries(split(line).map((value, at) => [head[at], value])))
}
const two = (value) => (value === '' ? null : Number(value).toFixed(2))
const folder = join(root, '..', 'docs', 'syncbox', day)
const latest = new Map(readCsv(join(folder, 'bin_latest.csv')).map((row) => [row.bin_id, row]))
const bins = new Map()
for (const row of readCsv(join(folder, 'bin_hourly.csv'))) {
  if (!bins.has(row.bin_id)) {
    bins.set(row.bin_id, {
      bin_id: row.bin_id,
      bin_name: row.bin_name,
      zone_id: row.zone_id,
      zone_name: row.zone_name,
      threshold_pct: two(latest.get(row.bin_id)?.threshold_pct ?? '80'),
      period: { start: row.period_start, end: row.period_end },
      points: [],
    })
  }
  bins.get(row.bin_id).points.push({
    hour_start: row.hour_start,
    measurement_count: Number(row.measurement_count),
    over_count: Number(row.over_count),
    avg_fill_pct: two(row.avg_fill_pct),
  })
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
    rollupOptions: { input: join(root, 'tools/measure-qa5-page.tsx'), output: { codeSplitting: false } },
  },
})
const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
if (!entry) throw new Error('묶은 파일이 없음')

// 390은 휴대폰 너비. 1024·1440은 그 사이와 넓은 창도 함께 본다.
// [창 너비, 창 높이, 챗봇을 열지]. 챗봇을 연 900은 작업 칸 320px로 차트가 가장 좁다.
const frames = [[1280, 800, false], [390, 844, false], [1024, 800, false], [1440, 900, false], [900, 900, true]]

const dir = join(root, 'node_modules', '.cache', 'measure-qa5')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
try {
  writeFileSync(join(dir, 'page.js'), entry.code)
  const cssFile = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  const css = cssFile ? String(cssFile.source) : readFileSync(join(root, 'src/styles.css'), 'utf8')
  writeFileSync(
    join(dir, 'page.html'),
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div><script>window.__BINS=${JSON.stringify([...bins.values()])}</script><script type="module" src="page.js"></script></body></html>`,
  )
  const iframes = frames
    .map(([width, height, chat], at) => `<iframe id="f${at}" src="page.html${chat ? '#chat' : ''}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>`)
    .join('')
  const script = `
    const count = ${frames.length};
    const tick = () => {
      const outs = [...Array(count).keys()].map((at) => document.getElementById('f' + at).contentDocument?.body?.getAttribute('data-out'))
      if (outs.every(Boolean)) document.body.setAttribute('data-out', '[' + outs.join(',') + ']')
      else setTimeout(tick, 500)
    }
    window.addEventListener('load', () => setTimeout(tick, 1000))`
  const file = join(dir, 'frames.html')
  writeFileSync(file, `<!doctype html><html><body style="margin:0">${iframes}<script>${script}</script></body></html>`)
  const dom = execFileSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--virtual-time-budget=120000', '--window-size=1500,1000', `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', `file://${file}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 300_000, maxBuffer: 64 * 1024 * 1024 },
  )
  const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
  if (!raw) throw new Error('측정값을 읽지 못함')
  const out = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>'))
  if (outFile) writeFileSync(outFile, JSON.stringify(out))
  for (const { width, results } of out) {
    const sum = (key) => results.reduce((total, one) => total + (one[key]?.length ?? 0), 0)
    const widths = [...new Set(results.map((one) => one.svgW))]
    console.log(
      `${width}: 수거함 ${results.length}, 값 글자 ${results.reduce((t, one) => t + (one.n ?? 0), 0)}, 차트 폭 ${Math.min(...widths)}~${Math.max(...widths)}px,`,
      `선분 ${sum('line')}(2px 안 ${sum('lineT')}), 기준선 ${sum('ref')}(2px 안 ${sum('refT')}), 글자끼리 ${sum('pairs')}, 점 ${sum('dot')}, 눈금 글자 ${sum('axis')}, 차트 밖 ${sum('outside')}, 기준선 반대쪽 ${sum('side')}, 오류 ${results.filter((one) => one.err).length}, 테두리 ${results.find((one) => one.halo)?.halo}`,
    )
    for (const one of results) {
      if (one.line?.length || one.ref?.length || one.pairs?.length || one.dot?.length || one.axis?.length || one.outside?.length || one.side?.length) {
        console.log(`   ${one.bin} 선분 ${JSON.stringify(one.line)} 2px안 ${JSON.stringify(one.lineT)} 기준선 ${JSON.stringify(one.ref)} 2px안 ${JSON.stringify(one.refT)} 글자끼리 ${JSON.stringify(one.pairs)} 점 ${JSON.stringify(one.dot)} 눈금 ${JSON.stringify(one.axis)} 밖 ${JSON.stringify(one.outside)} 반대쪽 ${JSON.stringify(one.side)}`)
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
