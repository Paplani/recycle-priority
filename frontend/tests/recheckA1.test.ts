// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 A1(비밀번호·로그인 문구)의 시험.
//   Q-216 가입·비밀번호 변경의 답을 못 받은 뒤 다시 보냄(재점검 E1-3·4), Q-217 로그인 잠김의 남은 시간(재점검 E1-9),
//   Q-218 CSRF 문구(화면에 박아 둔 글 없음, 재점검 E1-10), Q-219 비운 비밀번호 칸의 한 줄 문구·색(재점검 E1-11·E2-10·D1-2).
// 규칙 시험은 바로 돌리고, 화면 시험은 tests/helpers/recheckA1Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다.
// Chrome이 없으면 화면 시험은 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다. 문구는 요구사항 6절의 글자 그대로와 견준다.
// 회원 상세의 새 비밀번호(Q-219)는 tests/errorFix2B3Screen.test.ts가 본다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ApiError, withAfterUnknownMessage, fieldMessage } from '../src/api/errors.ts'
import { loginLockedMessage, MESSAGES } from '../src/api/messages.ts'
import { passwordAgainLine } from '../src/lib/password.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [할 일, 너비, 높이]
const frames: [string, number, number][] = [
  ['signup', 1280, 1000],
  ['signupPlain', 1280, 1000],
  ['password', 1280, 900],
  ['member', 1280, 1000],
  ['lock', 1280, 700],
  ['lockEnd', 1280, 700],
]
const opened = frames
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
      rollupOptions: { input: join(root, 'tests/helpers/recheckA1Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'recheck-a1-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 잠김 화면은 초를 세므로 넉넉히 둔다.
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
const AGAIN = '비밀번호를 다시 입력해 주세요'
const WARN = 'rgb(180, 83, 9)'
const GREY = 'rgb(74, 74, 74)'
const SIGNUP_AFTER = '이미 쓰는 아이디입니다. 방금 가입이 됐을 수 있으니 로그인해 보세요.'
const PASSWORD_AFTER = '현재 비밀번호가 맞지 않습니다. 방금 바뀌었을 수 있으니 새 비밀번호를 현재 비밀번호 칸에 써 보세요.'
/** 결과를 함께 적어 실패하면 무엇이 보였는지 안다. */
async function outOf(name: string): Promise<Out> {
  const all = await pageOut()
  const out = all[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  return out
}
/** 칸 하나의 모습에서 [경고 줄, 회색 줄, 글자색, 테두리색] */
const look = (box: Out) => [box.errors, box.grey, box.color, box.border]
const warnLine = (text: string) => [[text], [], WARN, WARN]
const greyLine = [[], [AGAIN], GREY, GREY]

// ---- 규칙 ----

test('재점검 E1-3·4(Q-216): 덧붙인 문구는 요구사항 6절 글자 그대로', () => {
  assert.equal(MESSAGES.SIGNUP_DUPLICATE_AFTER_UNKNOWN, SIGNUP_AFTER)
  assert.equal(MESSAGES.PASSWORD_MISMATCH_AFTER_UNKNOWN, PASSWORD_AFTER)
})

test('재점검 E1-3·4(Q-216): 답을 못 받은 뒤에만 그 코드의 문구를 바꾸고, 칸의 errors 항목도 같이 바꾼다', async () => {
  const seen = { current: false }
  const fail = (error: ApiError) => Promise.reject(error)
  const mismatch = () =>
    new ApiError(400, 'CURRENT_PASSWORD_MISMATCH', {
      message: '현재 비밀번호가 맞지 않습니다',
      field: 'current_password',
      errors: [{ field: 'current_password', message: '현재 비밀번호가 맞지 않습니다' }],
    })
  const blank = new ApiError(400, 'VALIDATION_ERROR', {
    message: '필수 항목입니다',
    field: 'current_password',
    errors: [{ field: 'current_password', message: '필수 항목입니다' }],
  })
  const caught = (work: Promise<unknown>) => work.then(() => assert.fail('실패해야 함'), (error: ApiError) => error)
  const wrap = (error: ApiError) => withAfterUnknownMessage(fail(error), seen, 'CURRENT_PASSWORD_MISMATCH', PASSWORD_AFTER)
  // 답을 못 받은 일이 없으면 그대로
  assert.equal(fieldMessage(await caught(wrap(mismatch())), 'current_password'), '현재 비밀번호가 맞지 않습니다')
  assert.equal(seen.current, false)
  // 토큰을 받지 못해 보내지 않은 것(NETWORK)은 세지 않음
  await caught(wrap(new ApiError(0, 'NETWORK', { message: MESSAGES.NETWORK })))
  assert.equal(seen.current, false)
  // 답을 못 받음 → 다음 실패부터 바꿈
  await caught(wrap(new ApiError(0, 'RESULT_UNKNOWN', { message: MESSAGES.PASSWORD_UNKNOWN })))
  assert.equal(seen.current, true)
  const after = await caught(wrap(mismatch()))
  assert.equal(after.message, PASSWORD_AFTER)
  assert.equal(after.status, 400)
  assert.equal(after.code, 'CURRENT_PASSWORD_MISMATCH')
  assert.equal(fieldMessage(after, 'current_password'), PASSWORD_AFTER)
  // 다른 코드(현재 비밀번호 빈칸)는 바꾸지 않음(Q-219)
  assert.equal(fieldMessage(await caught(wrap(blank)), 'current_password'), '필수 항목입니다')
})

test('재점검 E1-11(Q-219): 비운 비밀번호 칸이 틀린 칸이면 그 칸의 문구와 다시 입력 안내를 한 줄로. “필수 항목입니다”·Q-216 문구는 그대로', () => {
  assert.equal(passwordAgainLine('확인값이 다릅니다'), '확인값이 달랐습니다. 비밀번호를 다시 입력해 주세요')
  assert.equal(passwordAgainLine('비밀번호는 12~128자로 입력하세요'), '비밀번호는 12~128자로 입력하세요. 비밀번호를 다시 입력해 주세요')
  assert.equal(passwordAgainLine('현재 비밀번호가 맞지 않습니다'), '현재 비밀번호가 맞지 않습니다. 비밀번호를 다시 입력해 주세요')
  assert.equal(passwordAgainLine('필수 항목입니다'), '필수 항목입니다')
  assert.equal(passwordAgainLine(PASSWORD_AFTER), PASSWORD_AFTER)
  assert.equal(passwordAgainLine(SIGNUP_AFTER), SIGNUP_AFTER)
})

test('재점검 E1-9(Q-217): 잠김 문구의 남은 시간은 서버와 같은 분·초 모양, 0이면 “이제 다시 로그인할 수 있습니다”', () => {
  assert.equal(loginLockedMessage(599), '로그인이 잠겼습니다. 9분 59초 뒤 다시 시도하세요')
  assert.equal(loginLockedMessage(600), '로그인이 잠겼습니다. 10분 뒤 다시 시도하세요')
  assert.equal(loginLockedMessage(59), '로그인이 잠겼습니다. 59초 뒤 다시 시도하세요')
  assert.equal(loginLockedMessage(61), '로그인이 잠겼습니다. 1분 1초 뒤 다시 시도하세요')
  assert.equal(loginLockedMessage(1), '로그인이 잠겼습니다. 1초 뒤 다시 시도하세요')
  assert.equal(loginLockedMessage(0), '이제 다시 로그인할 수 있습니다')
})

test('재점검 E1-10(Q-218): CSRF 문구는 서버 문구를 그대로 보이고 화면 코드에 박아 둔 글이 없다', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? files(path) : [path]
    })
  const found = files(join(root, 'src')).filter((path) => readFileSync(path, 'utf8').includes('보안 확인'))
  assert.deepEqual(found, [])
})

