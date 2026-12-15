// 오류·디자인 점검 뒤 사용자 결정(2026-12-09) 화면 B2의 화면 시험: 관리자 “수거 작업 대기 목록”과 목록의 “대기 목록에 담기”.
//   Q-203 고치기·완료의 답을 못 받은 뒤 “지금 상태 확인”(저장됐습니다 / 저장되지 않았습니다… / 확인도 실패하면 경고 아래 한 줄),
//   Q-207 R-40 대기 담기 409 뒤 그 줄의 대기 중 표시만 다시 부르고 쓴 글은 둠, Q-209 R-17 예정일의 잘못된 날짜, 대기 목록 주소의 쪽 번호(Q-206).
// 규칙만 보는 시험은 tests/errorFix2B2.test.ts. 문구는 확정 문구표의 글자 그대로와 견준다.
// 화면 시험은 tests/helpers/errorFix2B2Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다(포커스를 보므로).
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
  ['edit', 1280, 1200],
  ['editDate', 1280, 1200],
  ['done', 1280, 1000],
  ['paging', 1280, 900],
  ['add', 1280, 1400],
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
      rollupOptions: { input: join(root, 'tests/helpers/errorFix2B2Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'error-fix2-b2-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 화면이 5개지만 그 상한이 다 들어가게 넉넉히 둔다.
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
const UNKNOWN = '저장됐는지 알 수 없습니다. 지금 상태를 확인해 주세요'
const SAVED = '저장됐습니다'
const NOT_SAVED = '저장되지 않았습니다. 다시 저장해 주세요'
const CHECK_FAILED = '지금 상태를 불러오지 못했습니다'
const DATE_AGAIN = '날짜를 다시 골라 주세요'
/** 결과를 함께 적어 실패하면 무엇이 보였는지 안다. */
async function outOf(name: string): Promise<Out> {
  const all = await pageOut()
  const out = all[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  return out
}

test('오류점검 R-13·R-22(Q-203): 대기 목록 고치기의 답을 못 받음 → “지금 상태 확인”도 실패하면 경고와 단추는 그대로, 그 아래 한 줄. 경고는 하나만', opts, async () => {
  const out = await outOf('edit')
  // 답을 못 받으면 문구는 그대로(Q-176), 쓴 글은 남음
  assert.deepEqual(out.unknown.alerts, [[UNKNOWN, '지금 상태 확인']], JSON.stringify(out.unknown))
  assert.equal(out.unknown.assignee, '박수거')
  const failed = out.checkFailed
  assert.deepEqual(failed.alerts, [[UNKNOWN, '지금 상태 확인', CHECK_FAILED]], JSON.stringify(failed))
  assert.equal(failed.warnBoxes, 1, JSON.stringify(failed))
  assert.equal(failed.hasNetwork, false, '“서버에 연결할 수 없습니다”가 겹쳐 보임')
  assert.equal(failed.hasRefreshFailed, false, '새로고침 실패 문구가 겹쳐 보임')
  assert.equal(failed.failedBelow, true, '“지금 상태를 불러오지 못했습니다”가 단추 아래 줄이 아님')
  assert.equal(failed.assignee, '박수거')
})

test('오류점검 R-13(Q-203): “지금 상태 확인”을 누르면 경고를 지우고, 보낸 값이 안 들어갔으면 “저장되지 않았습니다. 다시 저장해 주세요”(쓴 글은 둠), 들어갔으면 “저장됐습니다”', opts, async () => {
  const out = await outOf('edit')
  const notSaved = out.notSaved
  assert.deepEqual(notSaved.alerts, [[NOT_SAVED]], JSON.stringify(notSaved))
  assert.equal(notSaved.editOpen, true)
  assert.equal(notSaved.assignee, '박수거')
  assert.deepEqual(out.unknownAgain.alerts, [[UNKNOWN, '지금 상태 확인']], JSON.stringify(out.unknownAgain))
  const saved = out.saved
  assert.deepEqual(saved.alerts, [], JSON.stringify(saved))
  assert.deepEqual(saved.status, [SAVED])
  assert.equal(saved.editOpen, false)
})

test('Q-203: 완료의 답을 못 받은 뒤 “지금 상태 확인”: 확인 실패면 경고 아래 한 줄, 완료로 들어갔으면 경고를 지우고 “저장됐습니다”', opts, async () => {
  const out = await outOf('done')
  assert.deepEqual(out.unknown.alerts, [[UNKNOWN, '지금 상태 확인']], JSON.stringify(out.unknown))
  assert.deepEqual(out.checkFailed.alerts, [[UNKNOWN, '지금 상태 확인', CHECK_FAILED]], JSON.stringify(out.checkFailed))
  assert.equal(out.checkFailed.warnBoxes, 1)
  assert.equal(out.checkFailed.hasRefreshFailed, false)
  assert.deepEqual(out.saved.alerts, [], JSON.stringify(out.saved))
  assert.deepEqual(out.saved.status, [SAVED])
})

test('오류점검 R-17(Q-209): 고치기의 예정일 형식 오류는 칸 아래 “날짜를 다시 골라 주세요”, 빈칸·지난 날짜 문구는 그대로, 첫 틀린 칸으로 포커스', opts, async () => {
  const out = await outOf('editDate')
  assert.deepEqual(out.format.errors, [DATE_AGAIN], JSON.stringify(out.format))
  assert.deepEqual(out.format.alerts, [])
  assert.equal(out.format.focus, 'due_date')
  assert.equal(out.format.assignee, '김수거')
  assert.deepEqual(out.many.errors, ['필수 항목입니다', DATE_AGAIN], JSON.stringify(out.many))
  assert.equal(out.many.focus, 'assignee')
  assert.deepEqual(out.past.errors, ['예정일은 오늘부터 고를 수 있습니다'])
  assert.deepEqual(out.empty.errors, ['필수 항목입니다'])
})

test('오류점검 R-40(Q-207): 대기 담기 409(DUPLICATE_QUEUE) 뒤 목록만 다시 불러 그 줄이 “대기 중”, 쓴 담당자·예정일과 문구는 그대로', opts, async () => {
  const out = await outOf('add')
  const dup = out.dup
  assert.deepEqual(dup.alerts, [['이미 대기 목록에 있습니다']], JSON.stringify(dup))
  assert.equal(dup.assignee, '최수거')
  assert.ok(dup.due.length === 10, JSON.stringify(dup))
  assert.ok(dup.binsGets >= 1, `목록을 다시 부르지 않음: ${JSON.stringify(dup)}`)
  assert.deepEqual(dup.queued, [true], JSON.stringify(dup))
  assert.equal(dup.addButtons, 1)
  assert.equal(dup.formOpen, true)
})

test('오류점검 R-17(Q-209): 대기 담기의 예정일 형식 오류도 칸 아래 “날짜를 다시 골라 주세요”, 예정일 칸으로 포커스', opts, async () => {
  const out = await outOf('add')
  assert.deepEqual(out.date.errors, [DATE_AGAIN], JSON.stringify(out.date))
  assert.deepEqual(out.date.alerts, [])
  assert.equal(out.date.focus, 'due_date')
})

test('Q-206(lib/paging.ts): 대기 목록 주소의 쪽 번호가 마지막 쪽보다 크면 마지막 쪽, 틀리면 1쪽. 문구 없음, 뒤로 가기에 남기지 않음', opts, async () => {
  const out = await outOf('paging')
  assert.deepEqual(out.beyond.params, { page: '3' })
  assert.equal(out.beyond.action, 'REPLACE')
  assert.deepEqual(out.zero, {})
  assert.deepEqual(out.text, {})
  assert.deepEqual(out.minus, { status: 'WAITING' })
  assert.deepEqual(out.good, { page: '2' })
})
