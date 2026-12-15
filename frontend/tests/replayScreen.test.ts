// 지난 자료 재생 화면(설계 5.3절, FR-32)의 시험. 검수 더-37(첫 화면)·더-39(재생·속도·끌기)·더-40(주소)·더-41(오류)·더-42(401·403),
// 더-43(구역 15줄 × 8칸, 390px 요약과 펼침, 44px)·더-38·39의 작은 칸·더-55(시험 원본).
// tests/helpers/replayPage.tsx를 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다(390px·1280px). Chrome이 없으면 건너뛴다.
// 서버는 부르지 않는다(샘플 원본 CSV로 만든 흉내 응답). 계산의 값은 tests/replay.test.ts에서 본다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runFrames, skipWithoutChrome, type Frame } from './helpers/runFrames.ts'

const frames: Frame[] = [
  ['open', 1280, 900, 'open'],
  ['narrow', 390, 900, 'narrow'],
  ['play', 1280, 900, 'play'],
  ['end', 1280, 900, 'end'],
  ['drag', 1280, 900, 'drag'],
  ['opened', 1280, 900, 'opened'],
  ['noRaw', 1280, 900, 'noRaw'],
  ['fail', 1280, 900, 'fail'],
  ['login', 1280, 900, 'login'],
  ['retry403', 1280, 900, 'retry403'],
  ['link', 1280, 900, 'link'],
  ['noMenu', 1280, 900, 'noMenu'],
  ['cells', 1280, 900, 'cells'],
  ['cellsMiddle', 900, 900, 'cells'],
  ['cellsNarrow', 390, 844, 'cellsNarrow'],
  ['popover', 1280, 900, 'popover'],
  ['popoverNarrow', 390, 844, 'popoverNarrow'],
  ['short667', 667, 375, 'popoverShort'],
  ['short844', 844, 390, 'popoverShort'],
  ['short390', 390, 480, 'popoverShort'],
  ['short300', 667, 300, 'popoverShort'],
  ['records', 1280, 900, 'records'],
]
type Out = Record<string, any>
let page: Promise<Record<string, Out>> | undefined
/** 화면은 한 번만 열고 시험들이 결과를 함께 본다. */
async function outOf(name: string): Promise<Out> {
  const out = (await (page ??= runFrames<Out>('replayPage.tsx', 'replay-test', frames)))[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, `${name}: ${out.error}`)
  assert.deepEqual(out.missed, [], `${name}: 흉내 서버가 답하지 못한 주소`)
  return out
}
const opts = { skip: skipWithoutChrome, timeout: 300_000 }

const OFF = [true, true, true, true, true, true]
const ON = [false, false, false, false, false, false]
const GUIDE = '원본 측정 기준(정제 전). 대시보드의 반영 결과와 다를 수 있습니다'
const OUT_OF_RANGE = '그 시각의 자료가 없어 가장 가까운 시각을 보여 줍니다.'
const UNREADABLE = '주소의 시각을 읽을 수 없어 처음 시각부터 보여 줍니다.'
const NO_RAW = '재생할 원본 자료가 없습니다. 관리자가 원본을 넣으면 볼 수 있습니다.'
const INQUIRY = '문의 번호: trace-7 (계속 안 되면 이 번호를 관리자에게 알려 주세요)'
const ALL_UNMEASURED = '▲ 초과 0개 · ● 정상 0개 · ? 미확인 0개 · 측정 전 120개'
const gap = (start: string, end: string) => `이 구간은 측정·수거 자료가 없습니다(${start} ~ ${end})`

/** 자료가 없는 화면: 재생·속도·끌기가 꺼지고 시각·수·안내가 보이지 않음 */
function assertNothing(shown: Out, name: string) {
  assert.deepEqual(shown.off, OFF, name)
  assert.deepEqual([shown.time, shown.counts, shown.gaps, shown.ends], [null, null, [], []], name)
}

