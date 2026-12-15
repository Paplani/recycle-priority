// 6단계 조회 조건 저장(설계 4.7절, FR-25, Q-104). 서버가 아직 없어 설계 모양의 흉내 답으로 본다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fieldMessage, otherMessages } from '../src/api/errors.ts'
import { createPreset, deletePreset, fetchPresets, presetItems, type Preset } from '../src/api/presets.ts'
import { readListFilter } from '../src/lib/bins.ts'
import { PRESET_MAX, presetBody, presetConditionText, presetNameCount, presetPath } from '../src/lib/presets.ts'
import { calls, fails, serve, useFakeApi } from './helpers/fakeApi.ts'

useFakeApi()

const P30 = '2026-11-30 00:00:00'
const P29 = '2026-11-29 00:00:00'

function filterOf(search: string) {
  return readListFilter(new URLSearchParams(search))
}

const saved: Preset = {
  id: 7,
  name: '1구역 초과',
  q: null,
  zone_id: 'PZ001',
  bin_type: null,
  state: 'OVER',
  sort: 'fill_pct',
  order: 'desc',
  created_at: '2026-12-04 10:00:00',
}

test('저장하는 것은 지금 목록의 검색어·구역·유형·상태·정렬. 기간과 쪽은 저장하지 않고 빈 조건은 보내지 않는다', () => {
  const filter = filterOf(`period=${P30}&q=b01&zone=PZ001&type=종이팩&state=OVER&sort=fill_pct&order=desc&page=3`)
  assert.deepEqual(presetBody('내 조건', filter), {
    name: '내 조건',
    q: 'b01',
    zone_id: 'PZ001',
    bin_type: '종이팩',
    state: 'OVER',
    sort: 'fill_pct',
    order: 'desc',
  })
  assert.deepEqual(presetBody('전체', filterOf(`period=${P30}`)), { name: '전체' })
  // 이름은 쓴 그대로 보낸다. 빈 이름과 30자 넘음은 서버가 이름 칸에 알린다.
  assert.deepEqual(presetBody('', filterOf('')), { name: '' })
})

test('불러오면 그 조건으로 목록 주소가 바뀐다. 기간은 지금 보는 것 그대로, 쪽은 처음부터', () => {
  const path = presetPath(saved, P29)
  const params = new URLSearchParams(path.split('?')[1])
  assert.equal(path.split('?')[0], '/bins')
  assert.deepEqual(Object.fromEntries(params), {
    period: P29,
    zone: 'PZ001',
    state: 'OVER',
    sort: 'fill_pct',
    order: 'desc',
  })
  // 주소를 다시 읽으면 저장한 조건과 같다.
  assert.deepEqual(presetBody(saved.name, readListFilter(params)), {
    name: saved.name,
    zone_id: 'PZ001',
    state: 'OVER',
    sort: 'fill_pct',
    order: 'desc',
  })
})

test('저장한 조건을 한 줄로 보인다', () => {
  assert.equal(presetConditionText(saved), '구역 PZ001 · 상태 ▲ 초과 · 정렬 적재율 내림차순')
  assert.equal(presetConditionText({ q: 'B0', bin_type: '투명페트병' }), '검색어 “B0” · 유형 투명페트병')
  assert.equal(presetConditionText({}), '조건 없음(전체, 수거 순서)')
  assert.equal(presetConditionText({ order: 'desc' }), '정렬 수거 순서 내림차순')
  assert.equal(presetNameCount('가나다'), '3 / 30자')
  assert.equal(PRESET_MAX, 10)
})

test('목록은 그대로 오든 {items}로 오든 읽는다', async () => {
  assert.deepEqual(presetItems([saved]), [saved])
  assert.deepEqual(presetItems({ items: [saved] }), [saved])
  assert.deepEqual(presetItems(null), [])
  serve({ 'GET /api/presets': { status: 200, body: [saved] } })
  assert.deepEqual(await fetchPresets(), [saved])
})

test('저장은 POST에 CSRF 토큰과 이름·조건을 보낸다', async () => {
  serve({ 'POST /api/presets': { status: 201, body: saved } })
  const body = presetBody('1구역 초과', filterOf(`period=${P30}&zone=PZ001&state=OVER`))
  assert.equal((await createPreset(body)).id, 7)
  assert.deepEqual(calls[0], {
    method: 'POST',
    path: '/api/presets',
    body: { name: '1구역 초과', zone_id: 'PZ001', state: 'OVER' },
    csrf: 't1',
  })
})

test('11개째(PRESET_LIMIT)는 머무르며 문구, 겹친 이름(DUPLICATE_PRESET)과 이름 길이는 이름 칸에 보인다', async () => {
  serve({
    'POST /api/presets': { status: 409, body: { code: 'PRESET_LIMIT', message: '10개까지 저장할 수 있습니다' } },
  })
  let error = await fails(createPreset({ name: '열한째' }))
  assert.equal(fieldMessage(error, 'name'), undefined)
  assert.deepEqual(otherMessages(error, ['name']), ['10개까지 저장할 수 있습니다'])

  // 서버가 field를 주지 않아도 이름 칸이다(요구사항 6절).
  serve({
    'POST /api/presets': { status: 409, body: { code: 'DUPLICATE_PRESET', message: '이미 있는 이름입니다' } },
  })
  error = await fails(createPreset({ name: '1구역 초과' }))
  assert.equal(fieldMessage(error, 'name'), '이미 있는 이름입니다')
  assert.deepEqual(otherMessages(error, ['name']), [])

  serve({
    'POST /api/presets': {
      status: 400,
      body: { code: 'VALIDATION_ERROR', message: '이름은 1~30자로 쓰세요', field: 'name' },
    },
  })
  error = await fails(createPreset({ name: '' }))
  assert.equal(fieldMessage(error, 'name'), '이름은 1~30자로 쓰세요')
})

test('저장을 보냈는데 답을 받지 못하면 RESULT_UNKNOWN이고 다시 보내지 않는다', async () => {
  serve({ 'POST /api/presets': 'cut' })
  const error = await fails(createPreset({ name: '끊김' }))
  assert.equal(error.code, 'RESULT_UNKNOWN')
  assert.equal(calls.length, 1)
})

test('지우기는 DELETE. 남의 것은 403, 이미 지운 것은 404', async () => {
  serve({
    'DELETE /api/presets/7': { status: 204 },
    'DELETE /api/presets/8': { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } },
    'DELETE /api/presets/9': { status: 404, body: { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다' } },
  })
  assert.equal(await deletePreset(7), undefined)
  assert.equal(calls[0]?.csrf, 't1')
  assert.equal((await fails(deletePreset(8))).status, 403)
  assert.equal((await fails(deletePreset(9))).status, 404)
})
