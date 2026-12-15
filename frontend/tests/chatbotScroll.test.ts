// 챗봇 대화창이 새 말이 올 때 굴리는 위치(설계 5.3절 챗봇 대화창, 2026-12-08 사용자 결정).
//   새 답이 오면 내 질문이 대화 칸 위쪽에 오게 굴린다. 답이 짧으면 맨 아래까지 다 보이고, 길면 답의 첫 줄부터 보인다.
//   고치기 전에는 늘 맨 아래로 굴러, 모르는 질문의 답(“이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:”와 질문 단추 11개)에서 내 질문과 첫 글이 위로 밀려 안 보였다.
// tests/helpers/chatbotScrollPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe(1280×800 떠 있는 창, 390×667·390×844 전체 화면 창)에서 연다.
// 390×667·390×844 모두 모르는 질문 답이 대화 칸보다 길어 내 질문이 위쪽에 온다(질문 단추 44px, Q-231). 짧은 답은 숫자 답으로 본다.
// Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로를 줄 수 있다). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [이름, 너비, 높이, 기다릴 ms]
const frames: [string, number, number, number][] = [
  ['wide', 1280, 800, 300],
  ['narrow', 390, 667, 600],
  ['narrowTall', 390, 844, 900],
]

let page: Promise<Record<string, Record<string, any>>> | undefined
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
const pageOut = () => (page ??= runPage())

async function runPage(): Promise<Record<string, Record<string, any>>> {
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
      rollupOptions: { input: join(root, 'tests/helpers/chatbotScrollPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'chatbot-scroll-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    const iframes = frames
      .map(([name, width, height, delay]) => `<iframe id="${name}" src="page.html#${delay}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>`)
      .join('')
    const names = JSON.stringify(frames.map(([name]) => name))
    const script = `
      const tick = () => {
        const outs = ${names}.map((name) => [name, document.getElementById(name).contentDocument?.body?.getAttribute('data-out')])
        if (outs.every(([, out]) => out)) document.body.setAttribute('data-out', JSON.stringify(Object.fromEntries(outs.map(([name, out]) => [name, JSON.parse(out)]))))
        else setTimeout(tick, 200)
      }
      window.addEventListener('load', () => setTimeout(tick, 500))`
    const file = join(dir, 'frames.html')
    writeFileSync(file, `<!doctype html><html><body style="margin:0">${iframes}<script>${script}</script></body></html>`)
    const dom = execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--allow-file-access-from-files',
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 5초까지). 그 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=40000',
        '--window-size=1400,1000',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
    )
    const raw = /<body[^>]*data-out="([^"]*)"/.exec(dom)?.[1]
    assert.ok(raw, '화면이 결과를 적지 않음')
    return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')) as Record<string, Record<string, any>>
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const UNKNOWN_LEAD = '이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:'

/** 모르는 질문의 긴 답: 내 질문과 답의 첫 글이 대화 칸 안에 보이고, 아래는 굴려 본다. 기다리는 동안은 내 질문과 “…”이 보인다. */
function assertLongAnswer(one: Record<string, any>, name: string) {
  assert.equal(one.error, undefined, JSON.stringify(one))
  const busy = one.unknownBusy
  assert.equal(busy.mine, '무슨 수거함 초과야', name)
  assert.equal(busy.typing, true, name)
  assert.equal(busy.mineShown, true, `${name} 기다리는 동안 내 질문 ${JSON.stringify(busy)}`)
  assert.equal(busy.typingShown, true, `${name} 기다리는 동안 “…” ${JSON.stringify(busy)}`)
  const done = one.unknown
  assert.equal(done.lead, UNKNOWN_LEAD, name)
  assert.equal(done.buttons, 11, name)
  // 내 질문부터 답 끝까지가 대화 칸보다 길다(그래서 맨 아래로 굴리면 위가 밀려 안 보였다)
  assert.equal(done.tallerThanBox, true, `${name} ${JSON.stringify(done)}`)
  assert.equal(done.mineShown, true, `${name} 내 질문이 보여야 함 ${JSON.stringify(done)}`)
  assert.equal(done.leadShown, true, `${name} 첫 글 “${UNKNOWN_LEAD}”이 보여야 함 ${JSON.stringify(done)}`)
  // 내 질문이 대화 칸 위쪽(위 끝에서 조금 아래)에 오고, 맨 아래가 아니다(답의 아래는 굴려 봄)
  assert.ok(done.mineOffset >= 0 && done.mineOffset <= 40, `${name} ${JSON.stringify(done)}`)
  assert.equal(done.atBottom, false, `${name} ${JSON.stringify(done)}`)
}

