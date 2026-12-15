// 오류·디자인 점검 뒤 사용자 결정(2026-12-09) 가운데 관리자 “결과 관리” 화면의 화면 시험.
//   Q-202 결과 반영 500의 덧붙임과 문의 번호 줄, Q-207 BUNDLE_REPLACED(404)·묶음 GET의 REPLACED·STALE과 반영 409 STALE_UPLOAD 문구,
//   Q-208 KIND_MISMATCH(파일 하나로 끝나는 오류)·FILE_CONFLICT 한 줄·390px 이유 줄바꿈·“오류가 있는 파일:” 경고색·빠진 수거함 알림,
//   Q-211 미리보기를 올릴 칸·검사 요약 아래 전체 너비로, Q-212 알약 단추 “파일 고르기”와 “고른 파일 없음”.
// 규칙만 보는 시험은 tests/errorFix2B1.test.ts. 문구는 확정 문구표의 글자 그대로와 견준다.
// 화면 시험은 tests/helpers/errorFix2B1Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다(포커스를 보므로).
// Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [할 일, 너비, 높이]
const opened: [string, number, number][] = [
  ['wide', 1280, 1600],
  ['kind', 1280, 1000],
  ['conflict', 390, 1600],
  ['replaced', 1280, 900],
  ['staleGet', 1280, 900],
  ['stale', 1280, 1200],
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
      rollupOptions: { input: join(root, 'tests/helpers/errorFix2B1Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'error-fix2-b1-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 화면이 6개지만 그 상한이 다 들어가게 넉넉히 둔다.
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
const REPLACED = '다른 창에서 결과 화면을 열어 이 창의 파일이 버려졌습니다. 다시 올려 주세요'
const STALE = '다른 관리자가 이 기간을 먼저 반영해, 올린 파일은 버렸습니다.'
const KIND_HOURLY = '고른 결과 종류와 다른 파일입니다(시간대 파일로 보입니다)'
const CONFLICT = '두 파일의 내용이 다릅니다: B001, zone_name (최신 상태 PZ001 / 시간대 PZ002)'
const NONE = '고른 파일 없음'
const WARN = 'rgb(180, 83, 9)'
/** 결과를 함께 적어 실패하면 무엇이 보였는지 안다. */
async function outOf(name: string): Promise<Out> {
  const all = await pageOut()
  const out = all[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  return out
}

test('디자인점검 D-11(Q-212): 파일 칸은 알약 단추 “파일 고르기”와 옆에 “고른 파일 없음”, 진짜 파일 칸은 숨기되 이름·포커스가 있다', opts, async () => {
  const out = await outOf('wide')
  const { before, focus } = out
  assert.deepEqual(before.buttons, ['파일 고르기', '파일 고르기'], JSON.stringify(out))
  assert.deepEqual(before.names, [NONE, NONE], JSON.stringify(out))
  assert.ok(parseFloat(before.buttonRadius) >= 16, `알약 모양이 아님: ${before.buttonRadius}`)
  assert.ok(before.sameRow && before.nameRightOfButton, `이름이 단추 옆에 없음: ${JSON.stringify(before)}`)
  // 눈에는 숨김(1px), 칸 이름 “Excel 파일”과 이어 있고 고른 파일 이름을 함께 읽는다
  assert.ok(before.inputBox.width <= 1 && before.inputBox.height <= 1, JSON.stringify(before.inputBox))
  assert.ok(before.inputLabels.includes('Excel 파일'), JSON.stringify(before.inputLabels))
  assert.ok(before.describedName.includes(NONE), JSON.stringify(before.describedName))
  // 키보드 포커스는 단추에 테두리로 보인다
  assert.equal(focus.active, true)
  assert.equal(focus.outline, 'solid', JSON.stringify(focus))
})

test('디자인점검 D-11(Q-212): 두 파일을 올린 뒤에는 파일 칸을 비워 “고른 파일 없음”', opts, async () => {
  const out = await outOf('wide')
  assert.deepEqual(out.after.names, [NONE, NONE], JSON.stringify(out.after))
})

test('디자인점검 D-5(Q-211): 1280에서 미리보기는 올릴 칸·검사 요약 아래 전체 너비, 반영·취소 줄은 맨 아래', opts, async () => {
  const { after } = await outOf('wide')
  const { upload, summary, preview, bar } = after
  assert.ok(Math.abs(preview.left - upload.left) <= 1 && Math.abs(preview.right - upload.right) <= 1, JSON.stringify(after))
  assert.ok(Math.abs(summary.width - upload.width) <= 1, JSON.stringify(after))
  assert.ok(upload.bottom <= summary.top && summary.bottom <= preview.top && preview.bottom <= bar.top, JSON.stringify(after))
  assert.ok(preview.width >= 1000, `미리보기가 좁음: ${preview.width}`)
})

test('오류점검 R-45(Q-208): 빠진 수거함 알림 뒤에 “빠진 수거함은 대시보드와 목록에 보이지 않습니다.”', opts, async () => {
  const { after } = await outOf('wide')
  assert.deepEqual(after.warnings, ['빠진 수거함: B007 빠진 수거함은 대시보드와 목록에 보이지 않습니다.'])
})

test('오류점검 R-20(Q-202): 결과 반영 500이면 저장 실패 문구 뒤에 “지금 반영된 결과는 그대로입니다.”, 그 아래 문의 번호 줄, 머묾', opts, async () => {
  const { apply500 } = await outOf('wide')
  assert.deepEqual(apply500.lines, [
    '저장하지 못했습니다. 잠시 후 다시 시도하세요. 지금 반영된 결과는 그대로입니다.',
    '문의 번호: t500 (계속 안 되면 이 번호를 관리자에게 알려 주세요)',
  ])
  assert.equal(apply500.traceBelow, true)
  assert.equal(apply500.previewKept, true)
  assert.equal(apply500.applyEnabled, true, JSON.stringify(apply500))
})

test('오류점검 R-1(Q-207): 반영이 404 BUNDLE_REPLACED면 서버 문구로 알리고 칸을 비워 처음부터', opts, async () => {
  const out = await outOf('wide')
  assert.equal(out.replaced404.notice, REPLACED)
  assert.equal(out.replaced404.noticeColor, WARN)
  assert.equal(out.replaced404.preview, false)
  assert.deepEqual(out.replaced404.names, [NONE, NONE])
  assert.deepEqual(
    out.sent.filter((one: string) => one.endsWith('/apply')),
    ['POST /api/admin/results/bundles/7/apply', 'POST /api/admin/results/bundles/7/apply'],
  )
})

test('오류점검 R-1(Q-207): 묶음 GET이 status REPLACED면 같은 문구로 처음부터', opts, async () => {
  const out = await outOf('replaced')
  assert.equal(out.notice, REPLACED)
  assert.equal(out.preview, false)
  assert.deepEqual(out.names, [NONE, NONE])
})

test('오류점검 R-19(Q-207): 묶음 GET이 STALE이거나 반영이 409 STALE_UPLOAD면 “다른 관리자가 이 기간을 먼저 반영해, 올린 파일은 버렸습니다.”', opts, async () => {
  for (const name of ['staleGet', 'stale']) {
    const out = await outOf(name)
    assert.equal(out.notice, STALE, name)
    assert.equal(out.preview, false, name)
  }
})

test('오류점검 R-14(Q-208): KIND_MISMATCH는 파일 칸 아래 서버 문구만, 오류 n건·CSV 없음, 파일을 다시 고름. “오류가 있는 파일:”은 경고색', opts, async () => {
  const out = await outOf('kind')
  assert.equal(out.fieldError, KIND_HOURLY)
  assert.equal(out.fieldErrorFor, true)
  assert.equal(out.rowErrors, false)
  assert.equal(out.csv, false)
  assert.deepEqual(out.otherAlerts, [])
  assert.deepEqual(out.names, [NONE, NONE])
  assert.match(out.state, /^오류가 있는 파일: bin_latest\.xlsx/)
  assert.equal(out.stateColor, WARN)
  assert.equal(out.buttonBorder, WARN)
})

test('오류점검 R-43·R-46(Q-208): 390에서 FILE_CONFLICT 한 건이 줄 오류 표의 한 줄, 이유 칸은 줄바꿈(옆으로 밀지 않음)', opts, async () => {
  const out = await outOf('conflict')
  assert.equal(out.count, '오류 1건')
  assert.deepEqual(out.rows, [['–', 'zone_name', CONFLICT]])
  // 위쪽 문구는 한 번만(줄마다 되풀이하지 않음)
  assert.deepEqual(out.alerts, [CONFLICT])
  assert.equal(out.csv, true)
  assert.ok(out.wrap.scrollWidth <= out.wrap.clientWidth + 1, `옆으로 밀림: ${JSON.stringify(out.wrap)}`)
  assert.ok(out.reason.right <= out.wrapBox.right + 1, JSON.stringify(out))
  assert.ok(out.reason.height >= out.reason.lineHeight * 2, `이유가 줄바꿈되지 않음: ${JSON.stringify(out.reason)}`)
  assert.ok(out.pageWidth <= 390, `화면이 옆으로 넘침: ${out.pageWidth}`)
  assert.match(out.state, /^오류가 있는 파일: bin_hourly\.xlsx/)
  assert.equal(out.stateColor, WARN)
})
