// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 C2(점검 요청·조치 요청 상세)의 시험.
//   Q-225(재E4-5) 처리 충돌(409) 뒤 지금 상태에서 같은 처리를 할 수 있으면 쓴 사유를 칸에 그대로, 없으면 읽기 글과 “(저장되지 않음)”,
//   재E4-4 충돌 뒤 “지금 상태 다시 불러오기”는 앞 충돌 문구를 지우고 지금 상태로 그림,
//   재E4-6 사유 칸을 고치면 그 칸의 앞 오류 문구를 지움(점검 요청 사유, 검토 시작 이유, 처리 사유),
//   Q-309 조치 요청 상세에서 “지금 상태 확인”을 눌러 보니 남이 먼저 바꿔 같은 처리를 할 수 없으면 409 때와 같은 문구와 지금 상태,
//   재E4-1 점검 요청의 답을 못 받은 뒤 “지금 상태 확인”은 결론 문구를 보이고 경고를 지움, 확인도 실패하면 “지금 상태를 불러오지 못했습니다”.
//   관문 ② 충돌(409) 뒤의 “지금 상태 다시 불러오기”·“새 결과 보기”, 답을 못 받은 뒤의 “대기 목록에서 확인” 단추가 바로 아래 저장 단추나 글에 붙지 않음(8px 이상).
// 규칙 시험은 바로 돌리고, 화면 시험은 tests/helpers/recheckC2Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다.
// Chrome이 없으면 화면 시험은 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다. 문구는 요구사항 6절의 글자 그대로와 견준다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MESSAGES } from '../src/api/messages.ts'
import { handleLanded, keptReasonPlace, keptReasonTitle, requestLanded, stepOfBody } from '../src/lib/inspections.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// 요구사항 6절(580·582행)과 Q-225(380행)의 글자 그대로
const SAVED = '저장됐습니다'
const NOT_SAVED = '저장되지 않았습니다. 다시 저장해 주세요'
const CHECK_FAILED = '지금 상태를 불러오지 못했습니다'
const UNKNOWN = '저장됐는지 알 수 없습니다. 지금 상태를 확인해 주세요'
const UNSAVED = '(저장되지 않음)'
const CONFLICT = '다른 사람이 먼저 바꿨습니다'

// 할 일(모두 1280×1000)
const opened: [string, number, number][] = ['reqSaved', 'reqNotSaved', 'startConflict', 'finishSame', 'finishOther', 'startCheck', 'finishCheck', 'otherCheck', 'startTaken', 'startCancelled', 'startNotSaved', 'reqNewer', 'queueNewer', 'queueUnknown'].map((name) => [name, 1280, 1000])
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckC2Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-c2-test')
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

test('재E4-1·Q-225: 화면 문구가 확정 글자와 같다', () => {
  assert.equal(MESSAGES.CHECK_SAVED, SAVED)
  assert.equal(MESSAGES.CHECK_NOT_SAVED, NOT_SAVED)
  assert.equal(MESSAGES.CHECK_FAILED, CHECK_FAILED)
  assert.equal(MESSAGES.RESULT_UNKNOWN, UNKNOWN)
  assert.equal(MESSAGES.CHANGED_FIRST, CONFLICT)
  assert.equal(keptReasonTitle('START', true), `앞에서 쓴 검토 시작 이유 ${UNSAVED}`)
  assert.equal(keptReasonTitle('FINISH', true), `앞에서 쓴 처리 사유 ${UNSAVED}`)
  // 충돌로 잃은 것이 아니면(답을 못 받은 뒤 다시 불러옴 등) 붙이지 않는다.
  assert.equal(keptReasonTitle('FINISH', false), '앞에서 쓴 처리 사유')
})

test('재E4-1: 지금 상세의 내 요청이 보내기 전과 다른 새 요청이고 사유가 같으면 들어간 것이다', () => {
  const mine = (id: number, reason: string) => ({ id, reason })
  assert.equal(requestLanded(null, '넘쳐 보임', mine(11, '넘쳐 보임')), true)
  // 서버는 앞뒤 빈칸을 빼고 저장한다.
  assert.equal(requestLanded(null, '  넘쳐 보임 ', mine(11, '넘쳐 보임')), true)
  assert.equal(requestLanded(3, '넘쳐 보임', mine(11, '넘쳐 보임')), true)
  // 내 요청이 없거나 보내기 전 것 그대로면 들어가지 않음
  assert.equal(requestLanded(null, '넘쳐 보임', null), false)
  assert.equal(requestLanded(3, '넘쳐 보임', mine(3, '넘쳐 보임')), false)
  // 다른 사유의 새 요청(다른 창에서 낸 것)은 이 요청이 아님
  assert.equal(requestLanded(null, '넘쳐 보임', mine(11, '뚜껑이 깨짐')), false)
})

