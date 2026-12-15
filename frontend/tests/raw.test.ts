// 4단계 별도 데이터 관리(원본 조회). 서버를 함께 만드는 중이라 설계 4.6절 모양의 흉내 답으로 본다.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { ApiError, fieldMessage, otherMessages } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { fetchRaw, type RawPage } from '../src/api/raw.ts'
import {
  hasRawCondition,
  isDate,
  nextDay,
  placeRawError,
  RAW_TABS,
  rawCell,
  rawEmptyMessage,
  rawFieldNames,
  rawPagePath,
  rawPath,
  rawQuery,
  rawTab,
  rawTabPath,
  readRawFilter,
  searchRawFilter,
} from '../src/lib/raw.ts'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** 부른 주소를 적고 정한 답을 돌려주는 흉내 서버 */
function fakeServer(answer: (url: URL) => { status?: number; body: unknown }) {
  const urls: URL[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input))
    urls.push(url)
    const { status = 200, body } = answer(url)
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  return urls
}

function search(path: string): URLSearchParams {
  return new URLSearchParams(path.split('?')[1] ?? '')
}

const [BINS, MEASUREMENTS, COLLECTIONS] = RAW_TABS as [(typeof RAW_TABS)[0], (typeof RAW_TABS)[0], (typeof RAW_TABS)[0]]

const EMPTY: RawPage = { items: [], total: 0, page: 1, size: 20 }

test('탭은 파일 세 개이고, 주소의 tab이 없거나 모르는 값이면 수거함 탭이다', () => {
  assert.deepEqual(
    RAW_TABS.map((tab) => [tab.kind, tab.file]),
    [
      ['bins', 'master.csv'],
      ['measurements', 'measurements.csv'],
      ['collections', 'collections.csv'],
    ],
  )
  assert.equal(rawTab(search('')).kind, 'bins')
  assert.equal(rawTab(search('?tab=nope')).kind, 'bins')
  assert.equal(rawTab(search('?tab=measurements')).kind, 'measurements')
  assert.equal(rawTab(search('?tab=collections')).kind, 'collections')
})

test('표의 칸은 원문 칸 이름 그대로 + file_id, row_no, loaded_at. 수거함은 first_loaded_at도', () => {
  assert.deepEqual(BINS.columns, [
    'bin_id',
    'bin_name',
    'zone_id',
    'zone_name',
    'bin_type',
    'threshold_pct',
    'file_id',
    'row_no',
    'loaded_at',
    'first_loaded_at',
  ])
  assert.deepEqual(MEASUREMENTS.columns, ['measurement_id', 'bin_id', 'measured_at', 'fill_pct', 'file_id', 'row_no', 'loaded_at'])
  assert.deepEqual(COLLECTIONS.columns, ['collection_id', 'bin_id', 'collected_at', 'file_id', 'row_no', 'loaded_at'])
})

test('탭을 옮기면 세 파일에 함께 있는 날짜와 수거함 ID만 남기고, 쪽은 처음으로 돌린다', () => {
  const params = search(
    '?tab=bins&from=2026-11-01&to=2026-11-02&bin_id=B001&zone_id=PZ001&threshold_min=50&page=3',
  )
  const path = rawTabPath(BINS, params, MEASUREMENTS)
  const next = search(path)
  assert.equal(path.split('?')[0], '/admin/raw')
  assert.equal(next.get('tab'), 'measurements')
  assert.equal(next.get('from'), '2026-11-01')
  assert.equal(next.get('to'), '2026-11-02')
  assert.equal(next.get('bin_id'), 'B001')
  for (const gone of ['zone_id', 'threshold_min', 'page']) assert.equal(next.has(gone), false, gone)
  // 측정 탭의 조건도 수거 탭에는 없다.
  const back = search(rawTabPath(MEASUREMENTS, search('?tab=measurements&fill_min=10&measurement_id=ME1'), COLLECTIONS))
  assert.deepEqual([...back.keys()], ['tab'])
})

