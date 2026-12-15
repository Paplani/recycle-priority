// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 E(결과 반영 화면·챗봇 마무리)의 시험.
//   Q-228 올리기의 답을 못 받은 뒤 “지금 상태 확인”으로 보니 새 파일이 오류이고 앞의 통과 파일이 버려졌으면
//         “올라갔습니다” 아래에 버렸다는 글을 경고색으로(설계 5.2절 결과 반영 화면, 요구사항 6절),
//   Q-224 챗봇이 기간 목록을 못 받은 채(Q-173) 글로 물은 숫자 질문에 서버가 “반영된 결과가 없습니다…”로 답하면 그 글(설계 4.7절).
// 규칙 시험은 흉내 fetch(helpers/fakeApi.ts)로 바로 돌리고, 화면 시험은 tests/helpers/recheckEPage.tsx를 vite로 묶어
// 헤드리스 Chrome의 iframe에서 하나씩 연다. Chrome이 없으면 화면 시험은 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { askChatbot } from '../src/api/chatbot.ts'
import { fetchPeriods } from '../src/api/dashboard.ts'
import { MESSAGES } from '../src/api/messages.ts'
import type { Bundle, BundleFile } from '../src/api/results.ts'
import { chatAsk, chatPeriods, isNoResultAnswer, NO_RESULT_ANSWER, showsCondition } from '../src/lib/chatbot.ts'
import { droppedMessage, uploadDropped } from '../src/lib/results.ts'
import { calls, serve, useFakeApi } from './helpers/fakeApi.ts'

