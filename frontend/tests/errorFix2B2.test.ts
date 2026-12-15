// 오류·디자인 점검 뒤 사용자 결정(2026-12-09) 화면 B2의 규칙: 결과 반영 500 덧붙임의 마침표(메인 결정), 문의 번호 줄은 모든 화면에서 아래 줄,
// 수거 작업 대기 목록의 “지금 상태 확인”(Q-203 R-13·R-21·R-22), 대기 담기 409(Q-207 R-40), 예정일의 잘못된 날짜(Q-209 R-17).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ApiError, fieldMessage, noAnswerError, otherMessages } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { addToQueue, editQueueItem, type QueueItem } from '../src/api/queue.ts'
import {
  addBody,
  checkMessage,
  editBody,
  findQueueItem,
  isDuplicateQueue,
  sentLanded,
  withDueDateAgain,
} from '../src/lib/queue.ts'
import { applyFailure } from '../src/lib/results.ts'
import { fails, serve, useFakeApi } from './helpers/fakeApi.ts'

useFakeApi()

const P30 = '2026-11-30 00:00:00'
const item: QueueItem = {
  id: 5,
  bin_id: 'B001',
  bin_name: '중앙동 1',
  zone_id: 'PZ001',
  zone_name: '중앙동',
  period_start: P30,
  assignee: '김수거',
  due_date: '2026-12-20 00:00:00',
  status: 'WAITING',
  overdue: false,
  created_at: '2026-12-09 10:00:00',
}

test('메인 결정: 결과 반영 500의 덧붙임은 앞 문구 끝에 마침표를 넣고 빈칸 하나. 이미 마침표로 끝나면 하나만', () => {
  const save = new ApiError(500, 'INTERNAL_ERROR', { message: MESSAGES.SAVE_FAILED, trace_id: 't9' })
  assert.equal(applyFailure(save).message, '저장하지 못했습니다. 잠시 후 다시 시도하세요. 지금 반영된 결과는 그대로입니다.')
  assert.equal(applyFailure(save).traceId, 't9')
  const ended = new ApiError(503, 'INTERNAL_ERROR', { message: '잠시 멈췄습니다.' })
  assert.equal(applyFailure(ended).message, '잠시 멈췄습니다. 지금 반영된 결과는 그대로입니다.')
})

test('메인 결정(설계 5.2 “아래 줄”): 문의 번호 줄은 공통 CSS에서 모든 알림의 아래 줄. 결과 관리만의 규칙은 없앰', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\n\.notice > \.trace \{ flex-basis: 100%; \}/)
  assert.doesNotMatch(css, /\.apply-bar > \.notice > \.trace/)
  // “지금 상태를 불러오지 못했습니다”도 경고와 단추 아래 한 줄
  assert.match(css, /\n\.notice > \.check-failed \{ flex-basis: 100%; \}/)
})

test('Q-203 문구는 문구표와 글자가 같다', () => {
  assert.equal(MESSAGES.CHECK_SAVED, '저장됐습니다')
  assert.equal(MESSAGES.CHECK_NOT_SAVED, '저장되지 않았습니다. 다시 저장해 주세요')
  assert.equal(MESSAGES.CHECK_FAILED, '지금 상태를 불러오지 못했습니다')
  assert.equal(checkMessage(true), '저장됐습니다')
  assert.equal(checkMessage(false), '저장되지 않았습니다. 다시 저장해 주세요')
  // 답을 못 받았을 때의 문구는 그대로(Q-176)
  assert.equal(noAnswerError(true).message, '저장됐는지 알 수 없습니다. 지금 상태를 확인해 주세요')
})

test('Q-203 고치기: 담당자(앞뒤 빈칸 뺌)와 예정일이 보낸 값과 같으면 들어감. 하나라도 다르거나 지워졌으면 아님', () => {
  const sent = { kind: 'edit' as const, item: { id: 5 }, draft: { assignee: '  김수거 ', due: '2026-12-20' } }
  assert.equal(sentLanded(sent, item), true)
  assert.equal(sentLanded(sent, { ...item, assignee: '이수거' }), false)
  assert.equal(sentLanded(sent, { ...item, due_date: '2026-12-21 00:00:00' }), false)
  assert.equal(sentLanded(sent, undefined), false)
})

test('Q-203 완료·지우기: 완료는 상태가 완료면, 지우기는 목록에 없으면 들어감', () => {
  assert.equal(sentLanded({ kind: 'done', item: { id: 5 } }, { ...item, status: 'DONE' }), true)
  assert.equal(sentLanded({ kind: 'done', item: { id: 5 } }, item), false)
  assert.equal(sentLanded({ kind: 'done', item: { id: 5 } }, undefined), false)
  assert.equal(sentLanded({ kind: 'delete', item: { id: 5 } }, undefined), true)
  assert.equal(sentLanded({ kind: 'delete', item: { id: 5 } }, item), false)
})