test('끝 날짜는 다음 날 00:00으로, 시작 날짜는 그날 00:00으로 보낸다(Q-16, date_to는 미만)', () => {
  assert.equal(nextDay('2026-11-28'), '2026-11-29')
  assert.equal(nextDay('2026-11-30'), '2026-12-01')
  assert.equal(nextDay('2026-12-31'), '2027-01-01')
  assert.equal(nextDay('2028-02-28'), '2028-02-29')
  assert.equal(nextDay('2027-02-28'), '2027-03-01')
  const filter = readRawFilter(MEASUREMENTS, search('?tab=measurements&from=2026-11-28&to=2026-11-28'))
  // 같은 날을 고르면 그 하루다. 시작이 끝보다 빠르다.
  assert.deepEqual(rawQuery(MEASUREMENTS, filter), {
    date_from: '2026-11-28 00:00:00',
    date_to: '2026-11-29 00:00:00',
  })
})

test('날짜가 아닌 글자는 고치지 않고 보낸다. 서버가 400을 준다', () => {
  assert.equal(isDate('2026-02-30'), false)
  assert.equal(isDate('2026-1-01'), false)
  assert.equal(isDate('2026-11-28'), true)
  const filter = readRawFilter(BINS, search('?from=어제&to=2026-02-30'))
  assert.deepEqual(rawQuery(BINS, filter), { date_from: '어제', date_to: '2026-02-30' })
})

test('수거함 탭의 모든 조건이 설계 4.6절의 이름으로 요청 주소에 들어간다(날짜는 적재일)', async () => {
  const urls = fakeServer(() => ({ body: EMPTY }))
  const path =
    '?tab=bins&from=2026-12-01&to=2026-12-03&bin_id=B001&bin_name=금촌&zone_id=PZ001&zone_name=행정' +
    '&bin_type=종이팩&threshold_min=70.5&threshold_max=90&page=2'
  const filter = readRawFilter(BINS, search(path))
  await fetchRaw('bins', rawQuery(BINS, filter))
  assert.equal(urls[0]!.pathname, '/api/admin/raw/bins')
  assert.deepEqual(Object.fromEntries(urls[0]!.searchParams), {
    date_from: '2026-12-01 00:00:00',
    date_to: '2026-12-04 00:00:00',
    bin_id: 'B001',
    bin_name: '금촌',
    zone_id: 'PZ001',
    zone_name: '행정',
    bin_type: '종이팩',
    threshold_min: '70.5',
    threshold_max: '90',
    page: '2',
  })
})

test('측정·수거 탭의 조건이 요청 주소에 들어가고, 빈 조건은 보내지 않는다', async () => {
  const urls = fakeServer(() => ({ body: EMPTY }))
  const m = readRawFilter(MEASUREMENTS, search('?tab=measurements&measurement_id=ME000001&bin_id=B042&fill_min=40&fill_max=50.25'))
  await fetchRaw('measurements', rawQuery(MEASUREMENTS, m))
  const c = readRawFilter(COLLECTIONS, search('?tab=collections&collection_id=CO000001&bin_id=B029&to=2026-10-06'))
  await fetchRaw('collections', rawQuery(COLLECTIONS, c))
  await fetchRaw('collections', rawQuery(COLLECTIONS, readRawFilter(COLLECTIONS, search('?tab=collections'))))
  assert.equal(urls[0]!.pathname, '/api/admin/raw/measurements')
  assert.deepEqual(Object.fromEntries(urls[0]!.searchParams), {
    measurement_id: 'ME000001',
    bin_id: 'B042',
    fill_min: '40',
    fill_max: '50.25',
  })
  assert.equal(urls[1]!.pathname, '/api/admin/raw/collections')
  assert.deepEqual(Object.fromEntries(urls[1]!.searchParams), {
    date_to: '2026-10-07 00:00:00',
    collection_id: 'CO000001',
    bin_id: 'B029',
  })
  assert.equal(urls[2]!.search, '')
})

test('다른 탭의 조건이 주소에 남아 있어도 이 탭의 요청에는 넣지 않는다', () => {
  const filter = readRawFilter(COLLECTIONS, search('?tab=collections&fill_min=10&zone_id=PZ001&bin_id=B001'))
  assert.deepEqual(rawQuery(COLLECTIONS, filter), { bin_id: 'B001' })
})

