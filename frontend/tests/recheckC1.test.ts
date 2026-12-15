// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 C1(조회 화면·챗봇)의 시험.
//   Q-222(재E3-2) 기간 비교에서 한쪽·두 쪽의 유효 관측이 0이면 차이 칸에 “비교할 수 없습니다(…)”, 줄이 없으면 “데이터 없음”이 앞섬,
//   Q-224(재E3-4) 반영된 결과가 하나도 없을 때 챗봇 숫자 질문의 답에는 “지금 조건: …” 줄이 없음(옛 NO_DATA는 그대로),
//   Q-226(재E4-7) 조회 조건 10개면 “지금 조건 저장” 단추를 끄고 안내, 지우면 켜짐, 409 PRESET_LIMIT도 같은 글,
//   재E3-1 390px 목록에서 “조회”가 실패하면 실패 문구가 화면에 보임(결과 표 쪽으로 굴러 가려지지 않음),
//   재E3-6 반영 안 된 기간 주소의 안내(Q-205)는 사람이 새로 “조회”하면 지움.
// 규칙 시험은 바로 돌리고, 화면 시험은 tests/helpers/recheckC1Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다.
// Chrome이 없으면 화면 시험은 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다. 문구는 요구사항 6절의 글자 그대로와 견준다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { CompareSide } from '../src/api/bins.ts'
import type { ChatAnswer } from '../src/api/chatbot.ts'
import { ApiError } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { diffBlockedText } from '../src/lib/bins.ts'
import { NO_RESULT_ANSWER, showsCondition } from '../src/lib/chatbot.ts'
import { presetFull, presetSaveError, showsLimitHint } from '../src/lib/presets.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// 요구사항 6절(516·521·591·597·598행)의 글자 그대로
const BASE_ZERO = '비교할 수 없습니다(고른 기간에 잰 값이 없음)'
const COMPARE_ZERO = '비교할 수 없습니다(비교 기간에 잰 값이 없음)'
const BOTH_ZERO = '비교할 수 없습니다(두 기간 모두 잰 값이 없음)'
const NO_RESULT_TEXT = '반영된 결과가 없습니다. 관리자가 결과를 반영하면 볼 수 있습니다.'
const FULL = '10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.'
const FALLBACK = '그 기간의 결과가 없어 가장 최근 기간을 보여 줍니다.'

// [할 일, 너비, 높이]
const opened: [string, number, number][] = [
  ['compare', 1280, 1000],
  ['fallback', 1280, 1200],
  ['narrow500', 390, 844],
  ['narrow400', 390, 844],
  ['presets', 1280, 1600],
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckC1Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-c1-test')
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

function side(count: number | null, over = 0): CompareSide {
  return {
    period: { start: '2026-11-30 00:00:00', end: '2026-12-01 00:00:00' },
    uploaded_at: '2026-12-01 09:00:00',
    has_data: count !== null,
    over_count: count === null ? null : over,
    measurement_count: count,
    over_rate: null,
  }
}

test('Q-222·Q-224·Q-226: 화면 문구가 확정 글자와 같다', () => {
  assert.equal(MESSAGES.NO_DIFF_BASE, BASE_ZERO)
  assert.equal(MESSAGES.NO_DIFF_COMPARE, COMPARE_ZERO)
  assert.equal(MESSAGES.NO_DIFF_BOTH, BOTH_ZERO)
  assert.equal(NO_RESULT_ANSWER, NO_RESULT_TEXT)
  assert.equal(MESSAGES.PRESET_FULL, FULL)
  assert.equal(MESSAGES.PERIOD_FALLBACK, FALLBACK)
})

test('Q-222: 유효 관측이 0인 쪽에 따라 차이 칸 글이 정해지고, 데이터 없음이 앞선다', () => {
  assert.equal(diffBlockedText(side(0), side(12, 3)), BASE_ZERO)
  assert.equal(diffBlockedText(side(10, 2), side(0)), COMPARE_ZERO)
  assert.equal(diffBlockedText(side(0), side(0)), BOTH_ZERO)
  // 둘 다 잰 값이 있으면 차이를 그대로 보인다.
  assert.equal(diffBlockedText(side(10, 4), side(12, 3)), null)
  // 한쪽에 구역 줄이 없으면(데이터 없음) 다른 쪽이 0이어도 “데이터 없음”이 앞서 차이를 비운다(Q-152·185).
  assert.equal(diffBlockedText(side(null), side(0)), null)
  assert.equal(diffBlockedText(side(0), side(null)), null)
  assert.equal(diffBlockedText(side(0), null), null)
  // 건수를 모르면 0으로 보지 않는다.
  assert.equal(diffBlockedText({ ...side(10), measurement_count: null, has_data: true }, side(12)), null)
})

test('Q-224: 반영된 결과가 하나도 없다는 답에는 “지금 조건” 줄을 보이지 않고, 옛 NO_DATA는 보인다', () => {
  const answer = (type: ChatAnswer['type'], text: string): ChatAnswer => ({ type, text, period: null })
  assert.equal(showsCondition(answer('NO_DATA', NO_RESULT_TEXT)), false)
  assert.equal(showsCondition(answer('NO_DATA', '조건에 맞는 데이터가 없습니다')), true)
  assert.equal(showsCondition(answer('ANSWER', '초과 건수는 9건입니다')), false)
  assert.equal(showsCondition(answer('UNKNOWN', '이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:')), false)
})

test('Q-226: 10개면 단추를 끄고, 409 PRESET_LIMIT는 같은 글로 바꾸며 문의 번호는 둔다', () => {
  assert.equal(presetFull(undefined), false)
  assert.equal(presetFull(9), false)
  assert.equal(presetFull(10), true)
  const limit = new ApiError(409, 'PRESET_LIMIT', { message: '10개까지 저장할 수 있습니다', trace_id: 't-1' })
  const shown = presetSaveError(limit)!
  assert.equal(shown.message, FULL)
  assert.equal(shown.code, 'PRESET_LIMIT')
  assert.equal(shown.status, 409)
  assert.equal(shown.traceId, 't-1')
  const duplicate = new ApiError(409, 'DUPLICATE_PRESET', { message: '이미 있는 이름입니다', field: 'name' })
  assert.equal(presetSaveError(duplicate), duplicate)
  assert.equal(presetSaveError(null), null)
  // 409가 보이는 동안 단추 옆 안내는 숨긴다(같은 글이 두 번 보이지 않음, Q-188).
  assert.equal(showsLimitHint(10, limit), false)
  assert.equal(showsLimitHint(10, null), true)
})

test('화면 Q-222: 기간 비교의 차이 칸(두 기간의 숫자는 그대로)', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).compare!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual(out.PZ001, { base: '초과 0건 · 유효 관측 0건', compare: '초과 3건 · 유효 관측 12건', diff: BASE_ZERO })
  assert.deepEqual(out.PZ002, { base: '초과 2건 · 유효 관측 10건', compare: '초과 0건 · 유효 관측 0건', diff: COMPARE_ZERO })
  assert.deepEqual(out.PZ003, { base: '초과 0건 · 유효 관측 0건', compare: '초과 0건 · 유효 관측 0건', diff: BOTH_ZERO })
  // 고른 기간에 구역 줄이 없고 비교 기간이 0: 데이터 없음이 앞서 차이를 비운다.
  assert.deepEqual(out.PZ004, { base: '고른 기간 데이터 없음', compare: '초과 0건 · 유효 관측 0건', diff: '' })
  // 둘 다 있으면 차이 그대로
  assert.deepEqual(out.PZ005, { base: '초과 4건 · 유효 관측 10건', compare: '초과 3건 · 유효 관측 12건', diff: '+1건 늘어남' })
})