for (const name of ['open', 'narrow']) {
  test(`더-37·더-43 ${name}: 불러오는 중에는 꺼져 있고, 9/1 00:00 칸에서 멈춘 채 열림. 끌면 그 칸, 놓으면 주소`, opts, async () => {
    const out = await outOf(name)
    assertNothing(out.loading, '불러오는 중')
    assert.deepEqual(out.loading.state, [])
    const { first } = out
    assert.deepEqual([first.time, first.play, first.at, first.notice], ['2026-09-01 00:00', '재생', 'none', null])
    assert.deepEqual(first.off, ON)
    assert.deepEqual(first.speed, ['1초에 1시간'])
    assert.equal(first.counts, ALL_UNMEASURED)
    assert.deepEqual(first.meta, ['2026-09-01 00:00 ~ 2026-11-30 12:00', GUIDE])
    assert.deepEqual(first.ends, ['2026-09-01 00:00', '2026-11-30 12:00'])
    assert.deepEqual(first.gaps, [])

    assert.equal(out.dragging.counts, '▲ 초과 10개 · ● 정상 98개 · ? 미확인 12개 · 측정 전 0개')
    assert.deepEqual([out.dragging.valueText, out.dragging.at], ['2026-11-28 12:00', 'none'])
    assert.equal(out.dropped.at, '2026-11-28 12:00:00')
    assert.deepEqual(out['2026-09-26 00:00'], [gap('2026-09-25 07:13:00', '2026-10-01 00:02:00')])
    assert.deepEqual(out['2026-11-30 07:00'], [gap('2026-11-29 23:59:51', '2026-11-30 07:00:00')])
    assert.deepEqual(out['2026-11-30 07:05'], [])
    // 서버는 열 때 한 번. 사람이 연 조회라 auto=1이 없음(Q-247)
    assert.deepEqual(out.calls, ['/api/replay'])
  })

  test(`더-43 ${name}: 재생·속도·끌기 손잡이는 44px 이상이고 옆으로 넘치지 않음`, opts, async () => {
    const { sizes } = await outOf(name)
    assert.equal(sizes.boxes.length, 6)
    for (const [what, width, height] of sizes.boxes) assert.ok(width >= 44 && height >= 44, `${what} ${width}×${height}`)
    assert.deepEqual(sizes.thumb, ['44px', '44px'])
    assert.equal(sizes.wide, 0)
  })
}

test('더-39: 재생하면 1초에 1시간씩, 주소는 1초에 한 번 바꿔치기. 속도를 바꾸면 이어 가고, 멈추면 그 시각을 주소에', opts, async () => {
  const out = await outOf('play')
  assert.equal(out.started.play, '멈춤')
  assert.deepEqual([out.playing.time, out.playing.play], ['2026-09-01 03:00', '멈춤'])
  assert.deepEqual(out.writes, ['REPLACE 2026-09-01 01:00:00', 'REPLACE 2026-09-01 02:00:00', 'REPLACE 2026-09-01 03:00:00'])
  assert.ok(out.writeGaps.every((ms: number) => ms >= 1_000), String(out.writeGaps))
  assert.deepEqual([out.faster.time, out.faster.play, out.faster.speed], ['2026-09-01 03:05', '멈춤', ['1초에 1일']])
  assert.deepEqual([out.paused.time, out.paused.play, out.paused.at], ['2026-09-02 09:05', '재생', '2026-09-02 09:05:00'])
  assert.deepEqual([out.still.time, out.waiting], ['2026-09-02 09:05', 0])
  // 주소를 고쳐도 굴린 자리는 그대로
  assert.equal(out.scroll, 120)
  assert.deepEqual(out.calls, ['/api/replay'])
})

test('더-39·Q-296: 끝 칸(11/30 12:00)에 닿으면 멈추고 주소에 쓰며, 다시 누르면 9/1 00:00부터', opts, async () => {
  const out = await outOf('end')
  assert.deepEqual([out.end.time, out.end.play, out.end.at, out.waiting], ['2026-11-30 12:00', '재생', '2026-11-30 12:00:00', 0])
  assert.equal(out.end.counts, '▲ 초과 21개 · ● 정상 88개 · ? 미확인 11개 · 측정 전 0개')
  assert.deepEqual([out.again.time, out.again.play], ['2026-09-01 00:00', '멈춤'])
  assert.deepEqual([out.moved.time, out.moved.at], ['2026-09-01 01:00', '2026-09-01 01:00:00'])
})