// ---- 화면 ----

test('재점검 E1-11(Q-219): 가입에서 확인값만 다르면 확인 칸 아래 경고 한 줄, 비밀번호 칸은 회색 안내와 도움말, 확인 칸으로 포커스', opts, async () => {
  const out = await outOf('signup')
  assert.equal(out.mismatch.active, 'password_confirm', JSON.stringify(out.mismatch))
  assert.deepEqual(look(out.mismatch.boxes.password), greyLine, JSON.stringify(out.mismatch.boxes))
  assert.deepEqual(out.mismatch.boxes.password.hint, ['12~128자'])
  assert.deepEqual(look(out.mismatch.boxes.password_confirm), warnLine('확인값이 달랐습니다. 비밀번호를 다시 입력해 주세요'))
})

test('재점검 E1-11(Q-219): 가입에서 비밀번호가 11자면 비밀번호 칸 아래 한 줄(도움말 숨김), 확인 칸은 회색 안내', opts, async () => {
  const out = await outOf('signup')
  assert.equal(out.length.active, 'password', JSON.stringify(out.length))
  assert.deepEqual(look(out.length.boxes.password), warnLine('비밀번호는 12~128자로 입력하세요. 비밀번호를 다시 입력해 주세요'))
  assert.deepEqual(out.length.boxes.password.hint, [])
  assert.deepEqual(look(out.length.boxes.password_confirm), greyLine)
})

