// 6단계 수거 작업 대기 목록(설계 4.7절, FR-27, Q-103·109, 요구사항 6절). 서버가 아직 없어 설계 모양의 흉내 답으로 본다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fieldMessage, otherMessages } from '../src/api/errors.ts'
import { addToQueue, deleteQueueItem, editQueueItem, fetchQueue, finishQueueItem, type QueueItem } from '../src/api/queue.ts'
import {
  addBody,
  assigneeCount,
  canAddRow,
  canChange,
  draftOf,
  dueDateText,
  dueDateValue,
  EDIT_DUE_LABEL,
  editBody,
  editDueHint,
  isNewerResult,
  OVERDUE_TEXT,
  queueAddState,
  queueCurrentText,
  queuePath,
  queueQuery,
  queueStatusText,
  readQueueFilter,
  reloadsQueue,
  todayKst,
} from '../src/lib/queue.ts'
import { calls, fails, serve, useFakeApi } from './helpers/fakeApi.ts'

useFakeApi()

const P30 = '2026-11-30 00:00:00'
const P29 = '2026-11-29 00:00:00'

const waiting: QueueItem = {
  id: 5,
  bin_id: 'B001',
  bin_name: '중앙동 1',
  zone_id: 'PZ001',
  zone_name: '중앙동',
  period_start: P30,
  assignee: '김수거',
  due_date: '2026-12-05 00:00:00',
  status: 'WAITING',
  overdue: false,
  created_at: '2026-12-04 10:00:00',
}

test('조건은 주소에 남긴다. 빈 값과 1쪽은 적지 않고, 주소의 값을 고치지 않고 보낸다', () => {
  const filter = readQueueFilter(new URLSearchParams('status=WAITING&page=2'))
  assert.deepEqual(filter, { status: 'WAITING', page: '2' })
  assert.equal(queuePath(filter), '/admin/queue?status=WAITING&page=2')
  assert.equal(queuePath({ status: '', page: '1' }), '/admin/queue')
  assert.deepEqual(queueQuery(filter), { status: 'WAITING', page: '2' })
  assert.deepEqual(queueQuery({ status: '', page: '' }), {})
})

test('오늘은 한국시간. 예정일은 날짜에 00:00:00을 붙여 보낸다', () => {
  // UTC 12월 4일 15:30은 한국시간 12월 5일 00:30이다.
  assert.equal(todayKst(Date.UTC(2026, 11, 4, 15, 30)), '2026-12-05')
  assert.equal(todayKst(Date.UTC(2026, 11, 4, 14, 59)), '2026-12-04')
  assert.equal(dueDateValue('2026-12-05'), '2026-12-05 00:00:00')
  assert.equal(dueDateValue(''), '')
  assert.equal(dueDateText('2026-12-05 00:00:00'), '2026-12-05')
  assert.equal(dueDateText(null), '')
})

test('담기와 고치기에 보내는 것. 담당자는 쓴 그대로, 고치기를 열면 지금 값을 채운다', () => {
  const draft = { assignee: '이담당', due: '2026-12-06' }
  assert.deepEqual(addBody('B001', P30, draft), {
    bin_id: 'B001',
    period_start: P30,
    assignee: '이담당',
    due_date: '2026-12-06 00:00:00',
  })
  assert.deepEqual(editBody(draft), { assignee: '이담당', due_date: '2026-12-06 00:00:00' })
  assert.deepEqual(draftOf(waiting), { assignee: '김수거', due: '2026-12-05' })
  assert.equal(assigneeCount('가'.repeat(51)), '51 / 50자')
})

test('대기일 때만 고치고 완료하고 지운다. 완료는 되돌릴 수 없다', () => {
  assert.equal(canChange('WAITING'), true)
  assert.equal(canChange('DONE'), false)
  assert.equal(queueStatusText('WAITING'), '대기')
  assert.equal(queueStatusText('DONE'), '완료')
  assert.equal(OVERDUE_TEXT, '예정일 지남')
})

test('목록의 담기 단추: QUEUE 등록 권한, 수거 권장(초과) 목록, 가장 최근 기간일 때만. 지난 기간은 안내', () => {
  const base = { canCreate: true, state: 'OVER', period: P30, latest: P30 }
  assert.equal(queueAddState(base), 'SHOW')
  assert.equal(queueAddState({ ...base, canCreate: false }), 'HIDDEN')
  assert.equal(queueAddState({ ...base, state: '' }), 'HIDDEN')
  assert.equal(queueAddState({ ...base, state: 'UNKNOWN' }), 'HIDDEN')
  assert.equal(queueAddState({ ...base, period: P29 }), 'NOT_LATEST')
  assert.equal(queueAddState({ ...base, latest: undefined }), 'HIDDEN')
  assert.equal(canAddRow({ state: 'OVER' }), true)
  assert.equal(canAddRow({ state: 'NORMAL' }), false)
})