/** 짧은 답: 지금처럼 맨 아래까지 다 보이고, 내 질문도 보인다. */
function assertShortAnswer(view: Record<string, any>, name: string) {
  assert.equal(view.atBottom, true, `${name} ${JSON.stringify(view)}`)
  assert.equal(view.lastBotBottomShown, true, `${name} ${JSON.stringify(view)}`)
  assert.equal(view.mineShown, true, `${name} ${JSON.stringify(view)}`)
  assert.equal(view.leadShown, true, `${name} ${JSON.stringify(view)}`)
}

test('챗봇 굴림: 1280 떠 있는 창(380×600)에서 모르는 질문 답이 오면 내 질문과 첫 글 “이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:”가 대화 칸 안에 보인다', { skip, timeout: 180_000 }, async () => {
  const wide = (await pageOut()).wide!
  assert.equal(wide.error, undefined, JSON.stringify(wide))
  assert.ok(Math.abs(wide.windowHeight - 600) <= 2, JSON.stringify(wide))
  assertLongAnswer(wide, 'wide')
})

test('챗봇 굴림: 짧은 답(숫자 답·조회 실패·다시 시도) 뒤에는 대화 칸이 맨 아래라 마지막 줄까지 보인다(1280·390)', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['wide', 'narrow', 'narrowTall']) {
    const one = out[name]!
    assert.equal(one.error, undefined, JSON.stringify(one))
    // 처음(인사만): 인사 첫 글이 보인다
    assert.equal(one.start.leadShown, true, `${name} ${JSON.stringify(one.start)}`)
    assert.equal(one.start.scrollTop, 0, `${name} ${JSON.stringify(one.start)}`)
    assertShortAnswer(one.number, `${name} 숫자 답`)
    // 긴 답 뒤에 다시 짧은 답
    assertShortAnswer(one.numberAgain, `${name} 긴 답 뒤 숫자 답`)
    assert.equal(one.numberAgain.mine, '초과 비율은 몇 %인가요?', name)
    // 조회 실패 말풍선과 다시 시도한 답
    assert.equal(one.failedBusy.mineShown && one.failedBusy.typingShown, true, `${name} ${JSON.stringify(one.failedBusy)}`)
    assertShortAnswer(one.failed, `${name} 조회 실패`)
    assert.ok(one.failed.lead.startsWith('데이터를 불러오지 못했습니다'), one.failed.lead)
    assertShortAnswer(one.retried, `${name} 다시 시도`)
    assert.equal(one.retried.lead, '다시 물어 받은 답입니다.', name)
  }
})

test('챗봇 굴림: 390 전체 화면 창에서도 모르는 질문 답이 오면 내 질문과 첫 글 “이 질문에는 답할 수 없습니다. 답할 수 있는 질문입니다:”가 대화 칸 안에 보인다', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  // 390×667: 답이 대화 칸보다 길어 내 질문이 위쪽에 온다(1280과 같음)
  const narrow = out.narrow!
  assert.equal(narrow.error, undefined, JSON.stringify(narrow))
  assert.equal(narrow.width, 390)
  assertLongAnswer(narrow, 'narrow')
  // 390×844: 질문 단추가 44px(2026-12-10 Q-231)이 된 뒤로는 같은 답이 이 높이에서도 대화 칸보다 길다(전에는 다 들어가 맨 아래로 굴렀다).
  // 그래도 내 질문과 첫 글이 대화 칸 위쪽에 보인다. 짧은 답의 굴림은 숫자 답(위 시험)이 390×844에서 본다.
  const tall = out.narrowTall!
  assert.equal(tall.error, undefined, JSON.stringify(tall))
  assert.equal(tall.width, 390)
  assertLongAnswer(tall, 'narrowTall')
})