test('재점검 E1-11(Q-219): 가입에서 비밀번호와 확인을 비우고 보내면 두 칸에 경고색 “필수 항목입니다”, 첫 칸으로 포커스', opts, async () => {
  const out = await outOf('signup')
  assert.equal(out.blank.active, 'password', JSON.stringify(out.blank))
  assert.deepEqual(look(out.blank.boxes.password), warnLine('필수 항목입니다'))
  assert.deepEqual(look(out.blank.boxes.password_confirm), warnLine('필수 항목입니다'))
})

test('재점검 E1-3(Q-216): 가입의 답을 못 받은 뒤 다시 보내 아이디 중복이면 아이디 칸에 덧붙인 문구, 비밀번호 칸은 회색 안내', opts, async () => {
  const out = await outOf('signup')
  assert.deepEqual(out.cut.alerts, [['가입됐는지 알 수 없습니다. 로그인해 보세요.']])
  assert.deepEqual(out.again.loginId.errors, [SIGNUP_AFTER], JSON.stringify(out.again))
  assert.deepEqual(out.again.alerts, [])
  assert.deepEqual(look(out.again.boxes.password), greyLine)
  assert.deepEqual(look(out.again.boxes.password_confirm), greyLine)
})

test('재점검 E1-3(Q-216): 답을 못 받은 일이 없으면 아이디 중복은 지금 문구 그대로', opts, async () => {
  const out = await outOf('signupPlain')
  assert.deepEqual(out.plain.loginId.errors, ['이미 쓰는 아이디입니다'], JSON.stringify(out.plain))
  assert.deepEqual(out.plain.alerts, [])
})

test('재점검 E1-11(Q-219): 비밀번호 변경에서 현재 비밀번호를 비우고 보내면 그 칸에 경고색 “필수 항목입니다”, 새 비밀번호 두 칸은 회색 안내', opts, async () => {
  const out = await outOf('password')
  assert.equal(out.blank.active, 'current_password', JSON.stringify(out.blank))
  assert.deepEqual(look(out.blank.boxes.current_password), warnLine('필수 항목입니다'), JSON.stringify(out.blank.boxes))
  assert.deepEqual(look(out.blank.boxes.new_password), greyLine)
  assert.deepEqual(look(out.blank.boxes.new_password_confirm), greyLine)
  assert.deepEqual(out.blank.alerts, [])
})

