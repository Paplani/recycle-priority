// 새 디자인 2 실제 앱 점검(2026-12-08)의 낮음 문제를 고친 곳이 다시 깨지지 않게 막는 시험.
//   L-1: 키보드로 연 챗봇 창 제목의 포커스 테두리가 바로 밑 조건 줄 글자 위를 지나지 않는다(테두리는 그대로 보임, 원문 6절 포커스).
//   L-2: 목록 조건 줄의 시작 시각 칸이 1280·1024px에서 “2026-11-30 00:00:00”을 끝까지 보일 너비이고, 조건 줄·페이지가 옆으로 넓어지지 않는다
//        (1024px 목록 표의 scrollWidth = clientWidth는 tests/listFit.test.ts가 실제 표로 잰다).
//   L-3: 떠 있는 챗봇 단추는 그대로 두고, 본문을 끝까지 굴리면 마지막 내용이 단추보다 위에 나온다(본문 아래 여백).
//   L-5: 1280×900에서 질문 목록을 펴면 질문 11개(뜻 5·필터 3·숫자 3)가 굴리지 않고 다 보인다. 390px에서도 질문 단추는 누르기 쉬운 높이.
// tests/helpers/appCheckLowPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
// 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [이름, 너비, 높이, 할 일:기다릴 ms]. 포커스를 보는 iframe(chat)은 1초씩 띄어 차례로 잰다(포커스는 창마다 하나).
const frames: [string, number, number, string][] = [
  ['chat1280', 1280, 900, 'chat:300'],
  ['chat390', 390, 844, 'chat:1300'],
  ['list1280', 1280, 800, 'list:2300'],
  ['list1024', 1024, 768, 'list:2300'],
  ['list390', 390, 844, 'list:2300'],
  ['scroll1280', 1280, 800, 'scroll:2300'],
  ['scroll1024', 1024, 768, 'scroll:2300'],
  ['scroll860', 860, 700, 'scroll:2300'],
  ['scroll390', 390, 844, 'scroll:2300'],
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
      rollupOptions: { input: join(root, 'tests/helpers/appCheckLowPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'app-check-low-test')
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
      .map(([name, width, height, mode]) => `<iframe id="${name}" src="page.html#${mode}" style="width:${width}px;height:${height}px;border:0;display:block"></iframe>`)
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
        // 화면은 요소가 나타날 때까지 기다린다(iframe마다 처음 10초·챗봇 단계마다 5초까지). 그 상한이 다 들어가게 넉넉히 둔다.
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

test('실제 앱 점검 낮음 L-1: 키보드로 연 챗봇 창 제목의 포커스 테두리는 보이고, 바로 밑 조건 줄과 겹치지 않는다', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['chat1280', 'chat390']) {
    const one = out[name]!
    assert.equal(one.error, undefined, JSON.stringify(one))
    const title = one.title
    // 포커스 표시는 그대로(원문 6절 포커스): 키보드로 연 것처럼 :focus-visible이고 2px 테두리
    assert.equal(title.focusVisible, true, name)
    assert.equal(title.outline, 'solid 2px', name)
    // 테두리 바깥 끝이 조건 줄 상자 위에서 끝난다(고치기 전: 제목 상자 밖 4px까지 그려져 바로 붙은 조건 줄 글자 위를 지남)
    assert.ok(title.outlineBottom <= title.conditionTop + 0.5, `${name} ${JSON.stringify(title)}`)
    assert.ok(title.outlineBottom <= title.conditionText.top, `${name} ${JSON.stringify(title)}`)
    // 제목 글자도 테두리 안쪽에 있어 가리지 않는다
    assert.ok(title.titleText.top >= title.outlineInnerTop - 0.5 && title.titleText.bottom <= title.outlineInnerBottom + 0.5, `${name} ${JSON.stringify(title)}`)
  }
})

test('실제 앱 점검 낮음 L-2: 목록 조건 줄의 시작 시각 칸은 1280·1024px에서 “2026-11-30 00:00:00”을 다 보이고, 조건 줄·페이지는 옆으로 넓어지지 않는다', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['list1280', 'list1024']) {
    const one = out[name]!
    assert.equal(one.error, undefined, JSON.stringify(one))
    const period = one.period
    assert.equal(period.value, '2026-11-30 00:00:00')
    // Chrome은 글자 칸 안에 화살표 자리(약 16px)를 둔다. 글자 폭 + 20px이 들어가야 끝 글자까지 보인다(고치기 전 1280: 칸 안 약 140px).
    assert.ok(period.room >= period.textWidth + 20, `${name} ${JSON.stringify(period)}`)
    // 칸을 넓혀도 조건 줄은 다음 줄로 내려갈 뿐 옆으로 넓어지지 않는다(NFR-12·Q-175. 표는 tests/listFit.test.ts)
    assert.ok(one.form.scrollWidth <= one.form.clientWidth, `${name} ${JSON.stringify(one.form)}`)
    assert.ok(one.page.scrollWidth <= one.page.clientWidth, `${name} ${JSON.stringify(one.page)}`)
  }
})

