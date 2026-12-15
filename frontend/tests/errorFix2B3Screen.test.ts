// 오류·디자인 점검 뒤 사용자 결정(2026-12-09) 화면 B3의 화면 시험: 관리자 “회원 관리”와 “권한·메뉴 관리”.
//   Q-204 회원 상세 새 비밀번호 칸을 입력 오류로 비우면 칸 아래 안내, Q-205 R-30 지운 회원 저장은 서버 문구로 목록에 돌아감,
//   Q-210 R-31 확인창의 아이디와 “취소” 되돌림, R-32 메뉴 탭 칸별 문구와 첫 틀린 칸 포커스, R-33 메뉴 탭 칸 이름, 회원 목록 주소의 쪽 번호(Q-206).
// 규칙만 보는 시험은 tests/errorFix2B3.test.ts. 문구는 확정 문구표의 글자 그대로와 견준다.
// 화면 시험은 tests/helpers/errorFix2B3Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다(포커스를 보므로).
// Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

// [할 일, 너비, 높이]
const opened: [string, number, number][] = [
  ['issue', 1280, 1600],
  ['confirm', 1280, 1600],
  ['deleted', 1280, 1600],
  ['menus', 1280, 1000],
  ['paging', 1280, 900],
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
      rollupOptions: { input: join(root, 'tests/helpers/errorFix2B3Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'error-fix2-b3-test')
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

const opts = { skip, timeout: 300_000 }
const AGAIN = '비밀번호를 다시 입력해 주세요'
const LENGTH = '비밀번호는 12~128자로 입력하세요'
const DELETED = '삭제된 회원입니다. 목록을 다시 불러옵니다.'
/** 결과를 함께 적어 실패하면 무엇이 보였는지 안다. */
async function outOf(name: string): Promise<Out> {
  const all = await pageOut()
  const out = all[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  return out
}
const errorsOf = (fields: Out[]) => fields.map((one) => [one.label, one.value, one.errors])

test('오류점검 R-29(Q-204): 회원 상세 새 비밀번호를 400으로 비우면 두 칸 아래 “비밀번호를 다시 입력해 주세요”, 첫 틀린 칸으로 포커스', opts, async () => {
  const out = await outOf('issue')
  assert.deepEqual(
    errorsOf(out.bad.fields),
    [
      // 틀린 칸은 그 칸의 문구와 다시 입력 안내를 한 줄로, 틀리지 않은 칸은 회색 안내(재점검 E1-11, Q-219)
      ['새 비밀번호', '', [`${LENGTH}. ${AGAIN}`]],
      ['새 비밀번호 확인', '', [AGAIN]],
    ],
    JSON.stringify(out.bad),
  )
  assert.deepEqual(out.bad.fields.map((one: Out) => one.grey), [[], [AGAIN]])
  // 틀린 칸은 도움말(“12~128자”)을 숨긴다
  assert.deepEqual(out.bad.fields[0].hint, [])
  // 안내가 칸 설명으로 이어짐(읽기 프로그램)
  assert.ok(out.bad.fields[1].described.includes(AGAIN), JSON.stringify(out.bad.fields[1]))
  assert.equal(out.bad.focus, 'new_password')
})

test('Q-204: 비운 칸에 글을 치면 그 칸의 안내만 사라지고, 409로 비워도 안내, 500으로 비우면 안내 없음', opts, async () => {
  const out = await outOf('issue')
  assert.deepEqual(errorsOf(out.typed.fields), [
    ['새 비밀번호', '', [`${LENGTH}. ${AGAIN}`]],
    ['새 비밀번호 확인', 'x', []],
  ])
  assert.deepEqual(errorsOf(out.conflict.fields), [
    ['새 비밀번호', '', [AGAIN]],
    ['새 비밀번호 확인', '', [AGAIN]],
  ])
  assert.deepEqual(errorsOf(out.server.fields), [
    ['새 비밀번호', '', []],
    ['새 비밀번호 확인', '', []],
  ])
})

test('오류점검 R-31(Q-210): 역할 바꾸기 확인창은 “(표시 이름)((아이디))의 역할을 (역할)로 바꿀까요?”, “취소”·Esc면 보내지 않고 새 역할 칸을 원래 값으로', opts, async () => {
  const out = await outOf('confirm')
  assert.equal(out.before, 'MIDDLE')
  assert.equal(out.roleTitle, '김중간(mid01)의 역할을 일반 관리자로 바꿀까요?')
  assert.deepEqual(out.roleButtons, ['취소', '바꾸기'])
  assert.deepEqual(out.afterCancel, { value: 'MIDDLE', open: false, sent: 0 })
  assert.equal(out.roleTitleUser, '김중간(mid01)의 역할을 사용자로 바꿀까요?')
  assert.deepEqual(out.afterEsc, { value: 'MIDDLE', open: false, sent: 0 })
})

test('오류점검 R-31(Q-210): 계정 끄기 확인창은 “(표시 이름)((아이디)) 계정을 끌까요?”, “취소”면 보내지 않음', opts, async () => {
  const out = await outOf('confirm')
  assert.equal(out.offTitle, '김중간(mid01) 계정을 끌까요?')
  assert.equal(out.offText, '끄면 이 회원은 로그인할 수 없습니다.')
  assert.deepEqual(out.afterOff, { sent: 0, open: false })
})

test('오류점검 R-30(Q-205): 다른 관리자가 지운 회원을 저장(정보 고치기·계정 끄기)하면 서버 문구 그대로 목록 위에 보이고 목록을 다시 부름', opts, async () => {
  const out = await outOf('deleted')
  assert.equal(out.edit.path, '/admin/members')
  assert.equal(out.edit.notice, DELETED, JSON.stringify(out.edit))
  assert.equal(out.edit.warn, true)
  assert.ok(out.edit.listCalls >= 1, JSON.stringify(out.edit))
  assert.equal(out.off.path, '/admin/members')
  assert.equal(out.off.notice, DELETED, JSON.stringify(out.off))
  assert.ok(out.off.listCalls >= 1, JSON.stringify(out.off))
})

test('오류점검 R-33(Q-210): 메뉴 탭 칸의 읽기 프로그램용 이름은 “(메뉴 이름) 이름”·“(메뉴 이름) 켜짐”', opts, async () => {
  const out = await outOf('menus')
  assert.deepEqual(
    out.start.map((row: Out) => row.labels),
    [
      ['대시보드 순서', '대시보드 이름', '대시보드 켜짐'],
      ['목록·상세 순서', '목록·상세 이름', '목록·상세 켜짐'],
      ['권한·메뉴 관리 순서', '권한·메뉴 관리 이름', '권한·메뉴 관리 켜짐'],
    ],
  )
  // 이름 칸을 비워도 칸 이름은 저장된 메뉴 이름 그대로
  assert.deepEqual(out.three.rows[0].labels, ['대시보드 순서', '대시보드 이름', '대시보드 켜짐'])
})

test('오류점검 R-32(Q-210): 메뉴 탭 400은 칸마다 그 칸 아래 “이름을 쓰세요”·“순서는 숫자로 쓰세요”·“순서는 0~9999 사이로 쓰세요”, 화면 순서로 첫 틀린 칸에 포커스', opts, async () => {
  const out = await outOf('menus')
  const [first, second, third] = out.three.rows
  assert.deepEqual(first.orderErrors, ['순서는 숫자로 쓰세요'], JSON.stringify(out.three))
  assert.deepEqual(first.nameErrors, ['이름을 쓰세요'])
  assert.deepEqual(first.invalid, ['true', 'true'])
  assert.deepEqual(first.described, [['순서는 숫자로 쓰세요'], ['이름을 쓰세요']])
  assert.deepEqual(second.orderErrors, ['순서는 0~9999 사이로 쓰세요'])
  assert.deepEqual(second.nameErrors, [])
  assert.deepEqual(second.invalid, ['true', 'false'])
  assert.deepEqual(third.orderErrors, [])
  assert.deepEqual(third.nameErrors, [])
  // 칸 아래에 모두 보였으므로 위에 따로 보일 경고가 없음
  assert.deepEqual(out.three.alerts, [])
  assert.equal(out.three.focus, '대시보드 순서')
  // 둘째 줄 이름만 틀림
  assert.deepEqual(out.second.rows[1].nameErrors, ['이름을 쓰세요'])
  assert.deepEqual(out.second.rows[0].orderErrors, [])
  assert.equal(out.second.focus, '목록·상세 이름')
})

test('Q-206(lib/paging.ts): 회원 목록 주소의 쪽 번호가 마지막 쪽보다 크면 마지막 쪽, 틀리면 1쪽. 문구 없음, 뒤로 가기에 남기지 않음', opts, async () => {
  const out = await outOf('paging')
  assert.deepEqual(out.beyond.params, { page: '3' })
  assert.equal(out.beyond.action, 'REPLACE')
  assert.deepEqual(out.zero, {})
  assert.deepEqual(out.text, {})
  assert.deepEqual(out.minus, { status: 'ACTIVE' })
  assert.deepEqual(out.good, { page: '2' })
  assert.equal(out.badAlerts, 0)
})

const WARN = 'rgb(180, 83, 9)'
const GREY = 'rgb(74, 74, 74)'

test('재점검 E1-11·D1-2(Q-219): 회원 상세 새 비밀번호에서 확인값만 다르면 확인 칸 아래 경고 한 줄 “확인값이 달랐습니다. 비밀번호를 다시 입력해 주세요”, 새 비밀번호 칸은 회색 안내, 확인 칸으로 포커스', opts, async () => {
  const out = await outOf('issue')
  assert.deepEqual(
    errorsOf(out.mismatch.fields),
    [
      ['새 비밀번호', '', [AGAIN]],
      ['새 비밀번호 확인', '', ['확인값이 달랐습니다. 비밀번호를 다시 입력해 주세요']],
    ],
    JSON.stringify(out.mismatch),
  )
  assert.deepEqual(out.mismatch.fields.map((one: Out) => one.grey), [[AGAIN], []])
  // 틀리지 않은 칸은 도움말을 그대로 둔다
  assert.deepEqual(out.mismatch.fields[0].hint, ['12~128자'])
  assert.deepEqual(out.mismatch.colors, [
    [GREY, GREY],
    [WARN, WARN],
  ])
  assert.equal(out.mismatch.focus, 'new_password_confirm')
})

test('재점검 E1-11·D1-2(Q-219): 회원 상세 새 비밀번호와 확인을 비우고 보내면 두 칸에 경고색 “필수 항목입니다”, 첫 칸으로 포커스', opts, async () => {
  const out = await outOf('issue')
  assert.deepEqual(errorsOf(out.blank.fields), [
    ['새 비밀번호', '', ['필수 항목입니다']],
    ['새 비밀번호 확인', '', ['필수 항목입니다']],
  ])
  assert.deepEqual(out.blank.colors, [
    [WARN, WARN],
    [WARN, WARN],
  ])
  assert.equal(out.blank.focus, 'new_password')
})