test('Q-225: 지금 상태에서 같은 처리를 할 수 있으면 입력 칸, 없으면 읽기 글', () => {
  assert.equal(stepOfBody({ version: 1, status: 'REVIEWING' }), 'START')
  assert.equal(stepOfBody({ version: 1, status: 'DONE', reason: 'x' }), 'FINISH')
  assert.equal(stepOfBody({ version: 1, status: 'HELD', reason: 'x' }), 'FINISH')
  // 검토 시작을 보냄
  assert.equal(keptReasonPlace('START', 'RECEIVED', '먼저 봄'), 'INPUT')
  assert.equal(keptReasonPlace('START', 'REVIEWING', '먼저 봄'), 'READ')
  assert.equal(keptReasonPlace('START', 'DONE', '먼저 봄'), 'READ')
  assert.equal(keptReasonPlace('START', 'CANCELLED', '먼저 봄'), 'READ')
  // 완료·보류를 보냄
  assert.equal(keptReasonPlace('FINISH', 'REVIEWING', '수거차 보냄'), 'INPUT')
  assert.equal(keptReasonPlace('FINISH', 'HELD', '수거차 보냄'), 'READ')
  assert.equal(keptReasonPlace('FINISH', 'DONE', '수거차 보냄'), 'READ')
  // 쓴 것이 없으면 보일 것도 없음
  assert.equal(keptReasonPlace('FINISH', 'DONE', ''), 'NONE')
})

test('Q-203·Q-309: 상태 바꾸기가 들어갔는지는 처리 기록으로, 안 들어갔으면 지금 상태에서 같은 처리를 할 수 있는지로 가른다', () => {
  const actor = (id: number) => ({ id, login_id: `a${id}`, display_name: `관리자 ${id}` })
  const log = (to: 'REVIEWING' | 'DONE' | 'HELD', result: 'NEED_COLLECT' | 'NEED_CHECK' | 'ON_HOLD' | null, reason: string | null, by = 1) => ({
    from_status: null,
    to_status: to,
    result,
    reason,
    actor: actor(by),
    created_at: '2026-12-01 09:00:00',
  })
  const start = { version: 1, status: 'REVIEWING' as const }
  const done = { version: 2, status: 'DONE' as const, result: 'NEED_COLLECT', reason: ' 수거차 보냄 ' }
  type Status = 'RECEIVED' | 'REVIEWING' | 'DONE' | 'HELD' | 'CANCELLED'
  const now = (status: Status, ...logs: ReturnType<typeof log>[]) => ({ status, logs })
  // 이유 없는 검토 시작, 앞뒤 빈칸을 뺀 사유
  assert.equal(handleLanded(start, 1, now('REVIEWING', log('REVIEWING', null, null))), 'SAVED')
  assert.equal(handleLanded(done, 1, now('DONE', log('REVIEWING', null, null), log('DONE', 'NEED_COLLECT', '수거차 보냄'))), 'SAVED')
  // 내 검토 시작이 들어간 뒤 다른 관리자가 끝냈어도 내 것은 들어간 것
  assert.equal(handleLanded(start, 1, now('HELD', log('REVIEWING', null, null), log('HELD', 'ON_HOLD', '내일', 9))), 'SAVED')
  // 내 것이 없고 지금 상태에서 같은 처리를 할 수 있음
  assert.equal(handleLanded(start, 1, now('RECEIVED')), 'NOT_SAVED')
  assert.equal(handleLanded(done, 1, now('REVIEWING', log('REVIEWING', null, null))), 'NOT_SAVED')
  // Q-309: 내 것이 없고 남이 먼저 바꿔 같은 처리를 할 수 없음. 값이 같든 다르든 같다
  assert.equal(handleLanded(start, 1, now('REVIEWING', log('REVIEWING', null, null, 9))), 'CHANGED_FIRST')
  assert.equal(handleLanded({ ...start, reason: '먼저 봄' }, 1, now('REVIEWING', log('REVIEWING', null, null, 9))), 'CHANGED_FIRST')
  assert.equal(handleLanded(done, 1, now('DONE', log('DONE', 'NEED_COLLECT', '수거차 보냄', 9))), 'CHANGED_FIRST')
  assert.equal(handleLanded(done, 1, now('DONE', log('DONE', 'NEED_CHECK', '수거차 보냄', 9))), 'CHANGED_FIRST')
  assert.equal(handleLanded(done, 1, now('HELD', log('HELD', 'ON_HOLD', '수거차 보냄', 9))), 'CHANGED_FIRST')
  // 요청한 사용자가 취소함
  assert.equal(handleLanded(start, 1, now('CANCELLED')), 'CHANGED_FIRST')
})