test('주소에서 조건을 되살리고, 같은 모양으로 다시 쓴다. 1쪽은 주소에 적지 않는다', () => {
  const path =
    '/admin/raw?tab=bins&from=2026-12-01&to=2026-12-03&bin_id=B001&bin_name=%EA%B8%88%EC%B4%8C&threshold_max=90&page=4'
  const filter = readRawFilter(BINS, search(path))
  assert.equal(filter.values.bin_name, '금촌')
  assert.equal(filter.values.zone_id, '')
  assert.equal(filter.page, '4')
  assert.equal(rawPath(BINS, filter), path)
  assert.equal(search(rawPagePath(BINS, filter, 1)).has('page'), false)
  assert.equal(hasRawCondition(filter), true)
  assert.equal(hasRawCondition(readRawFilter(BINS, search('?tab=bins&page=2'))), false)
})

test('쪽을 넘기면 다른 조건은 그대로 두고 쪽만 바꿔 서버에 보낸다', async () => {
  const filter = readRawFilter(MEASUREMENTS, search('?tab=measurements&bin_id=B042&from=2026-11-01'))
  const page3 = readRawFilter(MEASUREMENTS, search(rawPagePath(MEASUREMENTS, filter, 3)))
  assert.deepEqual(page3, { ...filter, page: '3' })
  const urls = fakeServer(() => ({ body: { items: [], total: 120, page: 3, size: 20 } }))
  await fetchRaw('measurements', rawQuery(MEASUREMENTS, page3))
  assert.equal(urls[0]!.searchParams.get('page'), '3')
  assert.equal(urls[0]!.searchParams.get('bin_id'), 'B042')
})

test('조회 단추는 앞뒤 빈칸을 빼고 처음 쪽부터 본다', () => {
  const draft = { from: '', to: '2026-11-30', values: { bin_id: ' B001 ', bin_name: ' 실습 ' }, page: '5' }
  assert.deepEqual(searchRawFilter(draft), {
    from: '',
    to: '2026-11-30',
    values: { bin_id: 'B001', bin_name: '실습' },
    page: '',
  })
})

test('Q-163: 원본에 없는 ID·유형·이름은 200 0건이고 문구는 “조건에 맞는 원본이 없습니다”', async () => {
  assert.equal(MESSAGES.NO_RAW, '조건에 맞는 원본이 없습니다')
  fakeServer(() => ({ body: EMPTY }))
  const answer = await fetchRaw('bins', { bin_type: '유리병', zone_id: 'PZ999' })
  assert.equal(answer.total, 0)
  assert.deepEqual(answer.items, [])
})

test('Q-165: 조건 없이 0건이면 “아직 넣은 원본이 없습니다”이고 서버 명령 이름은 적지 않는다', () => {
  assert.equal(MESSAGES.NO_RAW_LOADED, '아직 넣은 원본이 없습니다')
  assert.doesNotMatch(MESSAGES.NO_RAW_LOADED, /load-raw|load_raw|명령/)
  for (const tab of RAW_TABS) {
    // 처음 열었을 때
    assert.equal(rawEmptyMessage(readRawFilter(tab, search(`?tab=${tab.kind}`))), '아직 넣은 원본이 없습니다')
    // 쪽만 바뀐 경우도 조건 없음
    assert.equal(rawEmptyMessage(readRawFilter(tab, search(`?tab=${tab.kind}&page=3`))), '아직 넣은 원본이 없습니다')
  }
  // 그 탭에 없는 칸의 조건은 버리므로 조건으로 세지 않는다(수거 탭에는 적재율·구역 칸이 없음).
  const hidden = readRawFilter(COLLECTIONS, search('?tab=collections&fill_min=10&zone_id=PZ001&page=2'))
  assert.equal(hasRawCondition(hidden), false)
  assert.equal(rawEmptyMessage(hidden), '아직 넣은 원본이 없습니다')
  // 빈칸뿐인 값은 거르지 않으므로(설계 4.6절) 조건이 아니다.
  assert.equal(rawEmptyMessage(readRawFilter(BINS, search('?tab=bins&bin_id=%20%20'))), '아직 넣은 원본이 없습니다')
})