test('더-39: 손잡이를 잡으면 멈추고, 끄는 동안에는 주소를 고치지 않고 놓을 때 한 번. 화살표는 키를 뗄 때 한 번', opts, async () => {
  const out = await outOf('drag')
  assert.deepEqual([out.held.time, out.held.play, out.held.at], ['2026-09-01 01:00', '재생', '2026-09-01 01:00:00'])
  assert.deepEqual([out.dragging.time, out.dragging.writes], ['2026-09-01 03:20', []])
  assert.deepEqual([out.dropped.time, out.dropped.writes], ['2026-09-01 03:20', ['REPLACE 2026-09-01 03:20:00']])
  assert.deepEqual([out.keys.time, out.keys.writes], ['2026-09-01 03:35', []])
  assert.deepEqual([out.keyUp.at, out.keyUp.writes], ['2026-09-01 03:35:00', ['REPLACE 2026-09-01 03:35:00']])
  assert.deepEqual([out.playDrag.time, out.playDrag.play], ['2026-09-01 08:20', '재생'])
})

test('더-40: 주소의 시각으로 멈춘 채 열고, 바로잡은 시각을 주소에 씀. 범위 밖·읽을 수 없음은 문구', opts, async () => {
  const out = await outOf('opened')
  const seen = (shown: Out) => [shown.time, shown.at, shown.notice, shown.play]
  const first = ['2026-09-01 00:00', '2026-09-01 00:00:00']
  const last = ['2026-11-30 12:00', '2026-11-30 12:00:00']
  assert.deepEqual(seen(out.middle), ['2026-11-28 12:00', '2026-11-28 12:00:00', null, '재생'])
  assert.deepEqual(out.entries, ['POP 2026-11-28 12:03:00', 'REPLACE 2026-11-28 12:00:00'])
  assert.deepEqual(seen(out.before), [...first, OUT_OF_RANGE, '재생'])
  assert.deepEqual(seen(out.after), [...last, OUT_OF_RANGE, '재생'])
  assert.deepEqual(seen(out.justAfter), [...last, OUT_OF_RANGE, '재생'])
  assert.deepEqual(seen(out.bad), [...first, UNREADABLE, '재생'])
})

test('주소 알림: 속도를 바꿔도 남고, 재생하거나 끌면 지움. 보던 중 메뉴를 누르면 새로 엶', opts, async () => {
  const out = await outOf('opened')
  assert.equal(out.badSpeed.notice, UNREADABLE)
  assert.equal(out.badPlayed.notice, null)
  assert.deepEqual(out.dragged, [OUT_OF_RANGE, null])
  assert.deepEqual(
    [out.reopened.time, out.reopened.at, out.reopened.speed, out.reopened.notice, out.reopened.calls],
    ['2026-09-01 00:00', 'none', ['1초에 1시간'], null, 1],
  )
  // 메뉴의 처음 이름이 화면 이름(Q-199)
  assert.equal(out.real, '지난 자료 재생')
})

test('더-41: 원본이 없으면 문구와 새로고침, 조작은 꺼짐. 새로고침이 실패하면 500 화면. 원본이 모두 범위 뒤면 그대로 엶(Q-303)', opts, async () => {
  const out = await outOf('noRaw')
  assertNothing(out.empty, '원본 없음')
  assert.deepEqual(out.empty.state, [NO_RAW, '새로고침'])
  assert.ok(out.refreshHeight >= 44)
  assertNothing(out.failed, '500')
  assert.deepEqual(out.failed.state, ['데이터를 불러오지 못했습니다', INQUIRY, '다시 시도'])
  assert.equal(out.late.counts, '▲ 초과 0개 · ● 정상 0개 · ? 미확인 0개 · 측정 전 2개')
  assert.deepEqual(out.late.gaps, [gap('2026-09-01 00:00:00', '2026-11-30 12:00:00')])
  assert.equal(out.calls.length, 3)
})