test('사용자 입장 QA P-32: 목록 조건 줄의 구역 칸은 1280·1024·390px에서 고른 “운정1동 행정복지센터 PZ005”를 다 보이고, 조건 줄·페이지는 옆으로 넓어지지 않는다', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['list1280', 'list1024', 'list390']) {
    const one = out[name]!
    assert.equal(one.error, undefined, JSON.stringify(one))
    const zone = one.zone
    assert.equal(zone.value, '운정1동 행정복지센터 PZ005')
    // 시작 시각 칸과 같은 셈: 글자 폭 + 화살표 자리 20px이 칸 안에 들어간다.
    assert.ok(zone.room >= zone.textWidth + 20, `${name} ${JSON.stringify(zone)}`)
    assert.ok(one.form.scrollWidth <= one.form.clientWidth, `${name} ${JSON.stringify(one.form)}`)
    assert.ok(one.page.scrollWidth <= one.page.clientWidth, `${name} ${JSON.stringify(one.page)}`)
  }
})

test('실제 앱 점검 낮음 L-3: 본문을 끝까지 굴리면 마지막 내용이 떠 있는 챗봇 단추보다 위에 나온다(1280·1024·860·390)', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  for (const name of ['scroll1280', 'scroll1024', 'scroll860', 'scroll390']) {
    const one = out[name]!
    assert.equal(one.error, undefined, JSON.stringify(one))
    assert.equal(one.scrolled, true, name)
    // 단추는 설계대로 오른쪽 아래에 떠 있다
    assert.ok(one.opener && one.opener.bottom <= one.height && one.opener.right <= one.width, `${name} ${JSON.stringify(one.opener)}`)
    // 마지막 줄의 아래 끝이 단추 위 끝보다 위
    assert.ok(one.last.bottom <= one.opener.top, `${name} ${JSON.stringify({ last: one.last, opener: one.opener })}`)
  }
})

test('실제 앱 점검 낮음 L-5: 1280×900에서 질문 목록을 펴면 11개(뜻 5·필터 3·숫자 3)가 굴리지 않고 다 보이고, 390px에서 질문 단추는 작아지지 않는다', { skip, timeout: 180_000 }, async () => {
  const out = await pageOut()
  const wide = out.chat1280!
  assert.equal(wide.error, undefined, JSON.stringify(wide))
  const faq = wide.faq
  assert.deepEqual(faq.groups, [
    { name: '뜻', count: 5 },
    { name: '필터', count: 3 },
    { name: '숫자', count: 3 },
  ])
  // 창은 600px(380×600 떠 있는 창)
  assert.ok(Math.abs(faq.window.height - 600) <= 2, JSON.stringify(faq.window))
  // 목록 칸 안에서 굴릴 것이 없고(scrollHeight = clientHeight), 11개가 목록 칸과 창 안에 다 보인다
  assert.ok(faq.scrollHeight <= faq.clientHeight, JSON.stringify(faq))
  assert.equal(faq.inside, 11, JSON.stringify(faq))
  // 대화 영역은 고치기 전(약 130px)보다 줄지 않는다
  assert.ok(faq.lines >= 125, JSON.stringify(faq))
  // 넓은 화면의 질문 단추도 최소 누름 크기(24px) 이상
  for (const height of faq.chipHeights) assert.ok(height >= 24, JSON.stringify(faq.chipHeights))
  // 390px(전체 화면 창, 손가락으로 누름): 질문 단추는 고치기 전(31.5px)보다 낮아지지 않는다
  const narrow = out.chat390!
  assert.equal(narrow.error, undefined, JSON.stringify(narrow))
  for (const height of narrow.faq.chipHeights) assert.ok(height >= 31.5, JSON.stringify(narrow.faq.chipHeights))
  assert.equal(narrow.faq.chipFont, '13px')
})