test('목록은 상태와 쪽으로 부르고, 예정일 지남(overdue)을 받는다', async () => {
  serve({
    'GET /api/admin/queue?status=WAITING': {
      status: 200,
      body: { items: [{ ...waiting, overdue: true }], total: 1, page: 1, size: 20 },
    },
  })
  const answer = await fetchQueue({ status: 'WAITING' })
  assert.equal(answer.items[0]?.overdue, true)
})

test('담기는 POST에 CSRF 토큰과 함께. 같은 수거함 또 담기(DUPLICATE_QUEUE)는 문구만 보이고 머문다(더-07)', async () => {
  serve({ 'POST /api/admin/queue': { status: 201, body: waiting } })
  await addToQueue(addBody('B001', P30, { assignee: '김수거', due: '2026-12-05' }))
  assert.deepEqual(calls[0], {
    method: 'POST',
    path: '/api/admin/queue',
    body: { bin_id: 'B001', period_start: P30, assignee: '김수거', due_date: '2026-12-05 00:00:00' },
    csrf: 't1',
  })
  serve({
    'POST /api/admin/queue': { status: 409, body: { code: 'DUPLICATE_QUEUE', message: '이미 대기 목록에 있습니다' } },
  })
  const error = await fails(addToQueue(addBody('B001', P30, { assignee: '김수거', due: '2026-12-05' })))
  assert.deepEqual(otherMessages(error, ['assignee', 'due_date']), ['이미 대기 목록에 있습니다'])
  assert.equal(isNewerResult(error), false)
  assert.equal(reloadsQueue(error), false)
})

test('더 새로운 결과(NEWER_RESULT)는 새 결과로 가는 단추, 초과가 아님(Q-109)은 문구만', async () => {
  serve({
    'POST /api/admin/queue': {
      status: 409,
      body: { code: 'NEWER_RESULT', message: '더 새로운 결과가 있습니다. 다시 확인해 주세요' },
    },
  })
  let error = await fails(addToQueue(addBody('B001', P29, { assignee: '김', due: '2026-12-05' })))
  assert.equal(isNewerResult(error), true)

  serve({
    'POST /api/admin/queue': {
      status: 400,
      body: { code: 'VALIDATION_ERROR', message: '초과 상태인 수거함만 담을 수 있습니다' },
    },
  })
  error = await fails(addToQueue(addBody('B002', P30, { assignee: '김', due: '2026-12-05' })))
  assert.deepEqual(otherMessages(error, ['assignee', 'due_date']), ['초과 상태인 수거함만 담을 수 있습니다'])
})

test('지난 예정일·빈 담당자는 칸마다 문구(쓴 내용은 화면이 들고 있음)', async () => {
  serve({
    'PATCH /api/admin/queue/5': {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: '필수 항목입니다',
        field: 'assignee',
        errors: [
          { field: 'assignee', message: '필수 항목입니다' },
          { field: 'due_date', message: '예정일은 오늘부터 고를 수 있습니다' },
        ],
      },
    },
  })
  const error = await fails(editQueueItem(5, editBody({ assignee: '', due: '2026-12-01' })))
  assert.deepEqual(calls[0]?.body, { assignee: '', due_date: '2026-12-01 00:00:00' })
  assert.equal(fieldMessage(error, 'assignee'), '필수 항목입니다')
  assert.equal(fieldMessage(error, 'due_date'), '예정일은 오늘부터 고를 수 있습니다')
  assert.deepEqual(otherMessages(error, ['assignee', 'due_date']), [])
  assert.equal(reloadsQueue(error), false)
})