test('더-41: 500은 문구·문의 번호·다시 시도, 연결 끊김은 “서버에 연결할 수 없습니다”. 다시 시도하면 열림', opts, async () => {
  const out = await outOf('fail')
  assertNothing(out.server, '500')
  assert.deepEqual(out.server.state, ['데이터를 불러오지 못했습니다', INQUIRY, '다시 시도'])
  assertNothing(out.cut, '연결 끊김')
  assert.deepEqual(out.cut.state, ['서버에 연결할 수 없습니다', '다시 시도'])
  assert.deepEqual([out.back.time, out.back.counts, out.back.off], ['2026-09-01 00:00', ALL_UNMEASURED, ON])
  assert.equal(out.calls.length, 3)
})

test('더-42: 다시 시도가 401이면 “다시 로그인해 주세요”와 로그인 화면', opts, async () => {
  const { login } = await outOf('login')
  assert.deepEqual([login.path, login.notice], ['/login', '다시 로그인해 주세요'])
})

test('더-42·Q-220: 다시 시도나 옛 메뉴 링크가 403이면 “이 메뉴를 볼 권한이 없어졌습니다”, 메뉴가 빠지고 로그인 유지', opts, async () => {
  for (const name of ['retry403', 'link']) {
    const { lost } = await outOf(name)
    assert.deepEqual([lost.path, lost.state, lost.menus], ['/replay', ['이 메뉴를 볼 권한이 없어졌습니다'], ['대시보드·기간 비교']], name)
  }
})

test('더-42: 권한이 없는 사람이 주소로 들어오면 안내 화면이고 자료를 부르지 않음', opts, async () => {
  const out = await outOf('noMenu')
  assert.match(out.body, /권한이 없습니다/)
  assert.match(out.body, /확인을 누르면 로그아웃합니다/)
  assert.equal(out.calls.length, 0)
})

const PZ001 = ['55.17% 기준 80%', '62.56% 기준 80%', '69.95% 기준 80%', '77.13% 기준 90%', '26.72% 기준 85%', '42.68% 기준 90%', '43.98% 기준 80%', '42.32% 기준 75%'].map(
  (value, at) => `B00${at + 1} 정상 ${value}`,
)
const rowOf = (rows: Out[], id: string) => rows.find((row) => row.id === id)!
/** 칸의 이름(“B049 초과 …”)에서 [초과, 정상, 미확인] 수 */
const stateCounts = (labels: string[]) => ['초과', '정상', '미확인'].map((state) => labels.filter((label) => label.split(' ')[1] === state).length)

for (const name of ['cells', 'cellsMiddle']) {
  test(`더-43 ${name}: 구역 15줄 × 8칸. 줄 끝에 그 구역의 초과 수, PZ001의 적재율과 기준`, opts, async () => {
    const { rows, sizes, spilled, wide } = await outOf(name)
    assert.equal(rows.length, 15)
    for (const row of rows) {
      assert.deepEqual([row.labels.length, row.lines, row.heads.length], [8, 1, 2], row.id)
      assert.equal(row.heads[1], `초과 ${stateCounts(row.labels)[0]}개`, row.id)
    }
    const pz007 = rowOf(rows, 'PZ007')
    assert.deepEqual(pz007.heads, ['운정3동 행정복지센터 PZ007', '초과 2개'])
    assert.deepEqual(stateCounts(pz007.labels), [2, 5, 1])
    assert.deepEqual(rowOf(rows, 'PZ001').labels, PZ001)
    assert.deepEqual(stateCounts(rows.flatMap((row: Out) => row.labels)), [10, 98, 12])
    assert.equal(sizes.length, 120)
    for (const [what, width, height] of sizes) assert.ok(width >= 44 && height >= 44, `${what} ${width}×${height}`)
    assert.deepEqual([spilled, wide], [[], 0])
  })
}

test('더-38·더-43: 칸의 네 모양. 초과·정상은 적재율·막대·기준선, 미확인은 빈 통 그림과 “수거 HH:mm”, 측정 전은 글자만', opts, async () => {
  const { unmeasured, faces } = await outOf('cells')
  assert.deepEqual(unmeasured, { label: 'B001 측정 전', texts: ['B001', '측정 전'], bar: null, limit: null, empty: false })
  const [normal, over, unknown] = faces
  assert.deepEqual(normal, { label: PZ001[0], texts: ['B001', '● 정상', '55.17%'], bar: ['ratio-normal', '55.17%'], limit: '80%', empty: false })
  assert.deepEqual(over, { label: 'B049 초과 76.94% 기준 75%', texts: ['B049', '▲ 초과', '76.94%'], bar: ['ratio-over', '76.94%'], limit: '75%', empty: false })
  assert.deepEqual(unknown, { label: 'B053 미확인 수거 04:31', texts: ['B053', '? 미확인', '수거 04:31'], bar: null, limit: null, empty: true })
})

