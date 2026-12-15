// 사용자 입장 QA 뒤 화면 고침 둘째 묶음의 시험(Q-192·Q-194·Q-196·Q-198·Q-199).
//   Q-196: 기간 비교 값 칸에 유효 관측 건수, 차이 옆 늘어남·줄어듦·같음. 색은 바꾸지 않음.
//   Q-192: 이미 반영된 기간을 바꾸는 묶음이면 검사 요약의 알림과 반영 확인창. 떠나기 확인창과 겹치지 않음.
//   Q-194: 역할 바꾸기·계정 끄기 확인창. “취소”면 보내지 않음.
//   Q-199: 접근이 꺼진 메뉴 줄의 기능 6칸 흐림, 메뉴 이름을 화면 제목에, 내 점검 요청 안내.
//   Q-198: 600px 이하 내 점검 요청 표는 줄마다 카드, “취소” 단추가 카드 안.
// 화면 시험은 tests/helpers/userQaBPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 연다. Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로).
// 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { MenuCode } from '../src/api/types.ts'
import { FIRST_MENU_NAMES, menuName } from '../src/auth/session.ts'
import { REQUEST_GUIDE } from '../src/lib/inspections.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const skip = existsSync(chrome) ? false : 'Chrome 없음'

test('Q-199: 메뉴 이름을 처음 이름에서 바꿨을 때만 그 이름. 처음 이름·못 찾음·빈칸이면 정한 이름', () => {
  const menu = (code: MenuCode, name: string) => ({ code, name, path: null, area: 'USER' as const, in_nav: true, actions: [] })
  // 처음 이름 그대로면 화면 이름 그대로(앞뒤 빈칸은 무시)
  const first = { menus: (Object.entries(FIRST_MENU_NAMES) as [MenuCode, string][]).map(([code, name]) => menu(code, ` ${name} `)) }
  assert.equal(menuName(first, 'DASHBOARD', '대시보드'), '대시보드')
  assert.equal(menuName(first, 'BINS', '목록'), '목록')
  assert.equal(menuName(first, 'INSPECTIONS', '내 점검 요청'), '내 점검 요청')
  assert.equal(menuName(first, 'QUEUE', '수거 작업 대기 목록'), '수거 작업 대기 목록')
  assert.equal(menuName(first, 'PERMISSIONS', '권한·메뉴 관리'), '권한·메뉴 관리')
  // 바꾼 이름이면 그 이름(앞뒤 빈칸은 뗌)
  const renamed = { menus: [menu('DASHBOARD', '현황판'), menu('BINS', ' 수거함 목록 '), menu('MEMBERS', '  ')] }
  assert.equal(menuName(renamed, 'DASHBOARD', '대시보드'), '현황판')
  assert.equal(menuName(renamed, 'BINS', '목록'), '수거함 목록')
  // 빈칸이거나 메뉴가 없으면 화면 이름
  assert.equal(menuName(renamed, 'MEMBERS', '회원 관리'), '회원 관리')
  assert.equal(menuName(renamed, 'QUEUE', '수거 작업 대기 목록'), '수거 작업 대기 목록')
  assert.equal(menuName(undefined, 'DASHBOARD', '대시보드'), '대시보드')
})

test('Q-199: 화면의 처음 메뉴 이름 표가 서버의 처음 메뉴 데이터와 같음', () => {
  const file = join(root, '../backend/migrations/versions/0002_first_menus.py')
  if (!existsSync(file)) return
  const rows = [...readFileSync(file, 'utf-8').matchAll(/\("([A-Z]+)", "([^"]+)", "\/[^"]*",/g)]
  const server = Object.fromEntries(rows.map((row) => [row[1], row[2]]))
  // 지난 자료 재생은 뒤에 더한 메뉴라 따로 있다(설계 3.2절, FR-32).
  const replay = /\('(REPLAY)', '([^']+)', '\/replay'/.exec(readFileSync(join(root, '../backend/migrations/versions/0005_replay_menu.py'), 'utf-8'))
  assert.ok(replay)
  server[replay[1]!] = replay[2]
  assert.deepEqual(server, { ...FIRST_MENU_NAMES })
})