useFakeApi()

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [할 일, 너비, 높이]
const opened: [string, number, number][] = [
  ['dropLatest', 1280, 1400],
  ['dropHourly', 1280, 1400],
  ['replaced', 1280, 1400],
  ['firstError', 1280, 1400],
  ['chat', 1280, 900],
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckEPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-e-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 화면이 5개라 그 상한이 다 들어가게 넉넉히 둔다.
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

// 요구사항 6절·설계 5.2절의 글자 그대로
const UPLOADED = '올라갔습니다'
const DROPPED_LATEST = '앞에서 통과한 최신 상태 파일도 버렸습니다. 바른 파일을 다시 올려 주세요'
const DROPPED_HOURLY = '앞에서 통과한 시간대 파일도 버렸습니다. 바른 파일을 다시 올려 주세요'
const NO_RESULT_TEXT = '반영된 결과가 없습니다. 관리자가 결과를 반영하면 볼 수 있습니다.'
const OLD_NO_DATA = '조건에 맞는 데이터가 없습니다'
const LOAD_FAILED = '데이터를 불러오지 못했습니다'

function bundleOf(files: Partial<BundleFile>[]): Bundle {
  return {
    id: 7,
    status: 'WAITING',
    period: null,
    missing_kinds: [],
    files: files.map((one) => ({ status: 'CHECKED', original_name: 'a.xlsx', uploaded_at: '', ...one }) as BundleFile),
  } as unknown as Bundle
}

// ── 규칙: Q-228 ──

test('Q-228: 문구가 확정 글자와 같다', () => {
  assert.equal(MESSAGES.CHECK_UPLOADED, UPLOADED)
  assert.equal(droppedMessage('bin_latest'), DROPPED_LATEST)
  assert.equal(droppedMessage('bin_hourly'), DROPPED_HOURLY)
})

test('Q-228: 지금 상태 확인 뒤 버렸는지는 앞의 통과 파일·새 파일이 오류·앞 파일이 남지 않음으로 본다', () => {
  const passed = bundleOf([{ file_id: 1, kind: 'bin_latest' }, { file_id: 2, kind: 'bin_hourly' }])
  const errorNow = bundleOf([{ file_id: 11, kind: 'bin_latest', status: 'ERROR' }, { file_id: 2, kind: 'bin_hourly' }])
  // 앞 파일이 DISCARDED로 와도, 묶음에서 빠져도 버린 것
  assert.equal(uploadDropped(passed, errorNow, 'bin_latest'), 'bin_latest')
  const discarded = bundleOf([{ file_id: 1, kind: 'bin_latest', status: 'DISCARDED' }, { file_id: 11, kind: 'bin_latest', status: 'ERROR' }])
  assert.equal(uploadDropped(passed, discarded, 'bin_latest'), 'bin_latest')
  // 시간대 칸
  const hourlyError = bundleOf([{ file_id: 1, kind: 'bin_latest' }, { file_id: 12, kind: 'bin_hourly', status: 'ERROR' }])
  assert.equal(uploadDropped(passed, hourlyError, 'bin_hourly'), 'bin_hourly')
  // 새 파일이 통과(앞 파일은 REPLACED): 버렸다는 글 없음
  const replaced = bundleOf([{ file_id: 1, kind: 'bin_latest', status: 'REPLACED' }, { file_id: 13, kind: 'bin_latest' }])
  assert.equal(uploadDropped(passed, replaced, 'bin_latest'), null)
  // 앞에 통과한 파일이 없었음(처음 올림, 앞 파일이 오류였음): 버렸다는 글 없음
  assert.equal(uploadDropped(null, errorNow, 'bin_latest'), null)
  assert.equal(uploadDropped(bundleOf([]), errorNow, 'bin_latest'), null)
  const errorBefore = bundleOf([{ file_id: 5, kind: 'bin_latest', status: 'ERROR' }])
  assert.equal(uploadDropped(errorBefore, errorNow, 'bin_latest'), null)
  // 새 파일이 들어가지 않음(앞 파일 그대로): 버렸다는 글 없음
  assert.equal(uploadDropped(passed, passed, 'bin_latest'), null)
  // 앞의 통과 파일이 그대로 남아 있으면 버린 것이 아님
  const both = bundleOf([{ file_id: 1, kind: 'bin_latest' }, { file_id: 11, kind: 'bin_latest', status: 'ERROR' }])
  assert.equal(uploadDropped(passed, both, 'bin_latest'), null)
  // 종류를 고르지 않은 칸
  assert.equal(uploadDropped(passed, errorNow, ''), null)
})

// ── 규칙: Q-224 + Q-173 (흉내 fetch) ──

/** 화면이 하는 것처럼 기간 목록을 받아 챗봇의 기간을 정한다. */
async function loadPeriods() {
  try {
    return chatPeriods('', await fetchPeriods({}), null)
  } catch (error) {
    return chatPeriods('', undefined, error)
  }
}
const home = { period: '', zone: '' }
const askCalls = () => calls.filter((call) => call.path === '/api/chatbot/ask')
const answerOf = (text: string) => ({ type: 'NO_DATA', text, value: null, unit: null, period: null, questions: null })

test('Q-224: 문구가 확정 글자와 같다', () => {
  assert.equal(NO_RESULT_ANSWER, NO_RESULT_TEXT)
  assert.equal(MESSAGES.LOAD_FAILED, LOAD_FAILED)
})

for (const [name, periodsAnswer] of [
  ['500', { status: 500, body: { code: 'INTERNAL_ERROR', message: '서버 오류', trace_id: 'p500' } }],
  ['연결 끊김', 'cut'],
] as const) {
  test(`Q-224: 기간 목록이 ${name}로 실패한 채 글로 물은 숫자 질문에 서버가 “반영된 결과가 없습니다…”면 그 글을 보이고 “지금 조건” 줄은 없음`, async () => {
    serve({ 'GET /api/periods': periodsAnswer, 'POST /api/chatbot/ask': { status: 200, body: answerOf(NO_RESULT_TEXT) } })
    const periods = await loadPeriods()
    assert.equal(periods.status, 'failed')
    const outcome = await chatAsk({ text: '초과 건수 몇 건?' }, home, periods, askChatbot)
    assert.ok(outcome.kind === 'answer', JSON.stringify(outcome))
    assert.equal(outcome.answer.type, 'NO_DATA')
    assert.equal(outcome.answer.text, NO_RESULT_TEXT)
    assert.equal(showsCondition(outcome.answer), false)
    assert.deepEqual(askCalls().at(-1)?.body, { text: '초과 건수 몇 건?' })
  })
}

test('Q-224: 서버 글의 앞뒤 빈칸은 무시한다', async () => {
  serve({ 'GET /api/periods': 'cut', 'POST /api/chatbot/ask': { status: 200, body: answerOf(`  ${NO_RESULT_TEXT}\n`) } })
  const outcome = await chatAsk({ text: '초과 비율 얼마?' }, home, await loadPeriods(), askChatbot)
  assert.ok(outcome.kind === 'answer')
  assert.equal(isNoResultAnswer(outcome.answer), true)
  assert.equal(showsCondition(outcome.answer), false)
})

test('Q-173 그대로: 기간 목록을 못 받은 채 옛 결과 없음이 오면 “데이터를 불러오지 못했습니다”(추적 ID는 기간 목록의 것)', async () => {
  serve({
    'GET /api/periods': { status: 500, body: { code: 'INTERNAL_ERROR', message: '서버 오류', trace_id: 'p500' } },
    'POST /api/chatbot/ask': { status: 200, body: answerOf(OLD_NO_DATA) },
  })
  const outcome = await chatAsk({ text: '초과 수거함 몇 개야' }, home, await loadPeriods(), askChatbot)
  assert.ok(outcome.kind === 'periodsFailed', JSON.stringify(outcome))
  assert.equal(outcome.error.message, LOAD_FAILED)
  assert.equal(outcome.error.traceId, 'p500')
})

test('Q-173 그대로: 기간 목록을 못 받았으면 질문 목록의 숫자 질문은 서버에 묻지 않는다', async () => {
  serve({ 'GET /api/periods': 'cut', 'POST /api/chatbot/ask': { status: 200, body: answerOf(NO_RESULT_TEXT) } })
  const periods = await loadPeriods()
  calls.length = 0
  const outcome = await chatAsk({ questionId: 'N1', kind: 'NUMBER' }, home, periods, askChatbot)
  assert.ok(outcome.kind === 'periodsFailed')
  assert.equal(askCalls().length, 0)
})

test('Q-224: 기간 목록을 받았을 때의 결과 없음 답은 그대로(Q-224 글은 줄 없음, 옛 글은 줄 있음)', async () => {
  serve({ 'GET /api/periods': { status: 200, body: [] }, 'POST /api/chatbot/ask': { status: 200, body: answerOf(NO_RESULT_TEXT) } })
  const periods = await loadPeriods()
  assert.equal(periods.status, 'none')
  let outcome = await chatAsk({ text: '초과 건수 몇 건?' }, home, periods, askChatbot)
  assert.ok(outcome.kind === 'answer')
  assert.equal(showsCondition(outcome.answer), false)
  serve({ 'GET /api/periods': { status: 200, body: [] }, 'POST /api/chatbot/ask': { status: 200, body: answerOf(OLD_NO_DATA) } })
  outcome = await chatAsk({ text: '초과 건수 몇 건?' }, home, periods, askChatbot)
  assert.ok(outcome.kind === 'answer')
  assert.equal(showsCondition(outcome.answer), true)
})

// ── 화면 ──

for (const [name, dropped] of [
  ['dropLatest', DROPPED_LATEST],
  ['dropHourly', DROPPED_HOURLY],
] as const) {
  test(`화면 Q-228(${name}): 답을 못 받은 뒤 지금 상태 확인 → 새 파일이 오류이고 앞의 통과 파일을 버림: “올라갔습니다” 아래에 버렸다는 글(경고색)`, opts, async () => {
    const out = await outOf(name)
    assert.ok(out.first.state.startsWith('검사를 통과한 파일'), JSON.stringify(out))
    assert.equal(out.after.checked, UPLOADED, JSON.stringify(out.after))
    assert.equal(out.after.checkedRole, 'status')
    assert.equal(out.after.checkedWarn, false)
    assert.equal(out.after.dropped, dropped, JSON.stringify(out.after))
    assert.equal(out.after.droppedWarn, true)
    assert.equal(out.after.droppedRole, 'alert')
    assert.equal(out.after.below, true, JSON.stringify(out.after))
    // 오류 문구 위의 자리(400 답일 때)에는 두 번 나오지 않는다. 저장 경고는 지움(Q-215)
    assert.equal(out.after.oldDropped, false)
    assert.equal(out.after.unknownWarn, false)
    // Q-137 그대로: 새 파일은 오류, 통과한 파일이 없어 미리보기 없음
    assert.ok(out.after.state.startsWith('오류가 있는 파일'), out.after.state)
    assert.equal(out.after.preview, false)
    // 사람이 칸을 바꾸면 사라진다.
    assert.equal(out.afterEdit.dropped, false)
  })
}

test('화면 Q-228: 새 파일이 통과해 앞 파일을 바꿨으면 “올라갔습니다”만(버렸다는 글 없음)', opts, async () => {
  const out = await outOf('replaced')
  assert.equal(out.after.checked, UPLOADED, JSON.stringify(out.after))
  assert.equal(out.after.dropped, null)
  assert.ok(out.after.state.startsWith('검사를 통과한 파일'), out.after.state)
})

test('화면 Q-228: 통과한 파일이 없던 칸에 처음 올린 것이 오류이면 “올라갔습니다”만(버렸다는 글 없음)', opts, async () => {
  const out = await outOf('firstError')
  assert.equal(out.after.checked, UPLOADED, JSON.stringify(out.after))
  assert.equal(out.after.dropped, null)
  assert.ok(out.after.state.startsWith('오류가 있는 파일'), out.after.state)
})

test('화면 Q-224: 기간 목록이 500인 채 글로 숫자 질문 → 서버의 “반영된 결과가 없습니다…”를 보이고 “지금 조건” 줄·다시 시도는 없음. 옛 결과 없음은 Q-173 그대로', opts, async () => {
  const out = await outOf('chat')
  assert.equal(out.periodsAsked >= 1, true, JSON.stringify(out))
  assert.deepEqual(out.q224, { lead: NO_RESULT_TEXT, warn: false, alert: false, subs: [], buttons: [] }, JSON.stringify(out))
  assert.equal(out.old.lead, LOAD_FAILED, JSON.stringify(out.old))
  assert.equal(out.old.warn, true)
  assert.deepEqual(out.old.buttons, ['다시 시도'])
  // 글 질문은 기간 없이 서버에 묻는다.
  assert.deepEqual(out.asked, [{ text: '초과 건수 몇 건?' }, { text: '초과 수거함 몇 개야?' }])
})
