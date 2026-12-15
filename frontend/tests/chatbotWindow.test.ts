// 챗봇 대화창의 동작(2026-12-08 새 디자인 2, 설계 5.2절 챗봇·5.3절 챗봇 대화창, FR-26, 요구사항 6절 챗봇 줄).
// tests/helpers/chatbotWindowPage.tsx를 vite로 묶어 헤드리스 Chrome에서 열고, 화면이 적은 결과를 본다.
// Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로를 줄 수 있다). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const hasChrome = existsSync(chrome)
const skip = hasChrome ? false : 'Chrome 없음'

let page: Promise<Record<string, any>> | undefined
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
const pageSteps = () => (page ??= runPage())

async function runPage(): Promise<Record<string, any>> {
  const { build } = await import('vite')
  const result = await build({
    root,
    logLevel: 'silent',
    build: {
      write: false,
      emptyOutDir: false,
      modulePreload: false,
      minify: false,
      rollupOptions: { input: join(root, 'tests/helpers/chatbotWindowPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const dir = join(root, 'node_modules', '.cache', 'chatbot-window-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const file = join(dir, 'page.html')
    writeFileSync(file, '<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>')
    const dom = execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--allow-file-access-from-files',
        // 단계마다 요소가 나타날 때까지 5초까지 기다린다. 그 상한이 들어가게 넉넉히 둔다.
        '--virtual-time-budget=30000',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 90_000 },
    )
    const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')) as Record<string, any>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const GREETING = '정해진 질문에 답합니다.'

test('챗봇 대화창: 처음엔 인사 말풍선만 있고 질문 목록은 숨어 있다', { skip, timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  assert.equal(steps.error, undefined, JSON.stringify(steps))
  assert.equal(steps.openerName, '챗봇')
  const first = steps.first
  assert.equal(first.bots, 1)
  assert.deepEqual(first.mine, [])
  assert.ok(first.greeting.includes(GREETING), first.greeting)
  assert.ok(first.greeting.includes('대화는 저장하지 않으며 창을 닫으면 사라집니다.'), first.greeting)
  assert.equal(first.faqHidden, true)
  assert.equal(first.faqExpanded, 'false')
})

test('챗봇 대화창: “자주 묻는 질문”을 누르면 질문 11개가 뜻 5·필터 3·숫자 3 묶음으로 보이고, 다시 누르면 접힌다', { skip, timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  const opened = steps.faqOpened
  assert.equal(opened.faqHidden, false)
  assert.equal(opened.faqExpanded, 'true')
  assert.deepEqual(opened.groups, [
    { name: '뜻', count: 5 },
    { name: '필터', count: 3 },
    { name: '숫자', count: 3 },
  ])
  assert.equal(opened.shown, 11)
  const closed = steps.faqClosed
  assert.equal(closed.faqHidden, true)
  assert.equal(closed.faqExpanded, 'false')
  assert.equal(closed.shown, 0)
})

test('챗봇 대화창: 질문 단추를 누르면 내 말풍선과 “…”이 생기고 목록이 접히며, 숫자 답은 값·단위·기준 기간을 보인다', { skip, timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  const busy = steps.numberBusy
  assert.deepEqual(busy.mine, ['초과 비율은 몇 %인가요?'])
  assert.equal(busy.typing, true)
  assert.equal(busy.typingText, '…')
  assert.equal(busy.faqHidden, true)
  const done = steps.numberAnswer
  assert.equal(done.typing, false)
  assert.equal(done.faqHidden, true)
  assert.equal(done.bots, 2) // 인사 + 답
  // 질문 번호와 화면의 기간으로 묻는다
  assert.deepEqual(done.body, { question_id: 'NUMBER_OVER_RATE', period_start: '2026-11-30 00:00:00' })
  assert.ok(done.bot.text.startsWith('초과 비율입니다.'), done.bot.text)
  // 비율은 소수 둘째 자리(대시보드와 같은 값)
  assert.equal(done.bot.value, '17.36%')
  assert.equal(done.bot.period, '기간 2026-11-30 00:00:00 ~ 2026-11-30 12:00:00 (끝 시각은 빼고 셈)')
  // 뜻 질문: 글 답, 값 상자 없음
  const meaning = steps.meaningAnswer
  assert.deepEqual(meaning.mine, ['초과 비율은 몇 %인가요?', '미확인은 무슨 뜻인가요?'])
  assert.equal(meaning.faqHidden, true)
  assert.equal(meaning.bot.text, 'MEANING_UNKNOWN 답입니다.')
  assert.equal(meaning.bot.value, '')
})

test('챗봇 대화창: 모르는 질문에는 “이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:”(요구사항 6절, 쌍점 하나)와 질문 11개 단추', { skip, timeout: 120_000 }, async () => {
  const unknown = (await pageSteps()).unknown
  assert.equal(unknown.mine.at(-1), '모름')
  assert.ok(unknown.bot.text.startsWith('이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:'), unknown.bot.text)
  // 서버 글을 그대로 보이고 뒤에 쌍점이나 마침표를 더 붙이지 않는다(실제 앱 점검 낮음 L-4)
  assert.equal(unknown.bot.lead, '이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:')
  assert.equal(unknown.bot.buttons.length, 11)
  assert.equal(unknown.bot.value, '')
})

test('챗봇 대화창: 결과 없음·조회 실패(다시 시도)·403(다시 시도 없음)은 요구사항 6절 문구 그대로 말풍선에', { skip, timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  // 결과 없음: 문구와 지금 조건
  assert.ok(steps.noData.text.startsWith('조건에 맞는 데이터가 없습니다'), steps.noData.text)
  assert.ok(steps.noData.text.includes('지금 조건: '), steps.noData.text)
  assert.equal(steps.noData.alert, false)
  // 조회 실패(500): 서버 글이 아니라 6절 문구, 추적 ID, 다시 시도
  const failed = steps.failed
  assert.equal(failed.alert, true)
  assert.equal(failed.warn, true)
  assert.ok(failed.text.startsWith('데이터를 불러오지 못했습니다'), failed.text)
  assert.ok(!failed.text.includes('서버 안의 글'), failed.text)
  assert.ok(failed.text.includes('trace-500'), failed.text)
  assert.deepEqual(failed.buttons, ['다시 시도'])
  // 다시 시도하면 내 말을 다시 적지 않고 답을 받는다
  assert.equal(steps.retried.mine, failed.mine)
  assert.equal(steps.retried.text, '다시 물어 받은 답입니다.')
  // 403: 문구만, 다시 시도 없음
  const forbidden = steps.forbidden
  assert.equal(forbidden.alert, true)
  assert.ok(forbidden.text.startsWith('권한이 없습니다'), forbidden.text)
  assert.deepEqual(forbidden.buttons, [])
})

test('챗봇 대화창: Esc·닫기로 닫히고 포커스가 둥근 단추로 가며, 닫았다 열면 대화가 지워져 인사만 남는다', { skip, timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  assert.deepEqual(steps.afterEsc, { open: false, focusOpener: true, expanded: 'false' })
  const reopened = steps.reopened
  assert.equal(reopened.bots, 1)
  assert.deepEqual(reopened.mine, [])
  assert.equal(reopened.faqHidden, true)
  assert.equal(reopened.typing, false)
  assert.deepEqual(steps.afterClose, { open: false, focusOpener: true })
})

test('챗봇 단추: 실제 화면 틀에서 관리자 화면에는 없고 사용자 화면에는 있다', { skip, timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  assert.deepEqual(steps.admin, { shellAdmin: true, opener: 0 })
  assert.deepEqual(steps.user, { shellAdmin: false, opener: 1 })
})
