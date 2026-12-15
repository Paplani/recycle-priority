// 목록·대기 목록 “CSV 받기”(FR-33, 요구사항 더-44~47·56·57, 설계 5.2절 “CSV 받기 공통”).
// 규칙 시험은 바로 돌리고, 화면 시험은 tests/helpers/csvDownloadPage.tsx를 헤드리스 Chrome에서 연다. 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { downloadBins } from '../src/api/bins.ts'
import { ApiError } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { downloadQueue } from '../src/api/queue.ts'
import { listExportQuery, readListFilter } from '../src/lib/bins.ts'
import { csvFileName, csvNotes, oldPeriodText, receiveCsv } from '../src/lib/csvDownload.ts'
import { queueExportQuery } from '../src/lib/queue.ts'
import { runFrames, skipWithoutChrome, type Frame } from './helpers/runFrames.ts'

const CHANGED = '결과가 다시 반영되었습니다. 목록을 다시 불러온 뒤 받아 주세요'
const FAILED = '파일을 만들지 못했습니다. 잠시 후 다시 시도하세요'
const NO_ROWS = '받을 줄이 없습니다'
const P28 = '2026-11-28 00:00:00'
const P30 = '2026-11-30 00:00:00'
const LATEST = { start: P30, end: '2026-11-30 12:00:00' }

// ---- 규칙 ----

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})
/** 답 하나를 주는 흉내 서버. 부른 주소(푼 글자)를 모은다. */
function serve(status: number, body: BodyInit, headers: Record<string, string>): string[] {
  const urls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input))
    urls.push(decodeURIComponent((url.pathname + url.search).replaceAll('+', ' ')))
    return new Response(body, { status, headers })
  }) as typeof fetch
  return urls
}
const JSON_TYPE = { 'Content-Type': 'application/json' }
const failure = async (work: Promise<unknown>): Promise<ApiError> => {
  const error = await work.then(() => null, (cause: unknown) => cause)
  assert.ok(error instanceof ApiError)
  return error
}

test('파일 이름은 Content-Disposition의 filename*를 풀어 그대로 쓴다', () => {
  assert.equal(
    csvFileName("attachment; filename*=UTF-8''%EC%88%98%EA%B1%B0%EA%B6%8C%EC%9E%A5_2026-11-30_0000.csv"),
    '수거권장_2026-11-30_0000.csv',
  )
  assert.equal(csvFileName(null), '')
  assert.equal(csvFileName("attachment; filename*=UTF-8''%EC%8"), '')
})

test('보내는 조건: 목록은 걸린 조건에서 쪽만 빼고 result_version을 더하고, 대기 목록은 상태만(Q-249)', () => {
  const filter = readListFilter(new URLSearchParams(`period=${P30}&q=공원&zone=PZ014&type=종이팩&state=OVER&sort=bin_id&order=desc&page=3`))
  assert.deepEqual(listExportQuery(filter, '3-4'), {
    period_start: P30, q: '공원', zone_id: 'PZ014', bin_type: '종이팩', state: 'OVER', sort: 'bin_id', order: 'desc', result_version: '3-4',
  })
  assert.deepEqual(queueExportQuery({ status: 'WAITING', page: '2' }), { status: 'WAITING' })
  assert.deepEqual(queueExportQuery({ status: '', page: '' }), {})
})

