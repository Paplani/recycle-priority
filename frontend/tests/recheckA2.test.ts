// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 A2(권한·지금 상태 확인·포커스)의 시험.
//   Q-220 쓰던 메뉴의 권한이 사라짐: 사람이 누른 단추·메뉴 줄 링크의 403은 “이 메뉴를 볼 권한이 없어졌습니다”(로그인 유지),
//         저절로 한 요청의 403은 안내 화면. Q-221 안내 화면의 문의 한 줄, 최고관리자 회원의 한 줄.
//   재점검 E1-2·E2-1 “지금 상태 확인”, E1-14 차트 화면을 떠난 뒤 남는 “0”, E2-8 확인창을 닫은 뒤 포커스,
//   E2-11 회원 등록 403의 비밀번호 칸, 409 중복의 칸 포커스.
// 규칙 시험은 바로 돌리고, 화면 시험은 tests/helpers/recheckA2Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다.
// Chrome이 없으면 화면 시험은 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다. 문구는 요구사항 6절의 글자 그대로와 견준다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ApiError } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { editLanded } from '../src/lib/members.ts'
import { clearsPassword } from '../src/lib/password.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [할 일, 너비, 높이]
const frames: [string, number, number][] = [
  ['human', 1280, 900],
  ['kept', 1280, 900],
  ['link', 1280, 900],
  ['auto', 1280, 900],
  ['super', 1280, 1200],
  ['me', 1280, 1000],
  ['detail', 1280, 1400],
  ['focus', 1280, 1600],
  ['memberNew', 1280, 1100],
  ['chart', 1280, 900],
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckA2Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-a2-test')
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
const MENU_LOST = '이 메뉴를 볼 권한이 없어졌습니다'
const FORBIDDEN_HELP = '권한은 최고관리자에게 문의하세요. 확인을 누르면 로그아웃합니다.'
const SUPER_BY_COMMAND = '최고관리자는 서버 명령으로만 바꿀 수 있습니다.'
const UNKNOWN = '저장됐는지 알 수 없습니다. 지금 상태를 확인해 주세요'
const CHECK_FAILED = '지금 상태를 불러오지 못했습니다'
const CHECK_NOT_SAVED = '저장되지 않았습니다. 다시 저장해 주세요'
const CHECK_SAVED = '저장됐습니다'
const TYPED = { display_name: '  새 이름 ', email: ' New@Example.KR', phone: '010-1111-2222' }

/** 결과를 함께 적어 실패하면 무엇이 보였는지 안다. */
async function outOf(name: string): Promise<Out> {
  const all = await pageOut()
  const out = all[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  return out
}

// ---- 규칙 ----

test('Q-220·221: 새 문구는 요구사항 6절(문구확정_재점검 1절) 글자 그대로', () => {
  assert.equal(MESSAGES.MENU_LOST, MENU_LOST)
  assert.equal(MESSAGES.FORBIDDEN_HELP, FORBIDDEN_HELP)
  assert.equal(MESSAGES.SUPER_BY_COMMAND, SUPER_BY_COMMAND)
  assert.equal(MESSAGES.CHECK_SAVED, CHECK_SAVED)
  assert.equal(MESSAGES.CHECK_NOT_SAVED, CHECK_NOT_SAVED)
  assert.equal(MESSAGES.CHECK_FAILED, CHECK_FAILED)
})

test('재점검 E1-2·E2-1: “지금 상태 확인”은 서버가 저장할 때처럼 맞춰 견준다(이름 앞뒤 빈칸, 이메일 소문자, 휴대전화 숫자만)', () => {
  const now = { display_name: '새 이름', email: 'new@example.kr', phone: '01011112222' }
  assert.equal(editLanded(TYPED, now), true)
  assert.equal(editLanded({ ...TYPED, phone: '' }, { ...now, phone: null }), true)
  assert.equal(editLanded({ ...TYPED, phone: ' - ' }, { ...now, phone: null }), true)
  assert.equal(editLanded(TYPED, { ...now, display_name: '김중간' }), false)
  assert.equal(editLanded(TYPED, { ...now, email: 'mid01@example.kr' }), false)
  assert.equal(editLanded(TYPED, { ...now, phone: null }), false)
})

test('재점검 E2-11: 가입·회원 등록·새 비밀번호의 403은 비밀번호 칸을 비우지 않는다', () => {
  const forbidden = new ApiError(403, 'FORBIDDEN', { message: '권한이 없습니다' })
  assert.equal(clearsPassword.signup(forbidden), false)
  assert.equal(clearsPassword.issue(forbidden), false)
})

// ---- 화면: Q-220·221 ----

test('Q-220: 회원 목록에서 “조회”가 403이고 다시 불러온 메뉴에 회원 관리가 없으면 메뉴 줄 안에 “권한이 없어졌습니다”, 로그아웃하지 않음', opts, async () => {
  const out = await outOf('human')
  assert.deepEqual(out.before.nav, ['회원 관리', '권한·메뉴 관리'])
  const after = out.after
  assert.equal(after.shell, true, JSON.stringify(after))
  assert.deepEqual(after.mainAlerts, [MENU_LOST], JSON.stringify(after))
  assert.deepEqual(after.nav, ['권한·메뉴 관리'])
  assert.equal(after.plainTitle, null)
  assert.equal(after.logout, 0)
  assert.equal(after.path, '/admin/members')
})

test('Q-220: 메뉴가 그대로인 403이면 화면은 그대로 두고 “권한이 없습니다”만, 로그아웃하지 않음', opts, async () => {
  const out = await outOf('kept')
  const after = out.after
  assert.equal(after.menuLost, false, JSON.stringify(after))
  assert.ok(after.mainAlerts.some((one: string) => one.includes(MESSAGES.FORBIDDEN)), JSON.stringify(after))
  assert.equal(after.form, true)
  assert.deepEqual(after.nav, ['회원 관리', '권한·메뉴 관리'])
  assert.equal(after.plainTitle, null)
  assert.equal(after.logout, 0)
})

test('Q-220: 메뉴 줄 링크로 들어간 화면의 첫 조회가 403이고 메뉴가 빠졌으면 “권한이 없어졌습니다”, 로그아웃 POST 0건', opts, async () => {
  const out = await outOf('link')
  assert.deepEqual(out.before.nav, ['회원 관리', '권한·메뉴 관리'])
  const after = out.after
  assert.equal(after.path, '/admin/members')
  assert.equal(after.shell, true, JSON.stringify(after))
  assert.deepEqual(after.mainAlerts, [MENU_LOST], JSON.stringify(after))
  assert.deepEqual(after.nav, ['권한·메뉴 관리'])
  assert.equal(after.plainTitle, null)
  assert.equal(after.logout, 0)
  assert.equal(out.got['POST /api/auth/logout'], undefined)
  // 다른 메뉴로 옮기면 문구를 거둔다.
  assert.equal(out.moved.menuLost, false, JSON.stringify(out.moved))
  assert.equal(out.moved.path, '/admin/permissions')
})

test('Q-220·221: 저절로 한 요청의 403이면(사람 요청의 403 뒤라도) 안내 화면 “권한이 없습니다”와 문의 한 줄', opts, async () => {
  const out = await outOf('auto')
  // 사람 요청의 403인데 메뉴가 그대로: 그 자리 문구만
  assert.equal(out.human.text, MESSAGES.FORBIDDEN)
  assert.equal(out.human.menuLost, false)
  assert.equal(out.human.shell, true)
  const after = out.after
  assert.equal(after.shell, false, JSON.stringify(after))
  assert.equal(after.plainTitle, MESSAGES.FORBIDDEN)
  assert.deepEqual(after.plainHelp, [FORBIDDEN_HELP])
  assert.equal(after.menuLost, false)
  assert.equal(after.logout, 0)
})

test('Q-221: 최고관리자 회원의 상세에는 “최고관리자는 서버 명령으로만 바꿀 수 있습니다.” 한 줄, 다른 회원에는 없음', opts, async () => {
  const out = await outOf('super')
  assert.deepEqual(out.captions, [SUPER_BY_COMMAND], JSON.stringify(out))
  const other = await outOf('focus')
  assert.deepEqual(other.captions, [])
})

// ---- 화면: 지금 상태 확인 ----

function checkFlow(name: string) {
  return async () => {
    const out = await outOf(name)
    // 답을 못 받음: 경고 하나와 “지금 상태 확인”
    assert.equal(out.cut.warnings.length, 1, JSON.stringify(out.cut))
    assert.ok(out.cut.warnings[0].includes(UNKNOWN), JSON.stringify(out.cut))
    assert.equal(out.cut.checkButton, true)
    // (1) 지금 값도 못 불러옴: 경고와 단추는 남고 그 아래 한 줄, 경고는 하나
    assert.equal(out.failed.warnings.length, 1, JSON.stringify(out.failed))
    assert.ok(out.failed.warnings[0].includes(UNKNOWN))
    assert.equal(out.failed.checkButton, true)
    assert.deepEqual(out.failed.checkFailed, [CHECK_FAILED])
    assert.equal(out.failed.warnings[0].at(-1), CHECK_FAILED)
    assert.equal(out.failed.form, true)
    assert.deepEqual(out.failed.values, TYPED)
    // (2) 옛 값: 경고가 사라지고 “저장되지 않았습니다…”, 쓴 값은 그대로
    assert.deepEqual(out.notSaved.warnings, [[CHECK_NOT_SAVED]], JSON.stringify(out.notSaved))
    assert.equal(out.notSaved.checkButton, false)
    assert.deepEqual(out.notSaved.checkFailed, [])
    assert.equal(out.notSaved.form, true)
    assert.deepEqual(out.notSaved.values, TYPED)
    // (3) 새 값: 고치기가 닫히고 “저장됐습니다”
    assert.equal(out.saved.form, false, JSON.stringify(out.saved))
    assert.deepEqual(out.saved.status, [CHECK_SAVED])
    assert.deepEqual(out.saved.warnings, [])
    assert.ok(out.saved.facts.includes('새 이름'), out.saved.facts)
    assert.ok(out.saved.facts.includes('new@example.kr'), out.saved.facts)
  }
}

test('재점검 E1-2: 내 정보 고치기의 답을 못 받은 뒤 “지금 상태 확인”: 못 불러옴·옛 값·새 값', opts, checkFlow('me'))
test('재점검 E2-1: 회원 상세 정보 고치기의 답을 못 받은 뒤 “지금 상태 확인”: 못 불러옴·옛 값·새 값', opts, checkFlow('detail'))

// ---- 화면: 포커스·비밀번호 칸·차트 ----

test('재점검 E2-8: 계정 끄기·삭제 확인창을 “취소”나 Esc로 닫으면 연 단추로 포커스가 돌아간다', opts, async () => {
  const out = await outOf('focus')
  const focus = out.focus
  for (const how of ['stay', 'esc']) {
    assert.equal(focus[`off-${how}`], 'button:계정 끄기', JSON.stringify(focus))
    assert.equal(focus[`delete-${how}`], 'button:삭제', JSON.stringify(focus))
  }
  assert.equal(out.sent, 0)
})

test('재점검 E2-8: 역할 바꾸기 확인창을 “취소”나 Esc로 닫으면(단추가 꺼짐) 새 역할 칸으로 포커스가 돌아간다', opts, async () => {
  const out = await outOf('focus')
  const focus = out.focus
  for (const how of ['stay', 'esc']) {
    assert.equal(focus[`role-${how}`], 'select:role', JSON.stringify(focus))
    // “취소”는 새 역할 칸을 원래 역할로 되돌린다(단추가 꺼짐)
    assert.equal(focus[`role-${how}-value`], 'MIDDLE', JSON.stringify(focus))
  }
})

test('재점검 E2-11: 회원 등록이 403이면 비밀번호 두 칸이 그대로이고 “권한이 없습니다”, 메뉴가 그대로라 “권한이 없어졌습니다”는 없음', opts, async () => {
  const out = await outOf('memberNew')
  const forbidden = out.forbidden
  assert.deepEqual(forbidden.passwords, ['abcdefghijkl1', 'abcdefghijkl1'], JSON.stringify(forbidden))
  assert.ok(forbidden.warnings.some((one: string[]) => one.includes(MESSAGES.FORBIDDEN)), JSON.stringify(forbidden))
  assert.equal(forbidden.menuLost, false)
  assert.equal(forbidden.form, true)
  assert.equal(forbidden.logout, 0)
})

test('409 포커스: 회원 등록의 이메일 중복(field email)이면 이메일 칸으로 포커스', opts, async () => {
  const out = await outOf('memberNew')
  assert.equal(out.duplicate.active, 'input:email', JSON.stringify(out.duplicate))
  assert.deepEqual(out.duplicate.emailErrors, ['이미 쓰는 이메일입니다'])
})

test('재점검 E1-14: 차트 화면에서 내 정보·로그인 화면으로 옮기면 recharts 글자 재기 span과 “0” 글자가 남지 않는다', opts, async () => {
  const out = await outOf('chart')
  // 차트 화면에서는 span이 생긴다(시험이 헛돌지 않음을 확인)
  assert.equal(out.onChart.span, true, JSON.stringify(out.onChart))
  assert.equal(out.again.span, true)
  assert.deepEqual(out.me, { span: false, zeros: [] })
  assert.deepEqual(out.login, { span: false, zeros: [] })
})