const READ_START = `앞에서 쓴 검토 시작 이유 ${UNSAVED}`
const READ_FINISH = `앞에서 쓴 처리 사유 ${UNSAVED}`
const TOO_LONG = '사유는 500자까지 쓸 수 있습니다'

test('화면 재E4-6·재E4-1: 점검 요청 사유 칸을 고치면 앞 오류 문구가 지워지고, 지금 상태 확인으로 들어간 것을 알면 “저장됐습니다”', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).reqSaved!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual(out.fieldError.fieldErrors, [TOO_LONG])
  // 칸을 고치면 그 칸의 문구만 지워지고 쓴 글은 그대로
  assert.deepEqual(out.edited.fieldErrors, [])
  assert.equal(out.edited.reason, '넘쳐 보임  ')
  // 답을 못 받음: 경고와 “지금 상태 확인”, 쓴 사유는 그대로
  assert.equal(out.unknown.warns.length, 1)
  assert.ok(out.unknown.warns[0].startsWith(UNKNOWN), out.unknown.warns[0])
  assert.equal(out.unknown.checkButton, true)
  assert.equal(out.unknown.reason, '넘쳐 보임  ')
  // 지금 상태 확인: 상세를 한 번 따로 묻고, 경고를 지우고 “저장됐습니다”. 내 요청이 처리 중이라 칸은 닫힘
  assert.equal(out.checked.binGets, 1)
  assert.deepEqual(out.checked.warns, [])
  assert.deepEqual(out.checked.notices, [SAVED])
  assert.equal(out.checked.formShown, false)
  assert.ok(out.checked.sub.some((one: string) => one.startsWith('처리 중인 요청이 있어')), JSON.stringify(out.checked.sub))
  // 저절로 다시 보내지 않음(보낸 것은 400 한 번과 답을 못 받은 한 번)
  assert.equal(out.checked.sent.length, 2)
})

test('화면 재E4-1: 지금 상태 확인이 실패하면 경고·단추를 두고 그 아래 한 줄, 다시 눌러 안 들어갔으면 “저장되지 않았습니다…”', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).reqNotSaved!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.unknown.warns.length, 1)
  // 확인도 실패: 저장 경고 하나에 단추와 “지금 상태를 불러오지 못했습니다”(경고는 하나만, 화면 전체에서도)
  assert.equal(out.checkFailed.warns.length, 1)
  assert.ok(out.checkFailed.warns[0].startsWith(UNKNOWN), out.checkFailed.warns[0])
  assert.ok(out.checkFailed.warns[0].endsWith(CHECK_FAILED), out.checkFailed.warns[0])
  assert.equal(out.checkFailed.checkButton, true)
  assert.equal(out.checkFailed.pageAlerts.length, 1)
  assert.equal(out.checkFailed.reason, '뚜껑이 깨짐')
  // 다시 눌러 확인: 저장 경고를 지우고 결론 문구, 쓴 사유는 칸에 그대로
  assert.deepEqual(out.checked.warns, [NOT_SAVED])
  assert.equal(out.checked.checkButton, false)
  assert.equal(out.checked.formShown, true)
  assert.equal(out.checked.reason, '뚜껑이 깨짐')
  assert.deepEqual(out.checked.notices, [])
})

test('화면 Q-225: 검토 시작 충돌 뒤 지금도 접수면 쓴 이유를 칸에, 끝난 요청이면 읽기 글 “… (저장되지 않음)”', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).startConflict!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.same.status, '접수')
  assert.equal(out.same.reason, '먼저 봄')
  assert.deepEqual(out.same.kept, [])
  assert.ok(out.same.alerts[0].startsWith(CONFLICT), out.same.alerts[0])
  assert.equal(out.other.status, '완료')
  assert.equal(out.other.reason, null)
  assert.deepEqual(out.other.kept, [{ title: READ_START, body: '먼저 봄' }])
})