// [이름, 너비, 높이, 할 일]
const frames: [string, number, number, string][] = [
  ['compare', 1280, 900, 'compare'],
  ['results', 1280, 1000, 'results'],
  ['members', 1280, 900, 'members'],
  ['permissions', 1280, 900, 'permissions'],
  ['requests', 1280, 900, 'requests'],
  ['requestsNarrow', 390, 844, 'requestsNarrow'],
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
      rollupOptions: { input: join(root, 'tests/helpers/userQaBPage.tsx'), output: { codeSplitting: false } },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))
  const entry = outputs.find((one) => one.type === 'chunk' && one.isEntry)
  assert.ok(entry && entry.type === 'chunk', '묶은 파일이 없음')
  const css = outputs.find((one) => one.type === 'asset' && one.fileName.endsWith('.css'))
  // 잠깐 쓰는 파일은 frontend 안(node_modules/.cache)에 두고 끝나면 지운다.
  const dir = join(root, 'node_modules', '.cache', 'user-qa-b-test')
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
        // 화면은 요소가 나타날 때까지 기다린다(단계마다 10초까지). 그 상한이 다 들어가게 넉넉히 둔다.
        '--virtual-time-budget=60000',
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

const WARN = 'rgb(180, 83, 9)' // --warn #B45309
const GREEN = 'rgb(20, 83, 45)' // --text #14532D

test('Q-196·Q-199: 기간 비교의 유효 관측 건수와 늘어남·줄어듦, 대시보드 탭 이름은 메뉴 이름', { skip, timeout: 180_000 }, async () => {
  const out = (await pageOut()).compare!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual(out.values, ['초과 9건 · 유효 관측 343건', '초과 12건 · 유효 관측 360건', '-3건 줄어듦'])
  // 색은 바꾸지 않는다: 경고색도 초록 글자도 아닌 회색
  assert.notEqual(out.countColor, WARN)
  assert.notEqual(out.countColor, GREEN)
  assert.notEqual(out.diffColor, WARN)
  // 대시보드 탭 이름은 메뉴 이름, 기간 비교 탭과 제목은 정한 이름
  assert.deepEqual(out.tabs, ['현황판', '기간 비교'])
  assert.equal(out.title, '기간 비교')
})

test('Q-192: 이미 반영된 기간이면 검사 요약에 알림, 반영 전에 확인창. 취소는 머물고, 떠나기 확인창이 뜨면 닫힌다', { skip, timeout: 180_000 }, async () => {
  const out = (await pageOut()).results!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.ok(String(out.summary).includes('이미 반영된 기간을 바꿉니다'), String(out.summary))
  assert.deepEqual(out.asked, [
    {
      title: '이미 반영된 기간을 바꿉니다',
      text: '2026-11-30 00:00:00 ~ 2026-12-01 00:00:00 결과를 올린 파일로 바꿉니다. 되돌리려면 앞의 파일을 다시 올려 반영하세요.',
      buttons: ['취소', '반영'],
    },
  ])
  assert.deepEqual(out.afterCancel, { dialogs: 0, applied: 0 })
  assert.deepEqual(out.afterApply, { dialogs: 0, applied: 1 })
  assert.deepEqual(out.whenLeaving, { dialogs: 0, applied: 1 })
  assert.deepEqual(out.afterStay, { dialogs: 0 })
  // 새 기간: 알림도 확인창도 없이 바로 반영
  assert.deepEqual(out.newPeriod, { notice: false, dialogs: 0, applied: 2 })
})