test('재점검 E1-11(Q-219): 비밀번호 변경에서 현재 비밀번호가 틀리면 그 칸에 경고 한 줄, 새 비밀번호 두 칸은 회색 안내, 현재 비밀번호 칸으로 포커스', opts, async () => {
  const out = await outOf('password')
  assert.equal(out.mismatch.active, 'current_password', JSON.stringify(out.mismatch))
  assert.deepEqual(look(out.mismatch.boxes.current_password), warnLine('현재 비밀번호가 맞지 않습니다. 비밀번호를 다시 입력해 주세요'))
  assert.deepEqual(look(out.mismatch.boxes.new_password), greyLine)
  assert.deepEqual(look(out.mismatch.boxes.new_password_confirm), greyLine)
  assert.deepEqual(out.mismatch.alerts, [])
})

test('재점검 E1-4(Q-216·Q-219): 비밀번호 변경의 답을 못 받은 뒤 다시 보내 현재 비밀번호가 다르면 그 칸에 Q-216 문구만. 비워 보낸 것은 “필수 항목입니다”', opts, async () => {
  const out = await outOf('password')
  assert.deepEqual(out.cut.alerts, [['바뀌었는지 알 수 없습니다. 새 비밀번호로 로그인되는지 확인해 주세요.']])
  assert.equal(out.after.active, 'current_password', JSON.stringify(out.after))
  assert.deepEqual(look(out.after.boxes.current_password), warnLine(PASSWORD_AFTER), JSON.stringify(out.after.boxes))
  assert.deepEqual(look(out.after.boxes.new_password), greyLine)
  assert.deepEqual(out.after.alerts, [])
  assert.deepEqual(look(out.afterBlank.boxes.current_password), warnLine('필수 항목입니다'), JSON.stringify(out.afterBlank.boxes))
})

test('재점검 E2-10(Q-219): 회원 등록도 확인값만 다르면 확인 칸 아래 경고 한 줄, 두 칸을 비우고 보내면 “필수 항목입니다”', opts, async () => {
  const out = await outOf('member')
  assert.equal(out.mismatch.active, 'password_confirm', JSON.stringify(out.mismatch))
  assert.deepEqual(look(out.mismatch.boxes.password), greyLine)
  assert.deepEqual(look(out.mismatch.boxes.password_confirm), warnLine('확인값이 달랐습니다. 비밀번호를 다시 입력해 주세요'))
  assert.equal(out.blank.active, 'password')
  assert.deepEqual(look(out.blank.boxes.password), warnLine('필수 항목입니다'))
  assert.deepEqual(look(out.blank.boxes.password_confirm), warnLine('필수 항목입니다'))
})

test('재점검 E1-9(Q-217): 로그인 잠김의 남은 시간은 1초마다 줄고(1분 1초 → 1분 → 59초) 비밀번호 칸은 비우지 않는다', opts, async () => {
  const out = await outOf('lock')
  const texts = out.seen.map((one: Out) => one.alerts)
  assert.deepEqual(
    texts,
    [
      [['로그인이 잠겼습니다. 1분 1초 뒤 다시 시도하세요']],
      [['로그인이 잠겼습니다. 1분 뒤 다시 시도하세요']],
      [['로그인이 잠겼습니다. 59초 뒤 다시 시도하세요']],
    ],
    JSON.stringify(out.seen),
  )
  assert.equal(out.password, 'wrong-password-1')
})

test('재점검 E1-9(Q-217): 남은 시간이 0이 되면 잠김 문구 대신 “이제 다시 로그인할 수 있습니다”', opts, async () => {
  const out = await outOf('lockEnd')
  assert.deepEqual(
    out.seen.map((one: Out) => [one.alerts, one.status]),
    [
      [[['로그인이 잠겼습니다. 2초 뒤 다시 시도하세요']], []],
      [[['로그인이 잠겼습니다. 1초 뒤 다시 시도하세요']], []],
      [[], ['이제 다시 로그인할 수 있습니다']],
      [[], ['이제 다시 로그인할 수 있습니다']],
    ],
    JSON.stringify(out.seen),
  )
})