test('더-43 390px: 구역 15줄의 요약만 보이고, 누르면 4칸 × 2줄. 여러 줄을 함께 펼치고 펼친 칸도 재생에 따라 바뀜', opts, async () => {
  const { rows, one, two, sizes, spilled, wide, later, folded } = await outOf('cellsNarrow')
  assert.equal(rows.length, 15)
  for (const row of rows) assert.deepEqual([row.labels, row.heads.length, row.expanded], [[], 1, 'false'], row.id)
  assert.deepEqual(rowOf(rows, 'PZ007').heads, ['운정3동 행정복지센터 PZ007 · ▲ 초과 2 · ● 정상 5 · ? 미확인 1 · 측정 전 0'])
  assert.deepEqual(rowOf(rows, 'PZ001').heads, ['금촌2동 행정복지센터 PZ001 · ▲ 초과 0 · ● 정상 8 · ? 미확인 0 · 측정 전 0'])

  const opened = (list: Out[]) => list.filter((row) => row.labels.length > 0).map((row) => [row.id, row.labels.length, row.lines, row.expanded])
  assert.deepEqual(opened(one), [['PZ007', 8, 2, 'true']])
  assert.deepEqual(stateCounts(rowOf(one, 'PZ007').labels), [2, 5, 1])
  assert.deepEqual(opened(two), [['PZ001', 8, 2, 'true'], ['PZ007', 8, 2, 'true']])
  assert.equal(sizes.length, 15 + 16)
  for (const [what, width, height] of sizes) assert.ok(width >= 44 && height >= 44, `${what} ${width}×${height}`)
  assert.deepEqual([spilled, wide], [[], 0])

  assert.equal(later.time, '2026-11-28 14:20')
  assert.deepEqual(opened(later.rows), opened(two))
  assert.notDeepEqual(rowOf(later.rows, 'PZ007').labels, rowOf(two, 'PZ007').labels)
  const [over, normal, unknown] = stateCounts(rowOf(later.rows, 'PZ007').labels)
  assert.ok(rowOf(later.rows, 'PZ007').heads[0].endsWith(`▲ 초과 ${over} · ● 정상 ${normal} · ? 미확인 ${unknown} · 측정 전 0`))
  assert.deepEqual(opened(folded), [['PZ001', 8, 2, 'true']])
})

