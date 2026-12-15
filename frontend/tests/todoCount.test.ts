// 관리자 메뉴의 할 일 수(설계 5.2절 “관리자 메뉴의 할 일 수”, FR-34)의 시험. 검수 더-48(숫자 글자)·더-49(부르는 때)·더-50(실패).
// 규칙 시험은 바로 돌리고, 화면 시험은 tests/helpers/todoCountPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다.
// Chrome이 없으면 화면 시험은 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다(흉내 낸 응답).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MESSAGES } from '../src/api/messages.ts'
import { countKindOf, countKindsFor, countText, menuLabel } from '../src/lib/todoCount.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [할 일, 너비, 높이]
const frames: [string, number, number][] = [
  ['numbers', 1280, 900],
  ['narrow', 390, 900],
  ['timing', 1280, 900],
  ['noRead', 1280, 900],
  ['handle', 1280, 1400],
  ['queue', 1280, 1400],
  ['handleConflict', 1280, 1400],
  ['handleUnknown', 1280, 1400],
  ['queueCheck', 1280, 1400],
  ['queueCheckJob', 1280, 1400],
  ['queueConflict', 1280, 1400],
  ['fail', 1280, 900],
  ['login', 1280, 900],
  ['kept', 1280, 900],
  ['lost', 1280, 900],
  ...[861, 900, 1000].flatMap((width): [string, number, number][] => [
    [`lateQueue-${width}`, width, 900],
    [`lateActions-${width}`, width, 900],
  ]),
  ...[861, 870, 1000, 1280].flatMap((width): [string, number, number][] => [
    [`bar-${width}`, width, 900],
    [`barLong-${width}`, width, 900],
  ]),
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
      rollupOptions: { input: join(root, 'tests/helpers/todoCountPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'todo-count-test')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  try {
    writeFileSync(join(dir, 'page.js'), entry.code)
    const style = css && css.type === 'asset' ? `<style>${String(css.source)}</style>` : ''
    writeFileSync(
      join(dir, 'page.html'),
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${style}</head><body><div id="root"></div><script type="module" src="page.js"></script></body></html>`,
    )
    // 화면을 하나씩 연다(함께 열면 서로의 시간과 포커스를 빼앗는다).
    const script = `
      const frames = ${JSON.stringify(frames)}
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지).
        '--virtual-time-budget=120000',
        '--window-size=1400,1700',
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
  assert.deepEqual(out.missed, [], `${name}: 흉내 서버가 답하지 못한 주소`)
  return out
}

/** 관리자 메뉴 줄: 회원 관리, 권한·메뉴 관리, 조치 요청 처리(바꾼 이름), 대기 목록 */
const nav = (actions: string, queue: string) => ['회원 관리', '권한·메뉴 관리', actions, queue]

// ---- 규칙 ----

test('더-48: 괄호 글자. 0이면 숨김, 99까지 그대로, 100 이상은 99+', () => {
  assert.equal(countText('received', 3), '(새 요청 3)')
  assert.equal(countText('overdue', 2), '(예정일 지남 2)')
  assert.equal(countText('received', 0), '')
  assert.equal(countText('overdue', 0), '')
  assert.equal(countText('received', 99), '(새 요청 99)')
  assert.equal(countText('received', 100), '(새 요청 99+)')
  assert.equal(countText('overdue', 99), '(예정일 지남 99)')
  assert.equal(countText('overdue', 100), '(예정일 지남 99+)')
  assert.equal(countText('overdue', 1234), '(예정일 지남 99+)')
  // 셀 때 실패했거나 아직 안 셌으면 숫자 자리를 비운다(Q-256 ①).
  assert.equal(countText('received', undefined), '')
})

test('더-48: 관리자가 바꾼 메뉴 이름 뒤에 붙이고, 괄호가 없으면 이름만', () => {
  assert.equal(menuLabel('조치 요청 처리', 'received', 3), '조치 요청 처리 (새 요청 3)')
  assert.equal(menuLabel('대기 목록', 'overdue', 0), '대기 목록')
  assert.equal(menuLabel('회원 관리', undefined, 5), '회원 관리')
  assert.equal(countKindOf('ACTIONS'), 'received')
  assert.equal(countKindOf('QUEUE'), 'overdue')
  assert.equal(countKindOf('MEMBERS'), undefined)
})

test('더-49: 셀 것은 me.menus에 있고 조회(READ)가 켜진 메뉴만', () => {
  const m = (code: string, actions: string[]) => ({ code, actions }) as never
  assert.deepEqual(countKindsFor({ menus: [m('ACTIONS', ['ACCESS', 'READ']), m('QUEUE', ['ACCESS', 'READ'])] }), ['received', 'overdue'])
  assert.deepEqual(countKindsFor({ menus: [m('ACTIONS', ['ACCESS']), m('MEMBERS', ['READ'])] }), [])
  assert.deepEqual(countKindsFor({ menus: [m('QUEUE', ['ACCESS', 'READ'])] }), ['overdue'])
  assert.deepEqual(countKindsFor(undefined), [])
})

// ---- 화면 ----

test('더-48: 메뉴 줄에 “(새 요청 3)”·“(예정일 지남 2)”, 0·99·100·그 이상', opts, async () => {
  const out = await outOf('numbers')
  assert.deepEqual(out.first.nav, nav('조치 요청 처리 (새 요청 3)', '대기 목록 (예정일 지남 2)'))
  assert.deepEqual(out.steps, [
    { r: 0, o: 0, nav: nav('조치 요청 처리', '대기 목록') },
    { r: 99, o: 99, nav: nav('조치 요청 처리 (새 요청 99)', '대기 목록 (예정일 지남 99)') },
    { r: 100, o: 100, nav: nav('조치 요청 처리 (새 요청 99+)', '대기 목록 (예정일 지남 99+)') },
    { r: 1, o: 250, nav: nav('조치 요청 처리 (새 요청 1)', '대기 목록 (예정일 지남 99+)') },
  ])
  // 숫자는 메뉴 글자와 같은 색·굵기·크기(경고색 아님): 따로 꾸민 요소 없이 한 글자다.
  const { actions, queue, other } = out.look
  assert.equal(actions.children, 0)
  assert.equal(queue.children, 0)
  assert.deepEqual(actions, other)
  assert.deepEqual(queue, other)
  // 숫자를 세는 조회에 auto=1을 붙이지 않는다.
  assert.ok(out.countSearches.every((one: string) => !one.includes('auto')), JSON.stringify(out.countSearches))
})

test('더-48: 860px 이하 ☰로 펼친 목록에도 같은 글자, 전환 칸에는 숫자 없음', opts, async () => {
  const out = await outOf('narrow')
  assert.deepEqual(out.open.nav, nav('조치 요청 처리 (새 요청 3)', '대기 목록 (예정일 지남 2)'))
  assert.deepEqual(out.open.switches, ['사용자 화면', '관리자 화면'])
})

test('더-49: 사용자 화면에서는 세지 않고, 관리자 화면에 들어올 때와 경로가 바뀔 때만 셈', opts, async () => {
  const out = await outOf('timing')
  // 사용자 화면: 세지 않음, “관리자 화면” 단추에는 숫자 없음
  assert.equal(out.user.received, 0)
  assert.equal(out.user.overdue, 0)
  assert.ok(out.user.switches.includes('관리자 화면'), JSON.stringify(out.user.switches))
  assert.ok(out.user.switches.every((one: string) => !one.includes('(')), JSON.stringify(out.user.switches))
  // 들어옴: 한 번씩
  assert.equal(out.entered.received, 1)
  assert.equal(out.entered.overdue, 1)
  assert.deepEqual(out.entered.nav, nav('조치 요청 처리 (새 요청 3)', '대기 목록 (예정일 지남 2)'))
  // 머무는 동안(창 포커스·다시 연결 포함) 다시 부르지 않음: 서버 수가 5로 바뀌어도 3 그대로
  assert.equal(out.stayed.received, 1)
  assert.equal(out.stayed.overdue, 1)
  assert.deepEqual(out.stayed.nav, out.entered.nav)
  // 물음표 뒤만 바뀜: 부르지 않음
  assert.equal(out.query.received, 1)
  assert.equal(out.query.overdue, 1)
  // 다른 화면으로 옮김: 다시 세어 5
  assert.equal(out.moved.received, 2)
  assert.equal(out.moved.overdue, 2)
  assert.deepEqual(out.moved.nav, nav('조치 요청 처리 (새 요청 5)', '대기 목록 (예정일 지남 2)'))
  // 사용자 화면으로 가면 세지 않고, 다시 들어오면 셈
  assert.equal(out.backToUser.received, 2)
  assert.ok(out.backToUser.switches.every((one: string) => !one.includes('(')), JSON.stringify(out.backToUser.switches))
  assert.equal(out.again.received, 3)
  assert.equal(out.again.overdue, 3)
  assert.ok(out.countSearches.every((one: string) => !one.includes('auto')), JSON.stringify(out.countSearches))
})

test('더-49: 메뉴가 없거나 조회가 꺼진 것은 부르지 않음', opts, async () => {
  const out = await outOf('noRead')
  assert.equal(out.after.received, 0)
  assert.equal(out.after.overdue, 0)
})

test('더-49: 조치 요청 관리의 검토 시작 성공 직후 새 요청 수를 다시 셈(대기 목록 수는 그대로)', opts, async () => {
  const out = await outOf('handle')
  assert.equal(out.before.received, 1)
  assert.equal(out.after.patches, 1)
  assert.equal(out.after.received, 2)
  assert.equal(out.after.overdue, 1)
  assert.ok(out.after.nav.includes('조치 요청 처리 (새 요청 2)'), JSON.stringify(out.after.nav))
})

test('더-49: 대기 목록의 고치기(예정일 바꿈)·완료·지우기 성공 직후 예정일 지남 수를 다시 셈', opts, async () => {
  const out = await outOf('queue')
  assert.equal(out.before.overdue, 1)
  assert.ok(out.before.nav.includes('대기 목록 (예정일 지남 2)'), JSON.stringify(out.before.nav))
  assert.equal(out.edited.patches, 1)
  assert.equal(out.edited.overdue, 2)
  assert.ok(out.edited.nav.includes('대기 목록 (예정일 지남 1)'), JSON.stringify(out.edited.nav))
  assert.equal(out.done.posts, 1)
  assert.equal(out.done.overdue, 3)
  assert.ok(out.done.nav.includes('대기 목록'), JSON.stringify(out.done.nav))
  assert.equal(out.deleted.deletes, 1)
  assert.equal(out.deleted.overdue, 4)
  // 새 요청 수는 화면에 들어올 때 한 번만
  assert.equal(out.deleted.received, 1)
})

// ---- 성공 직후 말고도 수가 바뀌었을 수 있는 때(Q-300, 더-49 끝의 네 줄) ----

const has = (names: unknown, text: string) => (names as string[]).includes(text)

test('더-49(Q-300 ①): 고치기의 답을 못 받은 뒤 “지금 상태 확인”이 “저장됐습니다”면 직후 “(예정일 지남 1)”, “저장되지 않았습니다”면 세지 않음', opts, async () => {
  const out = await outOf('queueCheck')
  assert.equal(out.before.overdue, 1)
  assert.ok(has(out.before.nav, '대기 목록 (예정일 지남 2)'), JSON.stringify(out.before.nav))
  // 답을 못 받음: 세지 않음
  assert.equal(out.unknown.overdue, 1)
  // “저장되지 않았습니다”: 세지 않음
  assert.equal(out.notSaved.overdue, 1)
  assert.ok(has(out.notSaved.nav, '대기 목록 (예정일 지남 2)'), JSON.stringify(out.notSaved.nav))
  assert.equal(out.unknownAgain.overdue, 1)
  // “저장됐습니다”: 한 번만 세어 1
  assert.equal(out.saved.patches, 2)
  assert.ok(has(out.saved.notices, MESSAGES.CHECK_SAVED), JSON.stringify(out.saved.notices))
  assert.equal(out.saved.overdue, 2)
  assert.ok(has(out.saved.nav, '대기 목록 (예정일 지남 1)'), JSON.stringify(out.saved.nav))
  // 새 요청 수는 화면에 들어올 때 한 번만
  assert.equal(out.saved.received, 1)
  assert.ok(out.countSearches.every((one: string) => !one.includes('auto')), JSON.stringify(out.countSearches))
})

test('더-49(Q-300 ①): 완료·지우기의 답을 못 받은 뒤 “지금 상태 확인”이 “저장됐습니다”일 때만 다시 셈', opts, async () => {
  const out = await outOf('queueCheckJob')
  assert.equal(out.before.overdue, 1)
  // 답을 못 받음, 확인 실패, “저장되지 않았습니다”: 세지 않음
  for (const one of [out.before, out.unknown, out.checkFailed, out.notSaved]) {
    assert.equal(one.overdue, 1)
    assert.ok(has(one.nav, '대기 목록 (예정일 지남 2)'), JSON.stringify(one.nav))
  }
  // 완료가 “저장됐습니다”: 한 번만 세어 1
  assert.equal(out.done.posts, 2)
  assert.ok(has(out.done.notices, MESSAGES.CHECK_SAVED), JSON.stringify(out.done.notices))
  assert.equal(out.done.overdue, 2)
  assert.ok(has(out.done.nav, '대기 목록 (예정일 지남 1)'), JSON.stringify(out.done.nav))
  // 지우기가 “저장됐습니다”: 한 번만 세어 0(괄호 없음)
  assert.equal(out.deleteUnknown.overdue, 2)
  assert.equal(out.deleted.deletes, 1)
  assert.ok(has(out.deleted.notices, MESSAGES.CHECK_SAVED), JSON.stringify(out.deleted.notices))
  assert.equal(out.deleted.overdue, 3)
  assert.ok(has(out.deleted.nav, '대기 목록'), JSON.stringify(out.deleted.nav))
  assert.equal(out.deleted.received, 1)
  assert.ok(out.countSearches.every((one: string) => !one.includes('auto')), JSON.stringify(out.countSearches))
})

test('더-49(Q-300 ②): 대기 목록의 409(이미 완료됨)·404(이미 지워짐) 뒤 목록을 다시 불러온 직후 예정일 지남 수를 다시 셈', opts, async () => {
  const out = await outOf('queueConflict')
  assert.equal(out.before.overdue, 1)
  assert.ok(has(out.before.nav, '대기 목록 (예정일 지남 2)'), JSON.stringify(out.before.nav))
  // 409 완료: 목록을 다시 불러오고 한 번 세어 1
  assert.equal(out.conflict.posts, 1)
  assert.ok(out.conflict.listReloads >= 1, JSON.stringify(out.conflict))
  assert.equal(out.conflict.overdue, 2)
  assert.ok(has(out.conflict.nav, '대기 목록 (예정일 지남 1)'), JSON.stringify(out.conflict.nav))
  // 404 지우기: 목록을 다시 불러오고 한 번 세어 0(괄호 없음)
  assert.equal(out.gone.deletes, 1)
  assert.ok(out.gone.listReloads >= 1, JSON.stringify(out.gone))
  assert.equal(out.gone.overdue, 3)
  assert.ok(has(out.gone.nav, '대기 목록'), JSON.stringify(out.gone.nav))
  assert.equal(out.gone.received, 1)
  assert.ok(out.countSearches.every((one: string) => !one.includes('auto')), JSON.stringify(out.countSearches))
})

test('더-49(Q-300 ③): 조치 요청 관리의 409 충돌 뒤 지금 상태를 다시 불러온 직후 “(새 요청 2)”, 단추로 다시 불러와도 한 번 셈', opts, async () => {
  const out = await outOf('handleConflict')
  assert.equal(out.before.received, 1)
  assert.ok(has(out.before.nav, '조치 요청 처리 (새 요청 3)'), JSON.stringify(out.before.nav))
  // 409 뒤 저절로 다시 불러옴: 한 번 셈
  assert.equal(out.conflict.patches, 1)
  assert.ok(out.conflict.detailReloads >= 1, JSON.stringify(out.conflict))
  assert.equal(out.conflict.received, 2)
  assert.ok(has(out.conflict.nav, '조치 요청 처리 (새 요청 2)'), JSON.stringify(out.conflict.nav))
  // “지금 상태 다시 불러오기”: 사람이 한 동작마다 한 번
  assert.ok(out.again.detailReloads >= 1, JSON.stringify(out.again))
  assert.equal(out.again.received, 3)
  assert.ok(has(out.again.nav, '조치 요청 처리 (새 요청 2)'), JSON.stringify(out.again.nav))
  // 예정일 지남 수는 화면에 들어올 때 한 번만
  assert.equal(out.again.overdue, 1)
  assert.ok(out.countSearches.every((one: string) => !one.includes('auto')), JSON.stringify(out.countSearches))
})

test('더-49(Q-300 ④): 조치 요청 관리에서 답을 못 받은 뒤 “지금 상태 확인”으로 다시 불러온 직후 “(새 요청 2)”', opts, async () => {
  const out = await outOf('handleUnknown')
  assert.equal(out.before.received, 1)
  // 답을 못 받음: 세지 않음
  assert.equal(out.unknown.received, 1)
  assert.ok(has(out.unknown.nav, '조치 요청 처리 (새 요청 3)'), JSON.stringify(out.unknown.nav))
  // “지금 상태 확인”: 한 번 세어 2
  assert.ok(out.checked.detailReloads >= 1, JSON.stringify(out.checked))
  assert.equal(out.checked.received, 2)
  assert.ok(has(out.checked.nav, '조치 요청 처리 (새 요청 2)'), JSON.stringify(out.checked.nav))
  assert.equal(out.checked.overdue, 1)
  assert.ok(out.countSearches.every((one: string) => !one.includes('auto')), JSON.stringify(out.countSearches))
})

test('더-50: 500·연결 끊김은 문구 없이 숫자 자리만 비우고, 다음에 셀 때 다시 부름', opts, async () => {
  const out = await outOf('fail')
  assert.deepEqual(out.failed.nav, nav('조치 요청 처리', '대기 목록'))
  assert.deepEqual(out.failed.alerts, [])
  assert.equal(out.failed.plain, false)
  assert.equal(out.failed.path, '/admin/other')
  assert.equal(out.failed.h1, '다른 화면')
  assert.equal(out.recovered.received, 3)
  assert.deepEqual(out.recovered.nav, nav('조치 요청 처리 (새 요청 4)', '대기 목록 (예정일 지남 7)'))
})

test('더-50: 401은 “다시 로그인해 주세요” → 로그인 화면', opts, async () => {
  const out = await outOf('login')
  assert.equal(out.after.path, '/login')
  assert.ok(out.after.notices.includes(MESSAGES.LOGIN_AGAIN), JSON.stringify(out.after.notices))
})

test('더-50: 403은 문구 없이 그 숫자를 지우고 메뉴를 다시 불러옴(그 메뉴가 빠짐), 로그인 유지', opts, async () => {
  const out = await outOf('kept')
  assert.deepEqual(out.before.nav, nav('조치 요청 처리 (새 요청 3)', '대기 목록 (예정일 지남 2)'))
  assert.deepEqual(out.after.nav, ['회원 관리', '권한·메뉴 관리', '조치 요청 처리 (새 요청 3)'])
  assert.ok(out.after.meCalls >= 1)
  assert.equal(out.after.path, '/admin/other')
  assert.equal(out.after.h1, '다른 화면')
  assert.equal(out.after.plain, false)
  assert.equal(out.after.menuLost, false)
  assert.deepEqual(out.after.alerts, [])
  assert.equal(out.after.logout, 0)
})

test('더-50: 403으로 지금 화면의 메뉴도 빠지면 “이 메뉴를 볼 권한이 없어졌습니다”(안내 화면·로그아웃 없음)', opts, async () => {
  const out = await outOf('lost')
  assert.equal(out.after.path, '/admin/queue')
  assert.equal(out.after.menuLost, true)
  assert.equal(out.after.plain, false)
  assert.deepEqual(out.after.nav, ['회원 관리', '권한·메뉴 관리', '조치 요청 처리 (새 요청 3)'])
  assert.equal(out.after.logout, 0)
})

// ---- 좁은 가로 메뉴 줄과 위쪽 띠(설계 5.2절 화면 틀) ----

for (const width of [861, 900, 1000]) {
  for (const [mode, path, name, word] of [
    ['lateQueue', '/admin/queue', '수거 작업 대기 목록', ['(예정일 지남 99+)', '(예정일 지남 5)']],
    ['lateActions', '/admin/inspections', '조치 요청 관리', ['(새 요청 99+)', '(새 요청 7)']],
  ] as const) {
    test(`메뉴 줄 ${width}px: ${path}를 주소로 열고 할 일 수가 늦게 와도 지금 메뉴가 다 보임`, opts, async () => {
      const out = await outOf(`${mode}-${width}`)
      const shown = (step: string) => {
        assert.ok(out[step].left <= 0.5 && out[step].right <= 0.5, `${step}: 지금 메뉴가 잘림 ${JSON.stringify(out[step])}`)
      }
      assert.equal(out.before.text, name)
      shown('before')
      shown('overdueCame')
      assert.equal(out.receivedCame.text, `${name} ${word[0]}`)
      shown('receivedCame')
      // 사람이 밀어 둔 자리는 글자 폭이 그대로면 되돌리지 않는다.
      assert.ok(out.overflow > 0, '메뉴가 한 줄에 다 들어가 밀 것이 없음')
      assert.equal(out.byHand.text, `${name} ${word[0]}`)
      assert.equal(out.byHand.scrollLeft, 0, JSON.stringify(out.byHand))
      // 글자 폭이 달라지면 다시 보이게 한다.
      assert.equal(out.changed.text, `${name} ${word[1]}`)
      shown('changed')
    })
  }
}

for (const width of [861, 870, 1000, 1280]) {
  for (const [mode, who] of [
    ['bar', '이름 “시험 최고관리자”'],
    ['barLong', '이름 50자'],
  ] as const) {
    test(`위쪽 띠 ${width}px, 최고관리자, ${who}: 서비스 이름·전환 칸·표시·계정·로그아웃이 겹치지 않고 화면 안에 있음`, opts, async () => {
      const out = await outOf(`${mode}-${width}`)
      assert.equal(out.width, width)
      const seen = JSON.stringify(out.parts)
      for (let i = 1; i < out.parts.length; i += 1) {
        assert.ok(out.parts[i].left - out.parts[i - 1].right >= 7.5, `${out.parts[i - 1].what}과 ${out.parts[i].what}이 겹치거나 붙음: ${seen}`)
      }
      assert.ok(out.parts.at(-1).right <= width - 28 + 0.5, `화면 밖으로 나감: ${seen}`)
      assert.ok(out.role.textRight <= out.role.right + 0.5, `역할 글자가 계정 칸 밖으로 나감: ${JSON.stringify(out.role)}`)
      assert.ok(out.pageWidth <= width, `옆으로 밀림: ${out.pageWidth}`)
      // 줄어드는 것은 이름뿐이다(글은 그대로).
      assert.ok(out.name.shown > 0, JSON.stringify(out.name))
      if (mode === 'barLong') assert.equal(out.name.text.length, 50)
      else if (width >= 1000) assert.ok(out.name.full <= out.name.shown + 1, `짧은 이름이 줄어듦: ${JSON.stringify(out.name)}`)
    })
  }
}