test('화면 Q-225·재E4-4·재E4-6: 완료 충돌 뒤 지금도 검토 중이면 쓴 사유를 칸에, 다시 불러오면 충돌 문구를 지우고, 칸을 고치면 앞 오류 문구를 지움', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).finishSame!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.conflict.reason, '수거차 보냄')
  assert.deepEqual(out.conflict.kept, [])
  assert.ok(out.conflict.alerts[0].startsWith(CONFLICT), out.conflict.alerts[0])
  assert.equal(out.conflict.reloadButton, true)
  // 다시 불러옴: 상세를 다시 받고, 앞 충돌 문구와 단추가 사라지고, 쓴 사유는 칸에 그대로
  assert.equal(out.reloaded.gets, out.conflict.gets + 1)
  assert.deepEqual(out.reloaded.alerts, [])
  assert.equal(out.reloaded.reloadButton, false)
  assert.equal(out.reloaded.status, '검토 중')
  assert.equal(out.reloaded.reason, '수거차 보냄')
  // 다시 보낸 것은 지금 버전으로
  assert.equal(out.edited.sent[1].version, 3)
  // 사유 칸 오류 → 칸을 고치면 그 문구가 지워짐
  assert.deepEqual(out.fieldError.fieldErrors, [TOO_LONG])
  assert.deepEqual(out.edited.fieldErrors, [])
  assert.deepEqual(out.edited.alerts, [])
  assert.equal(out.edited.reason, '수거차 보냄.')
})

test('화면 Q-225·재E4-4: 완료 충돌 뒤 다른 관리자가 끝냈으면 읽기 글 “앞에서 쓴 처리 사유 (저장되지 않음)”, 다시 불러와도 남음', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).finishOther!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.conflict.status, '보류')
  assert.equal(out.conflict.reason, null)
  assert.deepEqual(out.conflict.kept, [{ title: READ_FINISH, body: '수거차 보냄' }])
  assert.ok(out.conflict.alerts[0].startsWith(CONFLICT), out.conflict.alerts[0])
  assert.equal(out.reloaded.gets, out.conflict.gets + 1)
  assert.deepEqual(out.reloaded.alerts, [])
  assert.deepEqual(out.reloaded.kept, [{ title: READ_FINISH, body: '수거차 보냄' }])
})

test('화면 Q-203: 검토 시작·완료의 답을 못 받은 뒤 “지금 상태 확인”으로 들어간 것을 알면 경고를 지우고 “저장됐습니다”', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).startCheck!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.unknown.alerts.length, 1)
  assert.ok(out.unknown.alerts[0].startsWith(UNKNOWN), out.unknown.alerts[0])
  assert.equal(out.unknown.reason, '먼저 봄 ')
  // 검토 시작이 들어감: 상세를 한 번 따로 묻고 지금 상태로 그림. 쓴 이유는 저장했으므로 비움
  assert.deepEqual([out.started.status, out.started.gets - out.unknown.gets, out.started.sends], ['검토 중', 1, 1])
  assert.deepEqual([out.started.notices, out.started.pageAlerts, out.started.checkButton, out.started.kept], [[SAVED], [], false, []])
  assert.equal(out.started.reason, '')
  // 완료가 들어감
  assert.equal(out.finished.status, '완료')
  assert.deepEqual([out.finished.notices, out.finished.pageAlerts, out.finished.checkButton, out.finished.kept], [[SAVED], [], false, []])
  assert.equal(out.finished.sends, 2)
})

test('화면 Q-203: 완료의 답을 못 받고 확인도 실패하면 경고·단추와 그 아래 한 줄, 다시 눌러 안 들어갔으면 “저장되지 않았습니다…”와 쓴 것 그대로', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).finishCheck!
  assert.equal(out.error, undefined, JSON.stringify(out))
  // 경고는 화면 전체에서 하나만
  assert.equal(out.checkFailed.pageAlerts.length, 1)
  assert.ok(out.checkFailed.pageAlerts[0].startsWith(UNKNOWN), out.checkFailed.pageAlerts[0])
  assert.ok(out.checkFailed.pageAlerts[0].endsWith(CHECK_FAILED), out.checkFailed.pageAlerts[0])
  const written = (look: Out) => [look.done, look.result, look.reason]
  assert.equal(out.checkFailed.checkButton, true)
  assert.deepEqual(written(out.checkFailed), [true, 'NEED_COLLECT', '수거차 보냄'])
  // 안 들어감
  assert.deepEqual([out.notSaved.pageAlerts, out.notSaved.checkButton, out.notSaved.notices, out.notSaved.sends], [[NOT_SAVED], false, [], 1])
  assert.equal(out.notSaved.status, '검토 중')
  assert.deepEqual(written(out.notSaved), [true, 'NEED_COLLECT', '수거차 보냄'])
  // 다시 저장하면 지금 버전으로 보내고 앞 문구가 지워짐
  assert.deepEqual([out.again.sent[0].version, out.again.sent[1].version], [2, 8])
  assert.deepEqual([out.again.pageAlerts, out.again.notices], [[], ['처리했습니다']])
})