for (const name of ['popover', 'popoverNarrow']) {
  test(`더-38·더-39 ${name}: 칸을 누르면 재생을 멈추고 작은 칸. 정상·미확인·수거 기록 없음의 값`, opts, async () => {
    const out = await outOf(name)
    assert.equal(out.playing.role, 'dialog')
    assert.deepEqual([out.paused.play, out.paused.time, out.paused.at], ['재생', '2026-09-01 01:00', '2026-09-01 01:00:00'])
    assert.deepEqual(out.normal.facts, [
      '상태: ● 정상',
      '적재율: 55.17%',
      '기준: 80%',
      '잰 시각: 2026-09-24 22:00:00',
      '지난 시간: 64일 전 측정',
      '마지막 수거 시각: 수거 기록 없음',
    ])
    assert.deepEqual([out.normal.title, out.normal.links, out.path], ['B001 금촌2동 행정복지센터 실습 1호', 0, '/replay'])
    // 미확인: 적재율은 “–”, 잰 시각은 수거 전 마지막 측정(Q-285)
    assert.deepEqual(out.unknown.facts, [
      '상태: ? 미확인',
      '적재율: –',
      '기준: 85%',
      '잰 시각: 2026-11-27 22:16:48',
      '지난 시간: 13시간 전 측정',
      '마지막 수거 시각: 2026-11-28 04:31:52',
    ])
    assert.equal(out.count, 1)
    assert.match(out.october.facts[4], /^지난 시간: [56]일 전 측정$/)
    assert.equal(out.october.facts[5], '마지막 수거 시각: 수거 기록 없음')
    assert.deepEqual(out.calls, ['/api/replay'])
  })

  test(`Q-243 ${name}: 닫기 단추·Esc·바깥 누름은 그 칸으로 포커스, 재생·끌기는 닫기만. 가장자리에서도 잘리지 않음`, opts, async () => {
    const out = await outOf(name)
    assert.deepEqual([out.byEscape, out.byButton, out.bySame], ['B053', 'B049', 'B049'])
    assert.equal(out.mainTakesFocus, '-1')
    assert.deepEqual(out.byOutside, [
      ...['h1', '.page-meta p', '.replay-time', '.replay-counts', '.zone-grid', 'main', '.topbar'].map((where) => [where, 'B049']),
      ['.replay-speeds button', '1초에 5분'],
      ['.skip-link', '본문 바로가기'],
    ])
    assert.deepEqual([out.byTouch, out.byScroll, out.afterScroll], ['B049', 'B049', '1초에 5분'])
    assert.equal(out.inside, true)
    assert.deepEqual([out.byPlay, out.byDrag], ['멈춤', 'replay-range'])
    assert.ok(out.close[0] >= 44 && out.close[1] >= 44, String(out.close))
    for (const [id, ...room] of out.rooms) assert.ok(room.every((px: number) => px >= 0), `${id} ${room}`)
    assert.equal(out.boxWide, 0)
  })
}

for (const name of ['short667', 'short844', 'short390', 'short300']) {
  test(`Q-243 ${name}: 세로가 짧은 창에서 작은 칸이 위에 붙은 띠를 덮지 않고, 모자라면 굴려서 끝까지 봄`, opts, async () => {
    const { places, behind, covers } = await outOf(name)
    for (const id of ['B001', 'B053', 'B060', 'B117', 'B120']) assert.ok(places.some((place: unknown[]) => place[0] === id), id)
    for (const [id, top, fromBar, below, scrolled] of places) {
      assert.ok(fromBar >= 0, `${id} ${top}: 띠와 겹침 ${fromBar}`)
      assert.ok(scrolled >= 0, `${id} ${top}: 굴려도 아래가 잘림 ${scrolled}`)
      // 300px에서는 띠 아래에 작은 칸이 다 들어가지 않음
      if (name !== 'short300') assert.ok(below >= 0, `${id} ${top}: 아래가 잘림 ${below}`)
    }
    // 아래가 모자라도 위가 띠에 가리는 자리면 위에 두지 않음
    assert.deepEqual(behind, [])
    // 작은 칸을 띠 자리까지 굴려도 띠가 위에 보임
    assert.ok(covers.length > 0)
    assert.deepEqual(covers.filter((onTop: boolean) => !onTop), [])
  })
}

test('더-40·더-55: 값이 빈 주소(`?at=`)는 문구 없이 첫 칸(Q-304), 첫 칸의 빈 구간 안내는 두 줄(Q-305), 수거 기록만 있으면 측정 전(Q-279)', opts, async () => {
  const { first, second, collectedOnly } = await outOf('records')
  assert.deepEqual([first.time, first.play, first.notice, first.at], ['2026-09-01 00:00', '재생', null, ''])
  const after = gap('2026-09-01 00:00:00', '2026-09-01 08:00:00')
  assert.deepEqual(first.gaps, [gap('2026-08-31 12:00:00', '2026-09-01 00:00:00'), after])
  assert.deepEqual(second.gaps, [after])
  assert.equal(second.counts, '▲ 초과 0개 · ● 정상 1개 · ? 미확인 0개 · 측정 전 1개')
  const [face, box] = collectedOnly
  assert.deepEqual([face.label, face.empty], ['B002 측정 전', false])
  assert.deepEqual(
    [box.facts[0], box.facts[1], ...box.facts.slice(3)],
    ['상태: 측정 전', '적재율: –', '잰 시각: –', '지난 시간: –', '마지막 수거 시각: 2026-09-01 00:00:00'],
  )
})
