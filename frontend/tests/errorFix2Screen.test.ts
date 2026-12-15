// 오류·디자인 점검 뒤 사용자 결정(2026-12-09 Q-202~214) 가운데 사용자 화면·공통의 화면 시험.
//   Q-203 가입·비밀번호 변경의 답 못 받음 문구, Q-204 비운 비밀번호 칸 안내·첫 틀린 칸 포커스·없는 화면,
//   Q-205 반영되지 않은 기간의 주소, Q-206 선택지 실패 문구·쪽 번호와 정렬·(마지막 HH:mm:ss)·반영된 결과 없음,
//   Q-207 점검 요청 409 뒤 쓴 사유를 둠, Q-214 600px 이하에서 입력 중 챗봇 단추를 숨김.
// 규칙만 보는 시험은 tests/errorFix2.test.ts. 문구는 확정 문구표의 글자 그대로와 견준다.
// 화면 시험은 tests/helpers/errorFix2Page.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다(포커스를 보므로).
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
const frames: [string, number, number][] = [
  ['signup', 1280, 1000],
  ['password', 1280, 900],
  ['member', 1280, 1000],
  ['nfIn', 1280, 700],
  ['nfOut', 1280, 700],
  ['nfCut', 1280, 700],
  ['fallback', 1280, 900],
  ['detail', 1280, 1200],
  ['compare', 1280, 900],
  ['optionsZones', 1280, 900],
  ['optionsBoth', 1280, 900],
  ['optionsCut', 1280, 900],
  ['noResult', 1280, 900],
  ['paging', 1280, 900],
  ['requests', 1280, 900],
  ['chat390', 390, 800],
  ['chat1280', 1280, 800],
]
// 고칠 때 몇 화면만 열어 보려면 ERROR_FIX2_ONLY=signup,password처럼 준다(그 밖의 시험은 결과가 없어 실패한다).
const only = process.env.ERROR_FIX2_ONLY?.split(',')
const opened = only ? frames.filter(([name]) => only.includes(name)) : frames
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
      rollupOptions: { input: join(root, 'tests/helpers/errorFix2Page.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'error-fix2-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 화면이 17개라 그 상한이 다 들어가게 넉넉히 둔다.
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
const P = '2026-11-30 00:00:00'
const P2 = '2026-11-29 00:00:00'
const AGAIN = '비밀번호를 다시 입력해 주세요'
const FALLBACK = '그 기간의 결과가 없어 가장 최근 기간을 보여 줍니다.'
const inquiry = (id: string) => `문의 번호: ${id} (계속 안 되면 이 번호를 관리자에게 알려 주세요)`
/** 결과를 함께 적어 실패하면 무엇이 보였는지 안다. */
async function outOf(name: string): Promise<Out> {
  const all = await pageOut()
  const out = all[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  return out
}

test('오류점검 R-9(Q-203): 가입을 보냈는데 답을 못 받으면 “가입됐는지 알 수 없습니다. 로그인해 보세요.”, 쓴 칸은 남고 단추는 없다', opts, async () => {
  const out = await outOf('signup')
  assert.deepEqual(out.cut.alerts, [['가입됐는지 알 수 없습니다. 로그인해 보세요.']], JSON.stringify(out.cut))
  assert.deepEqual(out.cut.buttons, [])
  assert.deepEqual(out.cut.values, {
    login_id: 'new_user',
    display_name: '새 사람',
    email: 'new@example.com',
    phone: '010-1234-5678',
    password: 'abcdefghijkl1',
    password_confirm: 'abcdefghijkl1',
  })
  assert.deepEqual(out.cut.again, [])
})

test('오류점검 R-28·R-29(Q-204): 가입 400 뒤 첫 틀린 칸(화면 순서)으로 포커스, 비운 두 칸 아래 안내, 다시 쓴 칸은 안내가 사라진다', opts, async () => {
  const out = await outOf('signup')
  assert.equal(out.invalid.active, 'login_id', JSON.stringify(out.invalid))
  assert.deepEqual(out.invalid.again, ['password', 'password_confirm'])
  assert.deepEqual(out.invalid.values, { password: '', password_confirm: '' })
  // 틀리지 않고 비우기만 한 칸의 안내는 회색 줄(재점검 E1-11, Q-219)이라 경고 문구에는 없다
  assert.ok(!out.invalid.errors.includes(AGAIN), JSON.stringify(out.invalid.errors))
  assert.deepEqual(out.typed.again, ['password_confirm'])
})

test('오류점검 R-29(Q-204): 가입 500은 칸을 비우지만 안내는 없고 문의 번호 줄이 보인다', opts, async () => {
  const out = await outOf('signup')
  assert.deepEqual(out.server.again, [], JSON.stringify(out.server))
  assert.deepEqual(out.server.values, { password: '', password_confirm: '' })
  assert.ok(out.server.alerts.some((one: string[]) => one.includes(inquiry('sg5'))), JSON.stringify(out.server.alerts))
})

test('오류점검 R-28(Q-204·Q-219): 칸이 있는 409(아이디 중복)는 그 칸으로 포커스, 칸 없는 400은 옮기지 않는다(409도 비운 칸 안내는 보임)', opts, async () => {
  const out = await outOf('signup')
  // 409도 첫 틀린 칸으로(2026-12-10 사용자 결정, 요구사항 6절 “(400·409)… 첫 틀린 칸으로 포커스”)
  assert.equal(out.conflict.active, 'login_id', JSON.stringify(out.conflict))
  assert.deepEqual(out.conflict.again, ['password', 'password_confirm'])
  assert.equal(out.noField.active, 'phone', JSON.stringify(out.noField))
})

test('오류점검 R-9(Q-203): 비밀번호 변경이 답을 못 받으면 “바뀌었는지 알 수 없습니다. …”, 세 칸이 남고 단추는 없다', opts, async () => {
  const out = await outOf('password')
  assert.deepEqual(out.cut.alerts, [['바뀌었는지 알 수 없습니다. 새 비밀번호로 로그인되는지 확인해 주세요.']], JSON.stringify(out.cut))
  assert.deepEqual(out.cut.buttons, [])
  assert.deepEqual(out.cut.values, {
    current_password: 'old-password-1',
    new_password: 'new-password-12',
    new_password_confirm: 'new-password-12',
  })
  assert.deepEqual(out.cut.again, [])
})

test('오류점검 R-28·R-29(Q-204): 비밀번호 변경 400(현재 비밀번호 다름)은 세 칸 모두 안내, 현재 비밀번호 칸으로 포커스. 500은 안내 없음', opts, async () => {
  const out = await outOf('password')
  assert.equal(out.invalid.active, 'current_password', JSON.stringify(out.invalid))
  // 현재 비밀번호 칸은 틀린 칸이라 경고 한 줄, 새 비밀번호 두 칸은 회색 안내(재점검 E1-11, Q-219).
  // 이 화면은 앞에서 답을 못 받았으므로 현재 비밀번호 칸은 Q-216 문구만(재점검 E1-4)
  assert.deepEqual(out.invalid.again, ['new_password', 'new_password_confirm'])
  assert.deepEqual(out.invalid.errors, ['현재 비밀번호가 맞지 않습니다. 방금 바뀌었을 수 있으니 새 비밀번호를 현재 비밀번호 칸에 써 보세요.'])
  assert.deepEqual(out.invalid.values, { current_password: '', new_password: '', new_password_confirm: '' })
  assert.deepEqual(out.server.again, [], JSON.stringify(out.server))
  assert.deepEqual(out.server.values, { current_password: '', new_password: '', new_password_confirm: '' })
})

test('오류점검 R-28·R-29(Q-204): 회원 등록도 409(이메일 중복) 뒤 비운 칸 안내, 400 뒤 첫 틀린 칸으로 포커스', opts, async () => {
  const out = await outOf('member')
  // 답에 field가 없어도 코드(DUPLICATE_EMAIL)로 이메일 칸에 문구가 붙어 틀린 칸이 되므로 이메일 칸으로 포커스
  // (409도 틀린 칸으로 본다). field가 있는 409는 tests/recheckA2.test.ts가 본다.
  assert.equal(out.conflict.active, 'email', JSON.stringify(out.conflict))
  assert.deepEqual(out.conflict.again, ['password', 'password_confirm'])
  assert.ok(out.conflict.errors.includes('이미 쓰는 이메일입니다'), JSON.stringify(out.conflict.errors))
  assert.equal(out.invalid.active, 'login_id', JSON.stringify(out.invalid))
  assert.deepEqual(out.invalid.again, ['password', 'password_confirm'])
})

test('오류점검 R-27(Q-204): 로그인했으면 없는 화면은 위쪽 띠·메뉴 줄 안에 “없는 화면입니다. 주소를 확인해 주세요”', opts, async () => {
  const out = await outOf('nfIn')
  assert.deepEqual(out.page, {
    h1: '없는 화면입니다. 주소를 확인해 주세요',
    shell: true,
    menubar: true,
    link: [['처음 화면으로', '/']],
    path: '/없는/주소',
  })
})

test('오류점검 R-27(Q-204): 로그인하지 않았거나 확인이 끊기면 메뉴 없는 상자에 보이고 로그인 화면으로 가지 않는다', opts, async () => {
  for (const name of ['nfOut', 'nfCut']) {
    const out = await outOf(name)
    assert.deepEqual(
      out.page,
      { h1: '없는 화면입니다. 주소를 확인해 주세요', shell: false, menubar: false, link: [['처음 화면으로', '/']], path: '/없는/주소' },
      name,
    )
  }
})

test('오류점검 R-8(Q-205): 목록에서 반영되지 않은 기간이면 가장 새 기간으로 열고 알림. 같은 기간이면 남고 다른 기간을 고르면 사라진다', opts, async () => {
  const out = await outOf('fallback')
  assert.equal(out.bins.path, `/bins?period=${P}`, JSON.stringify(out.bins))
  assert.ok(out.bins.notices.includes(FALLBACK), JSON.stringify(out.bins))
  assert.ok(out.sameKept.notices.includes(FALLBACK), JSON.stringify(out.sameKept))
  assert.ok(!out.other.notices.includes(FALLBACK), JSON.stringify(out.other))
})

test('오류점검 R-36(Q-206): 목록 제목 줄 끝에 “(마지막 HH:mm:ss)”', opts, async () => {
  const out = await outOf('fallback')
  assert.match(out.bins.meta, /순서는 전체 수거함에서의 수거 순서 \(마지막 \d{2}:\d{2}:\d{2}\)$/, out.bins.meta)
})

test('오류점검 R-8(Q-205): 대시보드·구역 상세·수거함 상세도 반영되지 않은 기간이면 가장 새 기간으로 열고 알린다', opts, async () => {
  const fallback = await outOf('fallback')
  assert.equal(fallback.dashboard.path, `/dashboard?period=${P}`)
  assert.ok(fallback.dashboard.notices.includes(FALLBACK), JSON.stringify(fallback.dashboard))
  assert.equal(fallback.zone.path, `/zones/PZ005?period=${P}`)
  assert.ok(fallback.zone.notices.includes(FALLBACK), JSON.stringify(fallback.zone))
  const detail = await outOf('detail')
  assert.equal(detail.fallback.path, `/bins/B001?period=${P}`)
  assert.ok(detail.fallback.notices.includes(FALLBACK), JSON.stringify(detail.fallback))
})

test('오류점검 R-8(Q-205): 기간 비교는 고른 기간만 가장 새 기간으로 바꾸고 비교 기간은 그대로 둔다', opts, async () => {
  const out = await outOf('compare')
  assert.equal(out.page.params.period, P)
  assert.equal(out.page.params.compare, P2)
  assert.ok(out.page.notices.includes(FALLBACK), JSON.stringify(out.page))
})

test('오류점검 R-39(Q-207): 점검 요청 409 뒤 위쪽 내 요청만 다시 부르고 쓴 사유와 문구는 남는다', opts, async () => {
  const out = await outOf('detail')
  const dup = out.duplicate
  assert.equal(dup.reason, '쓴 사유입니다', JSON.stringify(dup))
  assert.ok(dup.alerts.some((one: string[]) => one.includes('이미 처리 중인 요청이 있습니다')), JSON.stringify(dup.alerts))
  assert.equal(dup.blocked, false, '“처리 중인 요청이 있어…” 줄이 보임')
  assert.ok(dup.facts.includes('다른 창에서 낸 사유'), JSON.stringify(dup.facts))
  assert.equal(dup.detailGets, 1, JSON.stringify(dup))
  assert.equal(dup.inspectionGets, 0, '내 점검 요청 목록을 다시 부름')
})

test('오류점검 R-7·R-20(Q-206·Q-202): 구역 선택지만 실패하면 “구역 목록을 불러오지 못했습니다”와 문의 번호, 목록은 그대로', opts, async () => {
  const out = await outOf('optionsZones')
  assert.deepEqual(out.page.alerts, [['구역 목록을 불러오지 못했습니다', inquiry('z1'), '다시 시도']], JSON.stringify(out.page))
})

test('오류점검 R-7(Q-206): 기간·구역 선택지가 모두 실패하면 “기간·구역 목록을 불러오지 못했습니다”, 문의 번호는 둘 다', opts, async () => {
  const out = await outOf('optionsBoth')
  assert.deepEqual(
    out.page.alerts,
    [['기간·구역 목록을 불러오지 못했습니다', inquiry('p1'), inquiry('z1'), '다시 시도']],
    JSON.stringify(out.page),
  )
  // 기간 목록이 실패해도 화면을 그렸다 지웠다 하며 끝없이 다시 부르지 않는다(PeriodGate의 keptRoute)
  assert.ok(out.got['GET /api/periods'] <= 3, JSON.stringify(out.got))
  assert.ok(out.got['GET /api/bins'] <= 2, JSON.stringify(out.got))
})

test('오류점검 R-7(Q-206): 선택지 실패가 모두 연결 끊김이면 “서버에 연결할 수 없습니다”', opts, async () => {
  const out = await outOf('optionsCut')
  assert.deepEqual(out.page.alerts, [['서버에 연결할 수 없습니다', '다시 시도']], JSON.stringify(out.page))
})

test('오류점검 R-37(Q-206): 반영된 결과가 하나도 없으면 목록·대시보드·기간 비교 모두 안내와 “새로고침” 단추(누르면 다시 물음)', opts, async () => {
  const out = await outOf('noResult')
  for (const name of ['bins', 'dashboard', 'compare']) {
    assert.deepEqual(out[name].texts, ['반영된 결과가 없습니다', '관리자가 결과를 반영하면 볼 수 있습니다.', '새로고침'], name)
    assert.equal(out[name].refetched, true, name)
  }
})

test('오류점검 R-34·R-35(Q-206): 목록 주소의 쪽 번호·정렬이 틀리면 1쪽·기본 정렬, 마지막 쪽보다 크면 마지막 쪽(주소를 바꿈)', opts, async () => {
  const out = await outOf('paging')
  assert.deepEqual(out.beyond.params, { period: P, page: '3' })
  assert.equal(out.beyond.back, 'REPLACE')
  assert.deepEqual(out.badSort, { period: P, order: 'desc' })
  assert.deepEqual(out.badOrder, { period: P, sort: 'bin_id' })
  assert.deepEqual(out.badPage, { period: P })
  assert.deepEqual(out.zeroPage, { period: P })
  assert.deepEqual(out.huge, { period: P, page: '3' })
  assert.deepEqual(out.good, { period: P, sort: 'fill_pct', order: 'desc', page: '2' })
})

test('오류점검 R-34·R-35(Q-206): 내 점검 요청 주소의 쪽 번호도 같다', opts, async () => {
  const out = await outOf('requests')
  assert.deepEqual(out.beyond, { page: '3' })
  assert.deepEqual(out.zero, {})
  assert.deepEqual(out.text, {})
  assert.deepEqual(out.good, { page: '2' })
})

test('Q-214: 600px 이하에서 글을 치는 칸(검색·고르기)에 포커스가 있는 동안 챗봇 단추를 숨기고, 단추에 있거나 나오면 보인다', opts, async () => {
  const out = await outOf('chat390')
  assert.equal(out.width, 390)
  assert.equal(out.before.display, 'grid', JSON.stringify(out))
  assert.deepEqual(out.search, { display: 'none', focused: true }, JSON.stringify(out))
  assert.deepEqual(out.select, { display: 'none', focused: true }, JSON.stringify(out))
  assert.deepEqual(out.button, { display: 'grid', focused: true }, JSON.stringify(out))
  assert.equal(out.after.display, 'grid', JSON.stringify(out))
})

test('Q-214: 601px 이상에서는 입력 칸에 포커스가 있어도 챗봇 단추가 보인다', opts, async () => {
  const out = await outOf('chat1280')
  assert.deepEqual(out.search, { display: 'grid', focused: true }, JSON.stringify(out))
  assert.deepEqual(out.select, { display: 'grid', focused: true }, JSON.stringify(out))
})