test('완료한 대기를 바꾸려 함(STATUS_NOT_ALLOWED)과 남이 지운 것(404)은 목록을 다시 보인다', async () => {
  serve({
    'POST /api/admin/queue/5/done': {
      status: 409,
      body: { code: 'STATUS_NOT_ALLOWED', message: '지금 상태에서는 바꿀 수 없습니다', current: { status: 'DONE' } },
    },
    'DELETE /api/admin/queue/5': {
      status: 409,
      body: { code: 'STATUS_NOT_ALLOWED', message: '지금 상태에서는 바꿀 수 없습니다', current: 'DONE' },
    },
    'PATCH /api/admin/queue/6': { status: 404, body: { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다' } },
  })
  let error = await fails(finishQueueItem(5))
  assert.equal(calls[0]?.method, 'POST')
  assert.equal(calls[0]?.path, '/api/admin/queue/5/done')
  assert.equal(reloadsQueue(error), true)
  assert.equal(queueCurrentText(error.current), '완료')
  error = await fails(deleteQueueItem(5))
  assert.equal(queueCurrentText(error.current), '완료')
  error = await fails(editQueueItem(6, { assignee: '김', due_date: '2026-12-05 00:00:00' }))
  assert.equal(reloadsQueue(error), true)
  assert.equal(queueCurrentText(null), undefined)
})

test('완료·지우기를 보냈는데 답을 받지 못하면 RESULT_UNKNOWN이고 다시 보내지 않는다', async () => {
  serve({ 'POST /api/admin/queue/5/done': 'cut' })
  const error = await fails(finishQueueItem(5))
  assert.equal(error.code, 'RESULT_UNKNOWN')
  assert.equal(calls.length, 1)
  assert.equal(reloadsQueue(error), false)
})

// Q-171: 예정일이 지난 대기를 고칠 때 예정일을 바꾸지 않았으면 지난 날짜도 저장된다.
const overdue: QueueItem = { ...waiting, id: 7, due_date: '2026-12-03 00:00:00', overdue: true }

test('예정일이 지난 대기를 고치면 지난 예정일을 그대로 채우고, 안내는 바꾸지 않으면 그대로 저장된다고 알린다(Q-171)', () => {
  const today = '2026-12-05'
  const draft = draftOf(overdue)
  assert.deepEqual(draft, { assignee: '김수거', due: '2026-12-03' })
  assert.equal(EDIT_DUE_LABEL, '예정일 (한국시간)')
  assert.equal(
    editDueHint(overdue, draft, today),
    `지난 예정일입니다. 바꾸지 않으면 그대로 저장되고 “${OVERDUE_TEXT}” 표시는 남습니다. 바꿀 때는 오늘부터 고릅니다`,
  )
  // 담당자만 바꿔도 같은 안내
  assert.match(editDueHint(overdue, { ...draft, assignee: '이담당' }, today), /^지난 예정일입니다/)
  // 예정일을 새로 고르면 오늘부터라는 안내만 남는다
  assert.equal(editDueHint(overdue, { ...draft, due: '2026-12-06' }, today), '바꿀 때는 오늘부터 고릅니다')
  assert.equal(editDueHint(overdue, { ...draft, due: '2026-12-02' }, today), '바꿀 때는 오늘부터 고릅니다')
  assert.equal(editDueHint(overdue, { ...draft, due: '' }, today), '바꿀 때는 오늘부터 고릅니다')
  // 지나지 않은 예정일(오늘 포함)은 오늘부터라는 안내만
  assert.equal(editDueHint(waiting, draftOf(waiting), '2026-12-05'), '바꿀 때는 오늘부터 고릅니다')
  assert.equal(editDueHint(waiting, draftOf(waiting), '2026-12-04'), '바꿀 때는 오늘부터 고릅니다')
})

test('예정일을 바꾸지 않고 담당자만 고치면 지난 예정일을 그대로 보내고 서버가 받는다(Q-171)', async () => {
  serve({
    'PATCH /api/admin/queue/7': {
      status: 200,
      body: { ...overdue, assignee: '이담당' },
    },
  })
  const saved = await editQueueItem(7, editBody({ ...draftOf(overdue), assignee: '이담당' }))
  assert.deepEqual(calls[0]?.body, { assignee: '이담당', due_date: '2026-12-03 00:00:00' })
  assert.equal(calls[0]?.method, 'PATCH')
  // “예정일 지남” 표시는 남는다(서버의 overdue)
  assert.equal(saved.overdue, true)
  assert.equal(saved.assignee, '이담당')
})

test('지난 예정일을 다른 지난 날짜로 바꾸면 서버의 400을 예정일 칸에 보이고 쓴 것을 남긴다(Q-103·171)', async () => {
  serve({
    'PATCH /api/admin/queue/7': {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: '예정일은 오늘부터 고를 수 있습니다',
        field: 'due_date',
        errors: [{ field: 'due_date', message: '예정일은 오늘부터 고를 수 있습니다' }],
      },
    },
  })
  const error = await fails(editQueueItem(7, editBody({ assignee: '김수거', due: '2026-12-02' })))
  assert.deepEqual(calls[0]?.body, { assignee: '김수거', due_date: '2026-12-02 00:00:00' })
  assert.equal(fieldMessage(error, 'due_date'), '예정일은 오늘부터 고를 수 있습니다')
  assert.deepEqual(otherMessages(error, ['assignee', 'due_date']), [])
  assert.equal(reloadsQueue(error), false)
})