test('Q-194·Q-210: 역할 바꾸기·계정 끄기는 확인창(이름 뒤에 아이디). “취소”면 아무것도 보내지 않고 새 역할 칸은 원래 값, 켜기는 묻지 않는다', { skip, timeout: 180_000 }, async () => {
  const out = (await pageOut()).members!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual(out.role, [{ title: '홍길동(user3)의 역할을 중간관리자로 바꿀까요?', text: '', buttons: ['취소', '바꾸기'] }])
  assert.deepEqual(out.roleCancel, { dialogs: 0, sent: [] })
  assert.equal(out.roleAfterCancel, 'GENERAL')
  assert.deepEqual(out.roleSent, ['PUT /api/admin/members/3/role'])
  assert.deepEqual(out.off, [{ title: '홍길동(user3) 계정을 끌까요?', text: '끄면 이 회원은 로그인할 수 없습니다.', buttons: ['취소', '끄기'] }])
  assert.deepEqual(out.offCancel, { dialogs: 0, sent: ['PUT /api/admin/members/3/role'] })
  assert.deepEqual(out.offSent, ['PUT /api/admin/members/3/role', 'POST /api/admin/members/3/status'])
  assert.deepEqual(out.on, {
    dialogs: 0,
    sent: ['PUT /api/admin/members/3/role', 'POST /api/admin/members/3/status', 'POST /api/admin/members/4/status'],
  })
})

test('Q-199: 접근이 꺼진 메뉴 줄의 기능 6칸은 흐리고 설명이 읽힌다. 흐린 칸도 바꿀 수 있다. 화면 이름은 메뉴 이름', { skip, timeout: 180_000 }, async () => {
  const out = (await pageOut()).permissions!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.title, '권한 설정')
  const members = out.members as { dim: boolean; opacity: string | null }[]
  // 접근 칸은 흐리지 않고, 기능 6칸(줄이 없는 “–” 칸 포함)은 흐림
  assert.equal(members[0]!.dim, false)
  assert.deepEqual(members.slice(1).map((one) => one.dim), [true, true, true, true, true, true])
  assert.deepEqual([...new Set(members.slice(1).map((one) => one.opacity))], ['0.4'])
  assert.ok((out.queue as { dim: boolean }[]).every((one) => !one.dim))
  assert.equal(out.note, '접근이 꺼져 있어 이 기능은 지금 쓸 수 없습니다. 값은 바꿔 저장할 수 있습니다.')
  assert.ok(String(out.caption).includes('흐린 칸'), String(out.caption))
  assert.deepEqual(out.readBefore, { checked: true, disabled: false })
  assert.deepEqual(out.readAfter, { checked: false, changed: true })
  assert.equal(out.afterAccess, 0)
})

test('Q-199: 내 점검 요청 위의 안내와 화면 이름(메뉴 이름)', { skip, timeout: 180_000 }, async () => {
  const out = (await pageOut()).requests!
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.equal(out.title, '내 요청 보기')
  assert.equal(out.guide, REQUEST_GUIDE)
  assert.equal(REQUEST_GUIDE, '점검 요청은 수거함 상세 화면에서 할 수 있습니다')
  // 넓은 화면은 표 그대로
  assert.notEqual((out.layout as { rowDisplay: string }).rowDisplay, 'grid')
  assert.deepEqual(out.sent, ['POST /api/inspections/1/cancel'])
})

test('Q-198: 390px에서 내 점검 요청 표는 줄마다 카드이고, “취소” 단추가 카드 안에 보여 누를 수 있다', { skip, timeout: 180_000 }, async () => {
  const out = (await pageOut()).requestsNarrow!
  assert.equal(out.error, undefined, JSON.stringify(out))
  const layout = out.layout as Record<string, any>
  assert.equal(layout.width, 390)
  assert.equal(layout.rowDisplay, 'grid')
  assert.equal(layout.labels[0], '"요청 시각"')
  assert.equal(layout.labels.at(-1), '"취소"')
  assert.equal(layout.inside, true, JSON.stringify(layout))
  assert.ok(layout.button.height >= 44, JSON.stringify(layout))
  assert.ok(layout.pageWidth <= 390, JSON.stringify(layout))
  assert.equal(out.hit, true)
  assert.deepEqual(out.sent, ['POST /api/inspections/1/cancel'])
})