test('Q-163·Q-165: 조건을 하나라도 건 0건이면 “조건에 맞는 원본이 없습니다”', () => {
  const cases = [
    [BINS, '?tab=bins&bin_type=유리병'],
    [BINS, '?tab=bins&zone_id=PZ999&page=2'],
    [BINS, '?tab=bins&threshold_min=50'],
    [MEASUREMENTS, '?tab=measurements&from=2026-12-01'],
    [MEASUREMENTS, '?tab=measurements&to=2026-12-03'],
    [MEASUREMENTS, '?tab=measurements&fill_max=90'],
    [COLLECTIONS, '?tab=collections&collection_id=CO999999'],
    [COLLECTIONS, '?tab=collections&bin_id=b001'],
  ] as const
  for (const [tab, path] of cases) {
    assert.equal(rawEmptyMessage(readRawFilter(tab, search(path))), '조건에 맞는 원본이 없습니다', path)
  }
})

test('Q-164: 0~100 밖의 최소·최대는 400 INVALID_FILTER이고 그 칸 아래에 보인다', async () => {
  const message = '조회 조건을 확인해 주세요: 적재율 최대'
  fakeServer(() => ({ status: 400, body: { code: 'INVALID_FILTER', message, field: 'fill_max' } }))
  const error = await fetchRaw('measurements', { fill_max: '120' }).catch((caught: unknown) => caught)
  assert.ok(error instanceof ApiError)
  assert.equal(error.status, 400)
  const placed = placeRawError(error)!
  assert.equal(fieldMessage(placed, 'fill_max'), message)
  assert.equal(fieldMessage(placed, 'fill_min'), undefined)
  // 칸 아래에 보였으므로 위에 따로 보이지 않는다.
  assert.deepEqual(otherMessages(placed, rawFieldNames(MEASUREMENTS)), [])
})

test('틀린 칸이 둘이면 칸마다 보인다(Q-112). 최소가 최대보다 큰 경우도 같다', () => {
  const error = new ApiError(400, 'INVALID_FILTER', {
    message: '조회 조건을 확인해 주세요: 경보 기준 최소',
    field: 'threshold_min',
    errors: [
      { field: 'threshold_min', message: '조회 조건을 확인해 주세요: 경보 기준 최소' },
      { field: 'threshold_max', message: '조회 조건을 확인해 주세요: 경보 기준 최대' },
    ],
  })
  const placed = placeRawError(error)!
  assert.equal(fieldMessage(placed, 'threshold_min'), '조회 조건을 확인해 주세요: 경보 기준 최소')
  assert.equal(fieldMessage(placed, 'threshold_max'), '조회 조건을 확인해 주세요: 경보 기준 최대')
  assert.deepEqual(otherMessages(placed, rawFieldNames(BINS)), [])
})

test('INVALID_PERIOD는 칸이 없으면 끝 날짜 칸에, 칸이 있으면 그 칸에 보인다', () => {
  const bare = new ApiError(400, 'INVALID_PERIOD', { message: '시작은 끝보다 빨라야 합니다' })
  const placed = placeRawError(bare)!
  assert.equal(fieldMessage(placed, 'date_to'), '시작은 끝보다 빨라야 합니다')
  assert.deepEqual(otherMessages(placed, rawFieldNames(BINS)), [])
  const given = new ApiError(400, 'INVALID_PERIOD', { message: '시작은 끝보다 빨라야 합니다', field: 'date_from' })
  assert.equal(fieldMessage(placeRawError(given), 'date_from'), '시작은 끝보다 빨라야 합니다')
  assert.equal(fieldMessage(placeRawError(given), 'date_to'), undefined)
  assert.equal(placeRawError(null), null)
})

test('화면에 칸이 없는 오류(쪽 번호 등)는 위에 따로 보인다', () => {
  const error = new ApiError(400, 'INVALID_FILTER', { message: '조회 조건을 확인해 주세요: 쪽', field: 'page' })
  assert.deepEqual(otherMessages(placeRawError(error)!, rawFieldNames(COLLECTIONS)), ['조회 조건을 확인해 주세요: 쪽'])
})

test('원본 값은 받은 글자 그대로 보이고(반올림하지 않음), 빈 값은 “–”', () => {
  assert.equal(rawCell('42.70'), '42.70')
  assert.equal(rawCell('80'), '80')
  assert.equal(rawCell(3), '3')
  assert.equal(rawCell(null), '–')
  assert.equal(rawCell(''), '–')
  assert.equal(rawCell(undefined), '–')
})
