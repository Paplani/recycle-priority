// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 B(결과 반영 화면)의 시험.
//   Q-215(재E5-5) 올리기·반영의 답을 못 받은 뒤 “지금 상태 확인”의 결론과 확인 실패,
//   Q-228 통과한 파일이 있던 칸에 같은 종류를 다시 올려 오류이면 오류 문구 위에 버렸다는 글,
//   재D1-3 통과한 파일이 없으면 빈 “미리보기” 패널을 숨김,
//   재E5-17 FILE_CONFLICT가 한 수거함의 다른 열마다 한 줄, HOUR_INVALID 두 갈래와 키 중복의 앞 행이 오류 표에 서버 글 그대로, 오류 줄 CSV 받기.
// 규칙 시험은 바로 돌리고, 화면 시험은 tests/helpers/recheckBPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다.
// Chrome이 없으면 화면 시험은 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다. 문구는 요구사항 6절의 글자 그대로와 견준다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MESSAGES } from '../src/api/messages.ts'
import type { Bundle, BundleFile } from '../src/api/results.ts'
import { droppedMessage, hasPassed, uploadCheckText, uploadLanded } from '../src/lib/results.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [할 일, 너비, 높이]
const opened: [string, number, number][] = [
  ['upIn', 1280, 1400],
  ['upOut', 1280, 1200],
  ['upFail', 1280, 1200],
  ['applyIn', 1280, 1400],
  ['applyOut', 1280, 1600],
  ['applyFail', 1280, 1600],
  ['dropLatest', 1280, 1400],
  ['dropHourly', 1280, 1400],
  ['rows', 1280, 1400],
  ['conflict', 1280, 1600],
]
type Out = Record<string, any>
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckBPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-b-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    // 포커스를 보므로 화면을 하나씩 연다(함께 열면 다른 화면이 포커스를 가져간다).
    const script = `
      const frames = ${JSON.stringify(opened)}
      const outs = {}
      const next = (index) => {
        if (index >= frames.length) return document.body.setAttribute('data-out', JSON.stringify(outs))
        const [name, width, height] = frames[index]
        const frame = document.createElement('iframe')
        frame.id = name
        frame.src = 'page.html#' + name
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 화면이 12개라 그 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=120000',
        '--window-size=1400,1300',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 240_000, maxBuffer: 16 * 1024 * 1024 },
    )
    const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')) as Record<string, Out>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const opts = { skip, timeout: 300_000 }
/** 결과를 함께 적어 실패하면 무엇이 보였는지 안다. */
async function outOf(name: string): Promise<Out> {
  const all = await pageOut()
  const out = all[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  return out
}

// 요구사항 6절·문구확정_재점검 1절의 글자 그대로
const UPLOADED = '올라갔습니다'
const NOT_UPLOADED = '올라가지 않았습니다. 다시 올려 주세요'
const APPLIED = '반영했습니다 (2026-11-30 00:00:00 ~ 2026-11-30 12:00:00)'
const NOT_APPLIED = '반영되지 않았습니다. 다시 반영해 주세요'
const CHECK_FAILED = '지금 상태를 불러오지 못했습니다'
const UNKNOWN = '저장됐는지 알 수 없습니다. 지금 상태를 확인해 주세요'
const DROPPED_LATEST = '앞에서 통과한 최신 상태 파일도 버렸습니다. 바른 파일을 다시 올려 주세요'
const DROPPED_HOURLY = '앞에서 통과한 시간대 파일도 버렸습니다. 바른 파일을 다시 올려 주세요'
const NONE = '고른 파일 없음'

function bundleOf(files: Partial<BundleFile>[]): Bundle {
  return {
    id: 7,
    status: 'WAITING',
    period: null,
    missing_kinds: [],
    files: files.map((one) => ({ status: 'CHECKED', original_name: 'a.xlsx', uploaded_at: '', ...one }) as BundleFile),
  } as unknown as Bundle
}

// ── 규칙 ──

test('Q-215·Q-228: 화면 문구가 확정 글자와 같다', () => {
  assert.equal(MESSAGES.CHECK_UPLOADED, UPLOADED)
  assert.equal(MESSAGES.CHECK_NOT_UPLOADED, NOT_UPLOADED)
  assert.equal(MESSAGES.CHECK_NOT_APPLIED, NOT_APPLIED)
  assert.equal(MESSAGES.CHECK_FAILED, CHECK_FAILED)
  assert.equal(droppedMessage('bin_latest'), DROPPED_LATEST)
  assert.equal(droppedMessage('bin_hourly'), DROPPED_HOURLY)
  assert.equal(uploadCheckText(true), UPLOADED)
  assert.equal(uploadCheckText(false), NOT_UPLOADED)
})

test('Q-215: 올라갔는지는 다시 불러온 묶음에 그 종류의 파일이 새로 있는지로 본다', () => {
  const none = bundleOf([])
  const latest1 = bundleOf([{ file_id: 1, kind: 'bin_latest' }])
  const latest2 = bundleOf([{ file_id: 2, kind: 'bin_latest', status: 'ERROR' }])
  assert.equal(uploadLanded(null, latest1, 'bin_latest'), true)
  assert.equal(uploadLanded(none, latest1, 'bin_latest'), true)
  assert.equal(uploadLanded(null, none, 'bin_latest'), false)
  // 앞에 있던 같은 파일이 그대로면 안 올라감
  assert.equal(uploadLanded(latest1, latest1, 'bin_latest'), false)
  // 다른 종류만 있으면 안 올라감
  assert.equal(uploadLanded(null, latest1, 'bin_hourly'), false)
  // 오류가 있는 새 파일도 올라간 것(검사는 따로 보임)
  assert.equal(uploadLanded(latest1, latest2, 'bin_latest'), true)
})

test('재D1-3: 통과한 파일이 없으면 미리보기 패널을 그리지 않는다', () => {
  assert.equal(hasPassed(null), false)
  assert.equal(hasPassed(bundleOf([])), false)
  assert.equal(hasPassed(bundleOf([{ file_id: 1, kind: 'bin_latest', status: 'ERROR' }])), false)
  assert.equal(hasPassed(bundleOf([{ file_id: 1, kind: 'bin_latest', status: 'ERROR' }, { file_id: 2, kind: 'bin_hourly' }])), true)
})

// ── 화면 ──

test('Q-215: 올리기의 답을 못 받은 뒤 지금 상태 확인 → 들어감: 경고를 지우고 “올라갔습니다”, 칸을 비움', opts, async () => {
  const out = await outOf('upIn')
  assert.ok(out.before.alerts.some((one: string) => one.startsWith(UNKNOWN)), JSON.stringify(out))
  assert.equal(out.after.checked, UPLOADED, JSON.stringify(out))
  assert.equal(out.after.checkedRole, 'status')
  assert.equal(out.after.checkedWarn, false)
  assert.equal(out.after.warnBoxes, 0, JSON.stringify(out.after))
  assert.equal(out.after.checkButton, false)
  assert.deepEqual(out.after.names, [NONE, NONE])
  assert.equal(out.after.preview, true)
})

test('Q-215·재D1-3: 올리기의 답을 못 받은 뒤 지금 상태 확인 → 안 들어감: 경고를 지우고 “올라가지 않았습니다…”, 파일은 남고 빈 미리보기는 없음', opts, async () => {
  const out = await outOf('upOut')
  assert.equal(out.after.checked, NOT_UPLOADED, JSON.stringify(out))
  assert.equal(out.after.checkedRole, 'alert')
  assert.deepEqual(out.after.alerts, [NOT_UPLOADED], JSON.stringify(out.after))
  assert.equal(out.after.warnBoxes, 1)
  assert.equal(out.after.checkButton, false)
  assert.deepEqual(out.after.names, ['bin_latest.xlsx', NONE])
  assert.equal(out.after.uploadEnabled, true)
  assert.equal(out.after.preview, false)
})

test('Q-215: 올리기 뒤 지금 상태 확인도 실패하면 경고와 단추를 두고 그 아래 “지금 상태를 불러오지 못했습니다”(경고 하나)', opts, async () => {
  const out = await outOf('upFail')
  assert.equal(out.after.checkButton, true, JSON.stringify(out))
  assert.equal(out.after.checkFailed, CHECK_FAILED)
  assert.equal(out.after.warnBoxes, 1, JSON.stringify(out.after))
  assert.ok(out.after.alerts[0].startsWith(UNKNOWN), JSON.stringify(out.after))
  assert.equal(out.after.checked, '')
})

test('Q-215: 반영의 답을 못 받은 뒤 지금 상태 확인 → 반영됨: 지금 글자 “반영했습니다 (기간)” 그대로', opts, async () => {
  const out = await outOf('applyIn')
  assert.ok(out.before.alerts.some((one: string) => one.startsWith(UNKNOWN)), JSON.stringify(out))
  assert.equal(out.before.applyEnabled, false)
  assert.equal(out.after.notice, APPLIED, JSON.stringify(out.after))
  assert.equal(out.after.warnBoxes, 0)
  assert.equal(out.after.bar, false)
})

test('Q-215: 반영의 답을 못 받은 뒤 지금 상태 확인 → 반영 안 됨: 경고를 지우고 “반영되지 않았습니다. 다시 반영해 주세요”, 반영 단추가 켜짐', opts, async () => {
  const out = await outOf('applyOut')
  assert.equal(out.after.checked, NOT_APPLIED, JSON.stringify(out.after))
  assert.deepEqual(out.after.alerts, [NOT_APPLIED], JSON.stringify(out.after))
  assert.equal(out.after.checkButton, false)
  assert.equal(out.after.applyEnabled, true)
  assert.equal(out.after.cancelEnabled, true)
  assert.equal(out.after.notice, '')
})

test('Q-215: 반영 뒤 지금 상태 확인도 실패하면 경고와 단추를 두고 그 아래 “지금 상태를 불러오지 못했습니다”(경고 하나)', opts, async () => {
  const out = await outOf('applyFail')
  assert.equal(out.after.checkButton, true, JSON.stringify(out.after))
  assert.equal(out.after.checkFailed, CHECK_FAILED)
  assert.equal(out.after.warnBoxes, 1, JSON.stringify(out.after))
  assert.equal(out.after.checked, '')
  assert.equal(out.after.applyEnabled, false)
})

test('Q-228·재D1-3: 통과한 최신 상태 칸에 틀린 파일을 다시 올리면 오류 문구 위에 버렸다는 글, 미리보기 패널은 숨김', opts, async () => {
  const out = await outOf('dropLatest')
  assert.equal(out.first.preview, true, JSON.stringify(out))
  assert.equal(out.second.dropped, DROPPED_LATEST, JSON.stringify(out.second))
  assert.equal(out.second.droppedWarn, true)
  assert.equal(out.second.aboveAll, true, JSON.stringify(out.second))
  assert.ok(out.second.errorTexts.some((one: string) => one.includes('적재율은 0~100이어야 합니다')), JSON.stringify(out.second))
  assert.equal(out.second.preview, false)
  assert.equal(out.second.summary, false)
  assert.ok(out.second.state.startsWith('오류가 있는 파일'), out.second.state)
  assert.equal(out.afterEdit.dropped, false)
})

test('Q-228: 통과한 시간대 칸에 틀린 파일을 다시 올리면 오류 문구 위에 “앞에서 통과한 시간대 파일도 버렸습니다…”', opts, async () => {
  const out = await outOf('dropHourly')
  assert.equal(out.second.dropped, DROPPED_HOURLY, JSON.stringify(out.second))
  assert.equal(out.second.aboveAll, true, JSON.stringify(out.second))
  assert.equal(out.second.preview, false)
})

test('재E5-17·Q-227: 시간대 두 갈래와 키 중복의 앞 행이 오류 표에 서버 글 그대로, 처음 올린 칸이면 버렸다는 글 없음, 오류 줄 CSV 받기', opts, async () => {
  const out = await outOf('rows')
  assert.equal(out.count, '오류 3건', JSON.stringify(out))
  assert.deepEqual(out.rows, [
    ['3', 'hour_start', '시간대가 기간 밖입니다'],
    ['4', 'hour_start', '시간대는 정시여야 합니다'],
    ['5', 'hour_start', '결과 키가 겹칩니다(2행과 같음)'],
  ])
  assert.equal(out.dropped, false)
  assert.equal(out.preview, false)
  assert.equal(out.csv, true)
  assert.deepEqual(out.csvSent, ['GET /api/admin/results/files/21/errors.csv'])
  assert.deepEqual(out.downloads, ['오류줄_bin_hourly.csv'])
})

test('재E5-17: FILE_CONFLICT는 한 수거함의 다른 열마다 한 줄(bin_id로 합치지 않음), 오류 줄 CSV 받기', opts, async () => {
  const out = await outOf('conflict')
  assert.equal(out.count, '오류 4건', JSON.stringify(out))
  assert.deepEqual(out.rows, [
    ['–', 'zone_id', '두 파일의 내용이 다릅니다: B001, zone_id (최신 상태 PZ001 / 시간대 PZ002)'],
    ['–', 'zone_name', '두 파일의 내용이 다릅니다: B001, zone_name (최신 상태 운정1동 / 시간대 운정2동)'],
    ['–', 'bin_name', '두 파일의 내용이 다릅니다: B001, bin_name (최신 상태 수거함 1 / 시간대 수거함 9)'],
    ['–', 'bin_name', '두 파일의 내용이 다릅니다: B002, bin_name (최신 상태 수거함 2 / 시간대 수거함 8)'],
  ])
  assert.equal(out.csv, true)
  assert.deepEqual(out.csvSent, ['GET /api/admin/results/files/9/errors.csv'])
  assert.deepEqual(out.downloads, ['오류줄_bin_hourly.csv'])
})