// 409 때와 같은 글자: 문구 다음에 “지금 상태: (상태)”(Q-169)
const nowIs = (status: string) => `${CONFLICT}지금 상태: ${status}`

test('화면 Q-309: 확인해 보니 다른 관리자가 같은 값으로 검토를 시작했으면 “다른 사람이 먼저 바꿨습니다”와 지금 상태, 이어서 완료하면 지워짐', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).startTaken!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual([out.taken.status, out.taken.pageAlerts, out.taken.checkButton, out.taken.notices], ['검토 중', [nowIs('검토 중')], false, []])
  assert.deepEqual(out.taken.kept, [{ title: READ_START, body: '먼저 봄' }])
  // 이미 지금 상태로 그렸으므로 다시 불러오기 단추는 없음
  assert.equal(out.taken.reloadButton, false)
  assert.deepEqual([out.finished.status, out.finished.pageAlerts, out.finished.notices], ['완료', [], ['처리했습니다']])
})

test('화면 Q-309·Q-225: 확인해 보니 다른 관리자가 다른 값으로 끝냈으면 “다른 사람이 먼저 바꿨습니다”와 지금 상태, 쓴 사유는 읽기 글 “(저장되지 않음)”', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).otherCheck!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.other.sent[0].status, 'HELD')
  assert.deepEqual([out.other.status, out.other.pageAlerts, out.other.checkButton, out.other.notices], ['완료', [nowIs('완료 (수거 필요)')], false, []])
  assert.equal(out.other.reloadButton, false)
  assert.deepEqual(out.other.kept, [{ title: READ_FINISH, body: '내일 다시 봄' }])
  // 409 때의 경고와 글자 모양이 같음(그때는 보류)
  assert.deepEqual((await pageOut()).finishOther!.conflict.alerts, [nowIs('보류 (보류 중)')])
})

test('화면 Q-309·Q-225: 확인해 보니 요청한 사용자가 취소했으면 “다른 사람이 먼저 바꿨습니다”와 지금 상태, 쓴 이유는 읽기 글', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).startCancelled!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual([out.cancelled.status, out.cancelled.pageAlerts, out.cancelled.checkButton, out.cancelled.notices], ['취소', [nowIs('취소')], false, []])
  assert.equal(out.cancelled.reloadButton, false)
  assert.deepEqual(out.cancelled.kept, [{ title: READ_START, body: '먼저 봄' }])
})

test('화면 Q-309: 확인해 보니 들어가지 않았고 지금도 접수면 “저장되지 않았습니다. 다시 저장해 주세요”, 쓴 이유는 칸에 그대로', { skip, timeout: 300_000 }, async () => {
  const out = (await pageOut()).startNotSaved!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual([out.notSaved.status, out.notSaved.pageAlerts, out.notSaved.checkButton, out.notSaved.notices], ['접수', [NOT_SAVED], false, []])
  assert.deepEqual([out.notSaved.reason, out.notSaved.kept], ['먼저 봄', []])
})

test('화면: 충돌 뒤의 “지금 상태 다시 불러오기”·“새 결과 보기”, 답을 못 받은 뒤의 “대기 목록에서 확인” 단추와 바로 아래 저장 단추·글 사이가 8px 이상', { skip, timeout: 300_000 }, async () => {
  const outs = await pageOut()
  // [자리, 잰 것, 바로 아래에 오는 것]
  const places: [string, { next: string; px: number } | null | undefined, string][] = [
    ['조치 요청 상세, 접수', outs.startConflict!.same?.reloadGap, '검토 시작'],
    ['조치 요청 상세, 검토 중', outs.finishSame!.conflict?.reloadGap, '처리 저장'],
    ['조치 요청 상세, 끝난 요청', outs.finishOther!.conflict?.reloadGap, '끝난 요청은 바꿀 수 없습니다 (보류)'],
    ['수거함 상세의 점검 요청', outs.reqNewer!.gap, '점검 요청'],
    ['대기 목록에 담기, 새 결과 보기', outs.queueNewer!.gap, '담기닫기'],
    ['대기 목록에 담기, 대기 목록에서 확인', outs.queueUnknown!.gap, '담기닫기'],
  ]
  for (const [place, gap, next] of places) assert.equal(gap?.next, next, `${place}: ${JSON.stringify(gap)}`)
  const close = places.filter(([, gap]) => gap!.px < 8).map(([place, gap]) => `${place} ${gap!.px}px`)
  assert.deepEqual(close, [])
})