test('화면 재E3-6: 반영 안 된 기간 주소의 안내는 사람이 새로 “조회”하면 사라진다(목록·기간 비교)', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).fallback!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual(out.list, { before: true, after: false, path: '/bins' })
  assert.deepEqual(out.listOther, { after: false })
  assert.deepEqual(out.compare, { before: true, after: false })
})

test('화면 재E3-1: 390px 목록에서 “조회”가 500으로 실패하면 실패 문구가 화면 안에 보인다', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).narrow500!
  assert.equal(out.error, undefined, JSON.stringify(out))
  const narrow = out.narrow
  assert.equal(narrow.width, 390)
  assert.ok(narrow.text.includes('문의 번호: c1-500'), narrow.text)
  // 위에 붙은 띠 아래, 화면 아래 끝 위
  assert.ok(narrow.alertTop >= narrow.bar && narrow.alertBottom <= narrow.innerHeight, JSON.stringify(narrow))
})

test('화면 재E3-1: 390px 목록에서 “조회”가 400(틀린 조건)으로 실패해도 실패 문구가 화면 안에 보인다', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).narrow400!
  assert.equal(out.error, undefined, JSON.stringify(out))
  const narrow = out.narrow
  assert.ok(narrow.text.includes('조회 조건이 올바르지 않습니다'), narrow.text)
  assert.ok(narrow.alertTop >= narrow.bar && narrow.alertBottom <= narrow.innerHeight, JSON.stringify(narrow))
})

test('화면 Q-226: 10개면 단추가 꺼지고 안내, 지우면 켜짐, 다른 창 때문의 409도 같은 글 한 번, 지우면 거둠', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).presets!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual(out.full, { disabled: true, hint: FULL, alert: null, full: 1, count: 10 })
  assert.deepEqual(out.removed, { disabled: false, hint: null, alert: null, full: 0, count: 9 })
  // 409: 오류 문구에 같은 글(문의 번호 줄이 붙음) 한 번, 단추 옆 안내는 없음, 저장 칸은 머무름
  assert.equal(out.limit.posted, 1)
  assert.equal(out.limit.full, 1)
  assert.equal(out.limit.hint, null)
  assert.ok(out.limit.alert.startsWith(FULL), out.limit.alert)
  assert.ok(!out.limit.alert.includes('저장할 수 있습니다10'), out.limit.alert)
  assert.deepEqual(out.afterRemove, { disabled: false, hint: null, alert: null, full: 0, count: 8 })
})