test('Q-203 지금 상태 찾기: 상태 조건 없이 1쪽부터 마지막 쪽까지 찾는다(고치면 예정일 순서가 바뀌어 쪽이 바뀜)', async () => {
  const other = { ...item, id: 9 }
  serve({
    'GET /api/admin/queue': { status: 200, body: { items: [other], total: 41, page: 1, size: 20 } },
    'GET /api/admin/queue?page=2': { status: 200, body: { items: [other], total: 41, page: 2, size: 20 } },
    'GET /api/admin/queue?page=3': { status: 200, body: { items: [item], total: 41, page: 3, size: 20 } },
  })
  assert.deepEqual(await findQueueItem(5), item)
  // 없으면(지워짐) 마지막 쪽에서 멈추고 undefined
  assert.equal(await findQueueItem(77), undefined)
})

test('Q-203 지금 상태 찾기가 실패하면 그 오류를 던진다(화면은 저장 경고를 두고 그 아래 한 줄)', async () => {
  serve({ 'GET /api/admin/queue': 'cut' })
  const error = await fails(findQueueItem(5))
  assert.equal(error.code, 'NETWORK')
  serve({ 'GET /api/admin/queue': { status: 500, body: { code: 'INTERNAL_ERROR', message: MESSAGES.LOAD_FAILED, trace_id: 'x' } } })
  assert.equal((await fails(findQueueItem(5))).status, 500)
})

test('Q-207 R-40: 대기 담기 409 DUPLICATE_QUEUE만 다시 부를 일로 본다. 문구는 서버 그대로', async () => {
  serve({ 'POST /api/admin/queue': { status: 409, body: { code: 'DUPLICATE_QUEUE', message: '이미 대기 목록에 있습니다' } } })
  const error = await fails(addToQueue(addBody('B001', P30, { assignee: '김수거', due: '2026-12-20' })))
  assert.equal(isDuplicateQueue(error), true)
  assert.deepEqual(otherMessages(error, ['assignee', 'due_date']), ['이미 대기 목록에 있습니다'])
  assert.equal(isDuplicateQueue(new ApiError(409, 'NEWER_RESULT', { message: MESSAGES.NEWER_RESULT })), false)
  assert.equal(isDuplicateQueue(new ApiError(409, 'STATUS_NOT_ALLOWED', { message: '바꿀 수 없음' })), false)
  assert.equal(isDuplicateQueue(null), false)
})

test('Q-209 R-17: 예정일 칸 한 칸만 형식이 틀리면(INVALID_DATETIME) 칸 아래 “날짜를 다시 골라 주세요”', async () => {
  serve({
    'PATCH /api/admin/queue/5': {
      status: 400,
      body: { code: 'INVALID_DATETIME', message: 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.', field: 'due_date' },
    },
  })
  const raw = await fails(editQueueItem(5, editBody({ assignee: '김수거', due: '275760-01-01' })))
  const error = withDueDateAgain(raw)!
  assert.equal(fieldMessage(error, 'due_date'), '날짜를 다시 골라 주세요')
  assert.deepEqual(otherMessages(error, ['assignee', 'due_date']), [])
})

test('Q-209 R-17: 빈 예정일 “필수 항목입니다”, 지난 날짜 “예정일은 오늘부터 고를 수 있습니다”는 그대로', () => {
  for (const message of ['필수 항목입니다', '예정일은 오늘부터 고를 수 있습니다']) {
    const raw = new ApiError(400, 'VALIDATION_ERROR', { message, field: 'due_date' })
    assert.equal(withDueDateAgain(raw), raw)
    assert.equal(fieldMessage(withDueDateAgain(raw)!, 'due_date'), message)
  }
})

test('Q-209 R-17: 여러 칸이 틀리면 예정일의 형식 오류 줄만 바꾸고 담당자 줄과 빈 예정일 줄은 그대로', () => {
  const both = new ApiError(400, 'VALIDATION_ERROR', {
    message: '필수 항목입니다',
    field: 'assignee',
    errors: [
      { field: 'assignee', message: '필수 항목입니다' },
      { field: 'due_date', message: 'YYYY-MM-DD HH:mm:ss 형식으로 입력하세요.' },
    ],
  })
  const fixed = withDueDateAgain(both)!
  assert.equal(fieldMessage(fixed, 'assignee'), '필수 항목입니다')
  assert.equal(fieldMessage(fixed, 'due_date'), '날짜를 다시 골라 주세요')
  assert.equal(fixed.message, '필수 항목입니다')
  const emptyDue = new ApiError(400, 'VALIDATION_ERROR', {
    message: '필수 항목입니다',
    field: 'assignee',
    errors: [
      { field: 'assignee', message: '필수 항목입니다' },
      { field: 'due_date', message: '필수 항목입니다' },
    ],
  })
  assert.equal(withDueDateAgain(emptyDue), emptyDue)
  // 다른 칸의 INVALID_DATETIME, 400이 아닌 오류, 오류 없음은 그대로
  const other = new ApiError(400, 'INVALID_DATETIME', { message: 'x', field: 'period_start' })
  assert.equal(withDueDateAgain(other), other)
  const conflict = new ApiError(409, 'DUPLICATE_QUEUE', { message: '이미 대기 목록에 있습니다' })
  assert.equal(withDueDateAgain(conflict), conflict)
  assert.equal(withDueDateAgain(null), null)
})