test('text/csv면 받은 내용 그대로(맨 앞 BOM이 남음) 파일로 준다', async () => {
  const bytes = new TextEncoder().encode('﻿순서,담당자\r\n1,\'=1+1\r\n')
  const urls = serve(200, bytes, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('수거함목록_2026-11-30_0000.csv')}`,
  })
  const answer = await receiveCsv(downloadBins({ period_start: P30, result_version: '3-4' }))
  assert.ok(answer.kind === 'file')
  assert.equal(answer.name, '수거함목록_2026-11-30_0000.csv')
  const got = new Uint8Array(await answer.blob.arrayBuffer())
  assert.deepEqual([...got.slice(0, 3)], [0xef, 0xbb, 0xbf])
  assert.deepEqual(got, bytes)
  assert.deepEqual(urls, [`/api/bins/export?period_start=${P30}&result_version=3-4`])
})

test('200이어도 JSON이면 0줄이고, 정한 모양이 아니면 파일로 저장하지 않고 실패로 본다', async () => {
  const urls = serve(200, '{"row_count":0}', JSON_TYPE)
  assert.deepEqual(await receiveCsv(downloadQueue({ status: 'WAITING' })), { kind: 'empty' })
  assert.deepEqual(urls, ['/api/admin/queue/export?status=WAITING'])
  serve(200, '<html></html>', { 'Content-Type': 'text/html' })
  assert.equal((await failure(receiveCsv(downloadQueue({})))).message, FAILED)
})

test('500은 “파일을 만들지 못했습니다…”와 문의 번호, 그 밖의 오류는 서버 문구 그대로', async () => {
  serve(500, '{"code":"INTERNAL_ERROR","message":"데이터를 불러오지 못했습니다","trace_id":"t-9"}', JSON_TYPE)
  const broken = await failure(receiveCsv(downloadQueue({})))
  assert.deepEqual([broken.status, broken.message, broken.traceId], [500, FAILED, 't-9'])
  serve(404, '{"code":"NOT_FOUND","message":"대상을 찾을 수 없습니다"}', JSON_TYPE)
  assert.equal((await failure(receiveCsv(downloadQueue({})))).message, '대상을 찾을 수 없습니다')
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
  assert.equal((await failure(receiveCsv(downloadQueue({})))).message, '서버에 연결할 수 없습니다')
})

test('문구는 한 줄이고 409 뒤 0줄일 때만 두 줄. “다시 시도”는 500·끊김에만(Q-252·Q-294)', () => {
  const error = (status: number, code: string) => new ApiError(status, code, { message: code })
  const conflict = error(409, 'RESULT_CHANGED')
  assert.deepEqual(csvNotes({ allowed: true, empty: true, error: conflict }), { error: conflict, noRows: true, canRetry: false })
  assert.deepEqual(csvNotes({ allowed: true, empty: false, error: conflict }), { error: conflict, noRows: false, canRetry: false })
  for (const trouble of [error(500, 'INTERNAL_ERROR'), error(0, 'NETWORK')]) {
    assert.deepEqual(csvNotes({ allowed: true, empty: false, error: trouble }), { error: trouble, noRows: false, canRetry: true })
    assert.deepEqual(csvNotes({ allowed: true, empty: true, error: trouble }), { error: null, noRows: true, canRetry: false })
  }
  const forbidden = error(403, 'FORBIDDEN')
  assert.deepEqual(csvNotes({ allowed: false, empty: true, error: forbidden }), { error: forbidden, noRows: false, canRetry: false })
  assert.equal(csvNotes({ allowed: true, empty: false, error: error(401, 'UNAUTHENTICATED') }).error, null)
})

test('지난 기간이면 확인창 글, 가장 최근 기간이면 묻지 않는다(Q-273)', () => {
  assert.equal(oldPeriodText(P30, LATEST), null)
  assert.equal(
    oldPeriodText(P28, LATEST),
    '가장 최근 기간이 아닙니다(가장 최근: 2026-11-30 00:00:00 ~ 2026-11-30 12:00:00). 받을까요?',
  )
  assert.equal(MESSAGES.CSV_NO_ROWS, NO_ROWS)
})

// ---- 화면 ----

type Out = Record<string, any>
const MODES = [
  'basic', 'page', 'past', 'changed', 'changedZeroNext', 'zero', 'serverZero', 'forbidden', 'forbiddenMeCut', 'lost', 'login',
  'periodsFail', 'noResult', 'listFail', 'moved', 'queue', 'queueEmpty', 'queueFail', 'queueForbidden', 'queueNoButton', 'dashboard',
]
/** 단추 자리를 재는 할 일과 화면 너비 */
const PLACES = ['place', 'placeLong', 'placeQueue']
const WIDTHS = [1920, 1512, 1280, 1024, 601, 600, 390]
const opts = { skip: skipWithoutChrome, timeout: 360_000 }
let page: Promise<Record<string, Out>> | undefined
async function take(name: string): Promise<Out> {
  page ??= runFrames<Out>('csvDownloadPage.tsx', 'csv-download-test', [
    ...MODES.map((mode): Frame => [mode, 1280, 900, mode]),
    ['narrow', 390, 844, 'narrow'],
    ...PLACES.flatMap((mode) => WIDTHS.map((width): Frame => [`${mode} ${width}`, width, 900, mode])),
  ])
  const out = (await page)[name]
  assert.ok(out, `${name}: 결과가 없음`)
  assert.equal(out.error, undefined, JSON.stringify(out))
  assert.deepEqual(out.missed, [], `${name}: 흉내 서버가 답하지 못한 주소`)
  return out
}
/** 화면에 보인 것 가운데 견줄 것만 본다. */
function same(seen: Out, wanted: Out) {
  const picked = Object.fromEntries(Object.keys(wanted).map((key) => [key, seen[key]]))
  assert.deepEqual(picked, wanted, JSON.stringify(seen))
}

test('더-44: 걸린 조건과 result_version만 보내고(쪽·고쳐 쓰는 값은 빠짐), 받는 동안 한 번만 보낸다', opts, async () => {
  const out = await take('basic')
  assert.equal(out.loading, true, '불러오는 중에는 단추가 없다')
  same(out.first, { button: 'on', lines: [], dialog: false, rows: 20 })
  same(out.busy, { button: 'off', exports: 1, saved: [] })
  same(out.after, { button: 'on', exports: 1, saved: ['수거권장_2026-11-30_0000.csv'], lines: [], dialog: false })
  assert.equal(out.same, true, '받은 내용 그대로 저장')
  assert.deepEqual(out.exports, [
    `/api/bins/export?period_start=${P30}&bin_type=종이팩&state=OVER&sort=bin_id&order=desc&result_version=3-4`,
  ])
  assert.deepEqual(out.place, { right: 0, sameRow: true, after: true }, '“지금 조건” 줄 오른쪽 끝')
})

test('더-44: 2쪽에서 받아도 쪽은 보내지 않는다', opts, async () => {
  const out = await take('page')
  same(out.after, { saved: ['수거권장_2026-11-30_0000.csv'] })
  assert.match(out.after.path, /page=2/)
  assert.deepEqual(out.exports, [`/api/bins/export?period_start=${P30}&state=OVER&order=asc&result_version=3-4`])
})

test('더-44: 대시보드의 수거 권장 상위 5에는 받기 단추가 없다', opts, async () => {
  same((await take('dashboard')).after, { button: 'none', rows: 5 })
})

test('더-45·56: 지난 기간 확인창, 취소는 머무름, 500·끊김 뒤 “다시 시도”는 확인창 없이 같은 조건(Q-290)', opts, async () => {
  const out = await take('past')
  same(out.asked, {
    dialog: true,
    exports: 0,
    title: '가장 최근 기간이 아닙니다(가장 최근: 2026-11-30 00:00:00 ~ 2026-11-30 12:00:00). 받을까요?',
    buttons: ['취소', '받기'],
  })
  same(out.cancelled, { dialog: false, exports: 0, saved: [], rows: 20, button: 'on', focus: true })
  same(out.failed, { lines: [FAILED], retry: ['다시 시도'], rows: 20, saved: [], exports: 1, dialog: false })
  assert.match(out.failed.trace, /^문의 번호: abc123 /)
  same(out.cut, { lines: ['서버에 연결할 수 없습니다'], trace: null, retry: ['다시 시도'], rows: 20, saved: [], exports: 2, dialog: false })
  same(out.done, { lines: [], saved: ['수거권장_2026-11-28_0000.csv'], exports: 3, dialog: false })
  assert.deepEqual(new Set(out.exports), new Set([`/api/bins/export?period_start=${P28}&state=OVER&order=asc&result_version=3-4`]))
})

test('더-45: 409면 파일 없이 목록을 다시 부르고 문구를 남긴다. 다음 받기는 새 result_version으로', opts, async () => {
  const out = await take('changed')
  same(out.conflict, { lines: [CHANGED], button: 'on', retry: [], saved: [], rows: 20 })
  assert.ok(out.conflict.reloaded >= 1)
  assert.doesNotMatch(out.conflict.path, /page=/, '마지막 쪽이 없어져 1쪽으로')
  same(out.after, { lines: [], saved: ['수거권장_2026-11-30_0000.csv'] })
  assert.deepEqual(out.exports.map((path: string) => path.split('result_version=')[1]), ['3-4', '3-5'])
})

test('더-45: 409 뒤 다시 부른 목록이 0줄이면 두 줄, 단추 끔(Q-294). 조건을 바꿔 줄이 생기면 켜진다', opts, async () => {
  const out = await take('changedZeroNext')
  same(out.first, { button: 'on', rows: 1, lines: [] })
  same(out.conflict, { button: 'off', lines: [CHANGED, NO_ROWS], retry: [], saved: [], rows: 0 })
  same(out.other, { button: 'on', lines: [], rows: 3 })
})

test('더-45: 0줄인 목록은 서버를 부르지 않고 단추를 끄고 “받을 줄이 없습니다”', opts, async () => {
  same((await take('zero')).after, { button: 'off', lines: [NO_ROWS], exports: 0, saved: [] })
})

test('서버가 0줄이라고 하면 같은 모양으로 끄고, 다시 조회해 줄이 있으면 켠다', opts, async () => {
  const out = await take('serverZero')
  same(out.empty, { button: 'off', lines: [NO_ROWS], saved: [], rows: 20, retry: [] })
  same(out.again, { button: 'on', lines: [] })
})

test('더-47: 다운로드만 거둬지면 “권한이 없습니다”, 그 메뉴의 DOWNLOAD 하나만 지워 단추를 숨긴다', opts, async () => {
  const out = await take('forbidden')
  same(out.after, { button: 'none', lines: ['권한이 없습니다'], retry: [], saved: [], rows: 20, me: 1 })
  assert.deepEqual(out.menus, [
    'DASHBOARD:ACCESS,READ',
    'BINS:ACCESS,READ',
    'RESULTS:ACCESS,READ,DOWNLOAD',
    'QUEUE:ACCESS,READ,CREATE,UPDATE,DOWNLOAD',
  ])
  same(out.back, { button: 'none', lines: [], rows: 20 })
})

test('403 뒤 메뉴를 다시 받지 못해도 단추를 숨긴다', opts, async () => {
  same((await take('forbiddenMeCut')).after, { button: 'none', lines: ['권한이 없습니다'], rows: 20, saved: [] })
})

test('더-47: 목록 메뉴 권한이 없어졌으면 “이 메뉴를 볼 권한이 없어졌습니다”만(Q-220), 로그인 유지', opts, async () => {
  const out = await take('lost')
  same(out.after, { button: 'none', alerts: ['이 메뉴를 볼 권한이 없어졌습니다'], nav: ['대시보드'], flashed: false, saved: [] })
  assert.match(out.after.path, /^\/bins/)
})

test('더-47: 로그인이 끝났으면 “다시 로그인해 주세요”와 로그인 화면', opts, async () => {
  assert.deepEqual((await take('login')).after, { path: '/login', alerts: ['다시 로그인해 주세요'], saved: 0 })
})

test('기간 목록을 못 받으면 단추를 끄고(문구 없음), 다시 받으면 켠다(Q-292)', opts, async () => {
  const out = await take('periodsFail')
  same(out.failed, { button: 'off', lines: [], exports: 0, rows: 20, notice: '기간 목록을 불러오지 못했습니다' })
  same(out.again, { button: 'on', lines: [] })
  same(out.after, { saved: ['수거권장_2026-11-30_0000.csv'], dialog: false })
})

test('더-56: 반영된 결과 없음·조회 실패에는 단추가 없다. 앞의 줄이 남으면 500·끊김은 보이고 틀린 조건은 숨긴다(Q-301)',opts, async () => {
  same((await take('noResult')).after, { button: 'none', rows: 0 })
  const out = await take('listFail')
  same(out.failed, { button: 'none', rows: 0 })
  same(out.shown, { button: 'on', rows: 20 })
  same(out.kept, { button: 'on', rows: 20, stale: true })
  same(out.keptCut, { button: 'on', rows: 20, stale: true })
  same(out.received, { saved: ['수거권장_2026-11-30_0000.csv'], lines: [] })
  assert.deepEqual(out.exports, [`/api/bins/export?period_start=${P30}&state=OVER&order=asc&result_version=3-4`])
  same(out.badFilter, { button: 'none', rows: 20, stale: false })
  assert.match(out.badFilter.path, /zone=PZ999/)
})

test('대기 목록도 앞의 줄이 남으면 500·끊김은 단추를 보이고 틀린 조건은 숨긴다(Q-301)', opts, async () => {
  const out = await take('queueFail')
  same(out.kept, { button: 'on', rows: 3, stale: true })
  same(out.keptCut, { button: 'on', rows: 3, stale: true })
  same(out.badFilter, { button: 'none', rows: 3, stale: false, exports: 0 })
  assert.match(out.badFilter.path, /status=NONE/)
})

test('조건을 바꾸면 문구를 지우고, 앞 조건의 늦은 실패는 보이지 않는다', opts, async () => {
  const out = await take('moved')
  same(out.failed, { lines: [FAILED] })
  same(out.cleared, { lines: [], button: 'on' })
  same(out.late, { lines: [], button: 'on', exports: 2 })
})

test('390px: 단추와 문구는 “지금 조건” 아래 줄, 화면 안, 누르는 곳 44px 이상, 경고색', opts, async () => {
  const out = await take('narrow')
  same(out.after, { lines: [FAILED], retry: ['다시 시도'], inside: true, scroll: 0 })
  assert.equal(out.below, true)
  assert.ok(out.touch.every((size: number) => size >= 44), JSON.stringify(out.touch))
  assert.equal(out.color, 'rgb(180, 83, 9)')
})

test('문구 없음·500·끊김·0줄(409 뒤면 두 줄) 어느 때도 “CSV 받기” 단추는 같은 자리이고 문구는 줄 안에 있다', opts, async () => {
  for (const mode of PLACES) {
    for (const width of WIDTHS) {
      const { places } = await take(`${mode} ${width}`)
      const at = `${mode} ${width}: ${JSON.stringify(places)}`
      assert.deepEqual(places.map((one: Out) => one.lines), [0, 1, 1, mode === 'placeQueue' ? 1 : 2], at)
      for (const one of places) {
        assert.deepEqual([one.left, one.top, one.inside], [places[0].left, places[0].top, true], at)
        // 600px 이하의 “지금 조건” 줄만 다음 줄 왼쪽, 그 밖에는 줄 오른쪽 끝
        if (width > 600 || mode === 'placeQueue') assert.equal(one.end, 0, at)
      }
    }
  }
})

test('문구는 들어가면 단추 왼쪽, 안 들어가면 단추 아래 오른쪽 끝에 맞춘다', opts, async () => {
  const notes = async (name: string) => (await take(name)).places.slice(1).map((one: Out) => one.notes)
  for (const name of ['place 1280', 'place 1512', 'placeQueue 1280', 'placeQueue 1512']) {
    assert.deepEqual(await notes(name), ['beside', 'beside', 'beside'], name)
  }
  for (const name of ['placeLong 1280', 'placeLong 1512']) {
    assert.deepEqual(await notes(name), ['below', 'below', 'below'], name)
    assert.deepEqual((await take(name)).places.slice(1).map((one: Out) => one.notesEnd), [0, 0, 0], name)
  }
  assert.equal((await notes('placeQueue 390'))[0], 'below')
})

test('더-46·56: 대기 목록은 상태 거르기 그대로 확인창 없이 받고, 그사이 0줄이 됐으면 단추를 끈다', opts, async () => {
  const out = await take('queue')
  assert.equal(out.place.inForm, true)
  assert.ok(out.place.gap <= 30, `거르기 줄 오른쪽 끝: ${out.place.gap}`)
  same(out.after, { saved: ['수거대기_2026-12-11.csv'], dialog: false, lines: [], button: 'on' })
  same(out.empty, { button: 'off', lines: [NO_ROWS], saved: ['수거대기_2026-12-11.csv'], rows: 3 })
  assert.deepEqual(new Set(out.exports), new Set(['/api/admin/queue/export?status=WAITING']))
  same((await take('queueEmpty')).after, { button: 'off', lines: [NO_ROWS], exports: 0 })
})

test('더-46·56: 대기 목록 다운로드 권한이 없으면 단추가 없고, 받다가 거둬지면 숨긴다(고치기는 그대로)', opts, async () => {
  same((await take('queueNoButton')).after, { button: 'none', lines: [], rows: 3 })
  same((await take('queueForbidden')).after, { button: 'none', lines: ['권한이 없습니다'], rows: 3, saved: [], edit: true })
})
