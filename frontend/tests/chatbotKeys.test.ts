// 챗봇 창의 키보드 포커스(NFR-08, 7단계 qa C 실패 1). 실제 Chatbot 조각을 vite로 묶어 헤드리스 Chrome에서 연다.
// 열면 포커스가 창 제목으로 가고, Esc나 “닫기”로 닫으면 “챗봇” 단추로 돌아오는지 본다.
// 질문 단추·보내기 단추·질문 칸으로 물은 뒤에도 포커스가 창 안에 남아 Esc로 닫히는지 본다(7단계 재확인 qa 실패 1).
// 2026-12-08 새 디자인 2: 질문 목록은 “자주 묻는 질문” 단추로 펴고, 질문 단추로 물으면 접힌다(설계 5.3절 챗봇 대화창).
// Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로를 줄 수 있다). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { closesOnKey } from '../src/lib/chatbot.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

test('Esc만 창을 닫는다. 한글을 조합하는 중의 Esc는 닫지 않는다', () => {
  assert.equal(closesOnKey('Escape', false), true)
  assert.equal(closesOnKey('Escape', true), false)
  assert.equal(closesOnKey('Enter', false), false)
  assert.equal(closesOnKey('Esc', false), false)
})

const hasChrome = existsSync(chrome)
let page: Promise<Record<string, unknown>> | undefined
/** 화면은 한 번만 열고 두 시험이 결과를 함께 본다. */
const pageSteps = () => (page ??= runPage())

/** 시험 화면을 한 파일로 묶어 Chrome에서 열고, 화면이 적은 결과를 읽는다. */
async function runPage(): Promise<Record<string, unknown>> {
  const { build } = await import('vite')
  const result = await build({
    root,
    logLevel: 'silent',
    build: {
      write: false,
      emptyOutDir: false,
      modulePreload: false,
      minify: false,
      rollupOptions: { input: join(root, 'tests/helpers/chatbotKeysPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const dir = join(root, 'node_modules', '.cache', 'chatbot-keys-test')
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
        '--virtual-time-budget=10000',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 },
    )
    const raw = /data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&')) as Record<string, unknown>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('챗봇 창: 열면 포커스가 창 제목, Esc·“닫기”로 닫으면 “챗봇” 단추로 돌아온다', { skip: hasChrome ? false : 'Chrome 없음', timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  // 처음 그릴 때는 포커스를 옮기지 않는다.
  assert.equal(steps.hasOpener, true)
  // Q-193: 질문 쓰기 칸은 200자에서 더 써지지 않는다(maxLength).
  assert.equal(steps.maxLength, 200)
  assert.equal(steps.firstFocus, 'BODY')
  // 열면 창 제목으로
  assert.equal(steps.open, true)
  assert.equal(steps.afterOpen, 'title')
  // 제목에서 Esc → 닫히고 단추로
  assert.deepEqual(steps.afterEsc, { open: false, focus: 'opener' })
  // 질문 칸에서 한글 조합 중 Esc → 닫히지 않음, 그다음 Esc → 닫히고 단추로
  assert.deepEqual(steps.afterComposingEsc, { open: true, focus: 'window:INPUT' })
  assert.deepEqual(steps.afterEscInInput, { open: false, focus: 'opener' })
  // “닫기” → 닫히고 단추로
  assert.deepEqual(steps.afterClose, { open: false, focus: 'opener' })
  // 창 밖에서 누른 Esc는 닫지 않는다(옆에 뜬 창, 모달이 아님)
  assert.deepEqual(steps.escOutside, { open: true })
})

/** 포커스가 창 안(제목 포함)에 있는지 */
const inWindow = (focus: unknown) => focus === 'title' || (typeof focus === 'string' && focus.startsWith('window:'))

test('챗봇 창: 질문 단추·보내기 단추·질문 칸으로 물은 뒤에도 포커스가 창 안에 남고 Esc로 닫혀 “챗봇” 단추로 돌아온다', { skip: hasChrome ? false : 'Chrome 없음', timeout: 120_000 }, async () => {
  const steps = await pageSteps()
  // 질문 목록의 질문 단추: 누르면 목록이 접히고, 포커스는 “자주 묻는 질문” 단추로 간다.
  assert.deepEqual(steps.questionButton, { before: 'window:BUTTON', busy: 'window:FAQ', after: 'window:FAQ', faqOpen: false })
  assert.deepEqual(steps.afterQuestionEsc, { open: false, focus: 'opener' })
  // 보내기 단추: 묻는 동안 단추가 꺼지므로 포커스는 대화 영역으로 간다.
  const askButton = steps.askButton as Record<string, unknown>
  assert.equal(askButton.before, 'window:BUTTON')
  assert.equal(askButton.busy, 'window:DIV')
  assert.equal(askButton.after, 'window:DIV')
  assert.deepEqual(steps.afterAskButtonEsc, { open: false, focus: 'opener' })
  // 질문 칸에서 Enter: 질문 칸에 그대로.
  assert.equal(steps.enterBusy, 'window:INPUT')
  assert.equal(steps.enterAfter, 'window:INPUT')
  assert.deepEqual(steps.afterEnterEsc, { open: false, focus: 'opener' })
  // 물은 뒤에도 질문 목록을 다시 펼 수 있다. 펼친 목록의 단추로 또 물으면 목록은 다시 접히고(설계 5.3절) 포커스는 창 안이다.
  assert.deepEqual(steps.reopen, { faqOpen: true, buttonsShown: 2 })
  const reopened = steps.reopenedQuestion as Record<string, unknown>
  assert.equal(reopened.before, 'window:BUTTON')
  assert.ok(inWindow(reopened.busy), `묻는 중 포커스: ${String(reopened.busy)}`)
  assert.ok(inWindow(reopened.after), `답이 온 뒤 포커스: ${String(reopened.after)}`)
  assert.equal(reopened.after, 'window:FAQ')
  assert.equal(steps.reopenedStillOpen, false)
  // 모르는 질문의 답에 붙은 질문 단추
  const unknown = steps.unknownQuestion as Record<string, unknown>
  assert.equal(unknown.before, 'window:BUTTON')
  assert.ok(inWindow(unknown.busy), `묻는 중 포커스: ${String(unknown.busy)}`)
  assert.ok(inWindow(unknown.after), `답이 온 뒤 포커스: ${String(unknown.after)}`)
  assert.deepEqual(steps.afterUnknownEsc, { open: false, focus: 'opener' })
  assert.equal(steps.error, undefined)
})
