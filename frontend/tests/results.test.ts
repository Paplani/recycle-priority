import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { clearCsrfToken, setLoginRequiredHandler } from '../src/api/client.ts'
import { ApiError, fieldMessage, noAnswerError, otherMessages } from '../src/api/errors.ts'
import {
  applyBundle,
  createBundle,
  discardBundle,
  downloadErrors,
  fetchBundle,
  fetchRows,
  uploadFile,
  type Bundle,
} from '../src/api/results.ts'
import { askBeforeLeave, forgetLeaveGuard, setLeaveGuard } from '../src/lib/leaveGuard.ts'
import {
  applyBlockReason,
  assertReadable,
  blocksApply,
  bundleGone,
  canUpload,
  cellText,
  checkCode,
  errorRowsShown,
  closedMessage,
  droppedFileId,
  EMPTY_SLOT,
  goesOnAfter,
  kindTaken,
  leaveDialogText,
  MANY_ROW_CODES,
  mustChooseAgain,
  ONE_FILE_CODES,
  rememberCodes,
  REPLACE_NOTICE,
  replaceDialogText,
  replacesApplied,
  RESULT_COLUMNS,
  shownBundle,
  showsErrorRows,
  waitingMessage,
  warningMessages,
  type Slot,
} from '../src/lib/results.ts'

type Answer = { status: number; body?: unknown; text?: string } | 'cut'
let calls: { path: string; url: URL; init: RequestInit }[] = []
let sentToLogin = 0
const realFetch = globalThis.fetch
const BASE = '/api/admin/results'

function serve(answers: Record<string, Answer>) {
  const all: Record<string, Answer> = { '/api/auth/csrf': { status: 200, body: { csrf_token: 't1' } }, ...answers }
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    calls.push({ path: url.pathname, url, init })
    const answer = all[url.pathname] ?? 'cut'
    if (answer === 'cut') throw new TypeError('Failed to fetch')
    const text = answer.text ?? (answer.body === undefined ? null : JSON.stringify(answer.body))
    return new Response(text, { status: answer.status })
  }) as typeof fetch
}

async function fails(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => assert.fail('실패해야 하는데 성공함'),
    (cause: unknown) => cause,
  )
  assert.ok(error instanceof ApiError)
  return error
}

const failure = (status: number, code: string) => new ApiError(status, code, { message: code })
const file = (name = 'bin_latest.xlsx') => new File(['x'], name)
const slot = (part: Partial<Slot> = {}): Slot => ({ ...EMPTY_SLOT, ...part })
const chosen = slot({ kind: 'bin_latest', pin: 'bin_latest', file: file() })

type BundleFile = Bundle['files'][number]

function bundle(part: Partial<Bundle> = {}): Bundle {
  const one: BundleFile = {
    file_id: 1,
    kind: 'bin_latest' as const,
    pin: 'bin_latest',
    original_name: 'bin_latest.xlsx',
    uploaded_at: '2026-12-03 10:00:00',
    status: 'CHECKED' as const,
    row_count: 120,
    preview: [],
    warnings: null,
    error_count: 0,
  }
  const two: BundleFile = { ...one, file_id: 2, kind: 'bin_hourly', pin: 'bin_hourly', original_name: 'bin_hourly.xlsx' }
  return { id: 7, status: 'READY', period: null, files: [one, two], missing_kinds: [], ...part }
}

beforeEach(() => {
  calls = []
  sentToLogin = 0
  clearCsrfToken()
  setLoginRequiredHandler(() => {
    sentToLogin += 1
  })
})
afterEach(() => {
  globalThis.fetch = realFetch
  forgetLeaveGuard()
})

test('파일은 종류와 Pin과 함께 보내고, 경계 글자는 브라우저가 정한다', async () => {
  serve({ [`${BASE}/bundles/7/files`]: { status: 200, body: {} } })
  await uploadFile(7, 'bin_hourly', 'bin_latest', file('a.xlsx'))
  const { init } = calls.at(-1)!
  const body = init.body as FormData
  assert.deepEqual([...body.keys()], ['kind', 'pin', 'file'])
  assert.deepEqual([body.get('kind'), body.get('pin'), (body.get('file') as File).name], ['bin_hourly', 'bin_latest', 'a.xlsx'])
  const headers = init.headers as Record<string, string>
  assert.equal(headers['Content-Type'], undefined)
  assert.equal(headers['X-CSRF-Token'], 't1')
})

test('올리기와 반영의 답이 없으면 알 수 없음, 빈 묶음 만들기는 연결 안 됨', async () => {
  serve({})
  assert.equal((await fails(uploadFile(7, 'bin_latest', 'bin_latest', file()))).code, 'RESULT_UNKNOWN')
  assert.equal((await fails(applyBundle(7))).code, 'RESULT_UNKNOWN')
  assert.equal((await fails(createBundle())).code, 'NETWORK')
})

test('떠날 때 버리기: 닫혀도 보내고, 실패해도 조용하고, 로그인 화면으로 보내지 않는다', async () => {
  serve({ [`${BASE}/bundles/7`]: { status: 401, body: { code: 'UNAUTHENTICATED', message: 'm' } } })
  await discardBundle(7)
  assert.deepEqual([calls.at(-1)?.init.method, calls.at(-1)?.init.keepalive], ['DELETE', true])
  serve({})
  await discardBundle(7)
  assert.equal(sentToLogin, 0)
})

test('오류 줄 CSV는 BOM까지 그대로 받는다', async () => {
  serve({ [`${BASE}/files/3/errors.csv`]: { status: 200, text: '﻿error_no,row,column,reason\r\n' } })
  const bytes = new Uint8Array(await (await downloadErrors(3)).arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
})

test('오류 줄 CSV의 403은 문구만, 401은 로그인 화면, 깨진 답은 서버 오류', async () => {
  const path = `${BASE}/files/3/errors.csv`
  serve({ [path]: { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } } })
  assert.equal((await fails(downloadErrors(3))).message, '권한이 없습니다')
  assert.equal(sentToLogin, 0)
  serve({ [path]: { status: 401, body: { code: 'UNAUTHENTICATED', message: 'm' } } })
  await fails(downloadErrors(3))
  assert.equal(sentToLogin, 1)
  serve({ [path]: { status: 500, text: '<html>' } })
  assert.equal((await fails(downloadErrors(3))).message, '데이터를 불러오지 못했습니다')
})

test('목록은 종류마다 주소가 다르고 빈 조건은 보내지 않는다', async () => {
  serve({ [`${BASE}/rows/latest`]: { status: 200, body: {} }, [`${BASE}/rows/hourly`]: { status: 200, body: {} } })
  await fetchRows('bin_latest', { period_start: '2026-11-28 00:00:00', zone_id: '', bin_id: 'B001', page: '2' })
  assert.deepEqual([...calls.at(-1)!.url.searchParams], [
    ['period_start', '2026-11-28 00:00:00'],
    ['bin_id', 'B001'],
    ['page', '2'],
  ])
  await fetchRows('bin_hourly', { period_start: '', zone_id: '', bin_id: '', page: '0' })
  assert.equal(calls.at(-1)!.url.search, '?page=0')
})

test('줄 오류의 파일 번호, 줄 목록, 전체 개수를 담는다', async () => {
  const errors = [{ row: 3, field: 'bin_id', message: '이유' }]
  const body = { code: 'ROW_INVALID', message: '3행 bin_id: 이유', row: 3, field: 'bin_id', errors, error_count: 250, file_id: 9 }
  serve({ [`${BASE}/bundles/7/files`]: { status: 400, body } })
  const error = await fails(uploadFile(7, 'bin_latest', 'bin_latest', file()))
  assert.deepEqual([error.fileId, error.errorCount, error.errors], [9, 250, errors])
})

test('파일 오류는 파일 칸에, Pin 오류는 Pin 칸에 보인다', () => {
  for (const code of ['FILE_TYPE', 'FILE_READ', 'FILE_TOO_LARGE', 'ROW_LIMIT', 'SHEET_MISSING', 'HEADER_MISSING', 'EMPTY_FILE']) {
    assert.equal(fieldMessage(failure(400, code), 'file'), code)
  }
  assert.equal(fieldMessage(failure(400, 'PIN_MISMATCH'), 'pin'), 'PIN_MISMATCH')
  // 화면에 없는 칸(기간)의 오류는 따로 보인다.
  const period = new ApiError(400, 'PERIOD_INVALID', { message: '2행: 기간이 올바르지 않습니다', field: 'period_start', row: 2 })
  assert.deepEqual(otherMessages(period, ['kind', 'pin', 'file']), ['2행: 기간이 올바르지 않습니다'])
})

test('파일을 다시 고르는 때: 파일 탓이면 비우고, Pin이나 서버 탓이면 남긴다', () => {
  for (const code of ['FILE_TYPE', 'FILE_READ', 'SHEET_MISSING', 'EMPTY_FILE', 'ROW_INVALID', 'PERIOD_MISMATCH']) {
    assert.equal(mustChooseAgain(failure(400, code)), true, code)
  }
  for (const error of [
    failure(400, 'PIN_MISMATCH'),
    failure(403, 'FORBIDDEN'),
    failure(409, 'MASTER_EMPTY'),
    failure(500, 'INTERNAL_ERROR'),
    noAnswerError(true),
  ]) {
    assert.equal(mustChooseAgain(error), false, error.code)
  }
})

test('한 파일만의 잘못이면 다음 파일도 올리고, 아니면 멈춘다', () => {
  assert.equal(goesOnAfter(failure(400, 'ROW_INVALID')), true)
  assert.equal(goesOnAfter(failure(403, 'FORBIDDEN')), false)
  assert.equal(goesOnAfter(noAnswerError(true)), false)
  assert.equal(bundleGone(failure(404, 'BUNDLE_EXPIRED')), true)
})

test('고른 파일마다 종류와 Pin이 있어야 올린다. 하나만 올려도 된다', () => {
  assert.equal(canUpload([slot(), slot()]), false)
  assert.equal(canUpload([chosen, slot()]), true)
  assert.equal(canUpload([chosen, slot({ kind: 'bin_hourly' })]), true)
  assert.equal(canUpload([chosen, slot({ file: file() })]), false)
  assert.equal(canUpload([slot({ ...chosen, pin: '' }), slot()]), false)
})

test('다른 칸에서 고른 종류는 고를 수 없다', () => {
  const slots = [chosen, slot()]
  assert.equal(kindTaken(slots, 1, 'bin_latest'), true)
  assert.equal(kindTaken(slots, 1, 'bin_hourly'), false)
  assert.equal(kindTaken(slots, 0, 'bin_latest'), false)
})

test('반영 단추는 두 파일이 검사를 통과했을 때만 켠다', () => {
  const base = { canApply: true, bundle: bundle(), slots: [slot(), slot()], applyError: null }
  assert.equal(applyBlockReason(base), null)
  assert.equal(applyBlockReason({ ...base, canApply: false }), '파일 반영 권한이 없습니다')
  const waiting = bundle({ status: 'WAITING', missing_kinds: ['bin_hourly'] })
  assert.equal(applyBlockReason({ ...base, bundle: waiting }), '상대 파일 대기: bin_hourly.xlsx')
  const off = [
    { bundle: null },
    { bundle: bundle({ files: [] }) },
    { bundle: bundle({ status: 'ERROR' }) },
    { slots: [slot({ error: failure(400, 'FILE_TYPE') }), slot()] },
    { slots: [chosen, slot()] },
    { applyError: failure(409, 'MASTER_EMPTY') },
    { applyError: noAnswerError(true) },
  ]
  for (const part of off) assert.notEqual(applyBlockReason({ ...base, ...part }), null, JSON.stringify(part))
  // 저장 중 서버 오류면 다시 누를 수 있다.
  assert.equal(applyBlockReason({ ...base, applyError: failure(500, 'INTERNAL_ERROR') }), null)
  assert.equal(blocksApply(null), false)
})

test('오류점검 R-42: 반영의 답을 못 받으면 단추는 끄되 “아래의 오류를 먼저 해결해 주세요” 줄은 붙이지 않음', () => {
  const base = { canApply: true, bundle: bundle(), slots: [slot(), slot()], applyError: null }
  assert.equal(applyBlockReason({ ...base, applyError: noAnswerError(true) }), '')
  // 고칠 오류가 있는 반영 실패는 그대로
  assert.equal(applyBlockReason({ ...base, applyError: failure(409, 'MASTER_EMPTY') }), '아래의 오류를 먼저 해결해 주세요')
})

test('하나도 없거나 모두 있으면 상대 파일 대기가 아니다', () => {
  assert.equal(waitingMessage(bundle({ status: 'WAITING', missing_kinds: ['bin_latest', 'bin_hourly'] })), null)
  assert.equal(waitingMessage(bundle()), null)
})

test('이미 끝난 묶음은 요구사항의 문구로 알린다', () => {
  assert.equal(closedMessage(bundle({ status: 'CANCELLED' })), '올리던 파일이 없어졌습니다. 다시 올려 주세요')
  assert.equal(closedMessage(bundle({ status: 'STALE' })), '다른 관리자가 이 기간을 먼저 반영해, 올린 파일은 버렸습니다.')
  assert.equal(closedMessage(bundle({ status: 'REPLACED' })), '다른 창에서 결과 화면을 열어 이 창의 파일이 버려졌습니다. 다시 올려 주세요')
  assert.equal(closedMessage(bundle()), null)
})

test('빠진 것은 있을 때만 알린다', () => {
  assert.deepEqual(warningMessages({ missing_bins: ['B001', 'B002'], missing_hour_rows: 12 }), [
    '빠진 수거함: B001, B002 빠진 수거함은 대시보드와 목록에 보이지 않습니다.',
    '빠진 시간대 줄: 12',
  ])
  assert.deepEqual(warningMessages({ missing_bins: [], missing_hour_rows: 0 }), [])
  assert.deepEqual(warningMessages(null), [])
})

test('빈 값은 –, 0은 0, 소수는 반올림하지 않고 값 그대로 보인다(Q-139)', () => {
  assert.equal(cellText('avg_fill_pct', null), '–')
  assert.equal(cellText('over_count', 0), '0')
  assert.equal(cellText('is_over_threshold', 0), '0')
  assert.equal(cellText('avg_fill_pct', '63.875'), '63.875')
  // 요구사항 4.2 Q-139의 예: 75.004는 75.00으로 보이지 않는다. 뒤에 붙은 0만 뺀다.
  assert.equal(cellText('fill_pct', '75.00400000'), '75.004')
  assert.equal(cellText('fill_pct', '75.004'), '75.004')
  assert.equal(cellText('threshold_pct', '75.00000000'), '75')
  assert.equal(cellText('threshold_pct', '75'), '75')
  assert.equal(cellText('avg_fill_pct', '5.35714286'), '5.35714286')
  assert.equal(cellText('avg_fill_pct', '99.995'), '99.995')
  assert.equal(cellText('fill_pct', 75.004), '75.004')
  assert.equal(cellText('fill_pct', '100.10'), '100.1')
  // 소수가 아닌 칸의 0은 그대로 둔다.
  assert.equal(cellText('measurement_count', '100'), '100')
  assert.equal(cellText('bin_id', '001'), '001')
  assert.equal(cellText('fill_pct', '이상한 값'), '이상한 값')
})

test('칸은 원문의 이름과 개수다', () => {
  assert.equal(RESULT_COLUMNS.bin_latest.length, 12)
  assert.equal(RESULT_COLUMNS.bin_hourly.length, 10)
})

test('고른 뒤에 파일이 바뀌면 보내기 전에 알린다', async () => {
  await assertReadable(file())
  const broken = { slice: () => ({ arrayBuffer: () => Promise.reject(new Error('바뀜')) }) } as unknown as File
  const error = await fails(assertReadable(broken))
  assert.deepEqual([error.code, error.message, error.field], ['FILE_READ', '파일을 읽을 수 없습니다', 'file'])
})

test('로그아웃하기 전에 지금 화면에 묻는다. 화면이 닫혔으면 묻지 않는다', async () => {
  let forgot = 0
  const guard = { ask: async () => false, forget: () => (forgot += 1, undefined) }
  assert.equal(await askBeforeLeave(), true)
  const remove = setLeaveGuard(guard)
  assert.equal(await askBeforeLeave(), false)
  remove()
  assert.equal(await askBeforeLeave(), true)
  setLeaveGuard(guard)
  forgetLeaveGuard()
  assert.equal(forgot, 1)
  assert.equal(await askBeforeLeave(), true)
})

test('Q-137: 통과한 파일이 있는 칸에 같은 종류를 다시 올려 400이면 앞 파일도 버린 것으로 보인다', async () => {
  const before = bundle()
  serve({
    [`${BASE}/bundles/7/files`]: { status: 400, body: { code: 'FILE_TYPE', message: '.xlsx 파일만 올릴 수 있습니다', field: 'file' } },
  })
  const error = await fails(uploadFile(7, 'bin_latest', 'bin_latest', file('bin_latest.csv')))
  const gone = droppedFileId(before, 'bin_latest', error)
  assert.equal(gone, 1)
  // 다시 불러오기 전에도 앞 파일은 화면에서 빠지고 반영 단추는 꺼진다.
  const shown = shownBundle(before, [gone!])!
  assert.deepEqual(
    shown.files.map((item) => item.file_id),
    [2],
  )
  const base = { canApply: true, slots: [slot(), slot()], applyError: null }
  assert.notEqual(applyBlockReason({ ...base, bundle: shown }), null)
  // 오류 칸을 고쳐도(오류 지움) 바른 파일을 올리기 전에는 꺼져 있다.
  assert.equal(applyBlockReason({ ...base, bundle: shown }), '오류가 있는 파일을 고쳐서 다시 올려 주세요')
  // 앞 파일이 없던 종류, 400이 아닌 오류는 버린 것으로 보지 않는다.
  assert.equal(droppedFileId(bundle({ files: [] }), 'bin_latest', error), null)
  for (const other of [failure(409, 'BUNDLE_INCOMPLETE'), failure(500, 'INTERNAL_ERROR'), noAnswerError(true)]) {
    assert.equal(droppedFileId(before, 'bin_latest', other), null)
  }
})

test('Q-137: 서버가 앞 파일을 REPLACED로 주면 보이지 않고, 바른 파일을 다시 올려야 반영이 켜진다', async () => {
  const [latest, hourly] = bundle().files
  const replaced = { ...latest!, status: 'REPLACED' as const }
  const failed = { ...latest!, file_id: 3, original_name: 'bad.xlsx', status: 'ERROR' as const, preview: null, error_count: 4 }
  serve({ [`${BASE}/bundles/7`]: { status: 200, body: bundle({ status: 'ERROR', files: [replaced, hourly!, failed] }) } })
  const afterError = shownBundle(await fetchBundle(7), [])!
  assert.deepEqual(
    afterError.files.map((item) => [item.file_id, item.status]),
    [
      [2, 'CHECKED'],
      [3, 'ERROR'],
    ],
  )
  const base = { canApply: true, slots: [slot(), slot()], applyError: null }
  assert.notEqual(applyBlockReason({ ...base, bundle: afterError }), null)
  // 서버가 READY라고 해도 그 종류에 통과한 파일이 없으면 켜지 않는다.
  assert.notEqual(applyBlockReason({ ...base, bundle: shownBundle(bundle({ files: [replaced, hourly!] }), []) }), null)
  // 바른 파일을 다시 올림
  const fixed = { ...latest!, file_id: 4, original_name: 'good.xlsx' }
  const again = shownBundle(bundle({ files: [replaced, hourly!, { ...failed, status: 'REPLACED' }, fixed] }), [1])!
  assert.deepEqual(
    again.files.map((item) => item.file_id),
    [2, 4],
  )
  assert.equal(applyBlockReason({ ...base, bundle: again }), null)
})

test('Q-138, Q-151: 반영을 누르고 답을 기다리는 중이면 Q-138의 글, 아니면 Q-151의 글로 묻는다', () => {
  assert.deepEqual(leaveDialogText(true), {
    title: '반영하는 중입니다',
    text: '반영이 끝났을 수 있습니다. 떠나면 끝나지 않은 반영만 버려집니다.',
    leaveText: '나가기',
  })
  // 반영 중이 아니면 Q-151의 글
  assert.deepEqual(leaveDialogText(false), {
    title: '반영하지 않은 파일을 버릴까요?',
    text: '이 화면을 떠나면 반영하지 않은 파일이 지워집니다. 지금 반영된 결과는 그대로입니다.',
    leaveText: '버리고 나가기',
  })
})

test('Q-138: 반영하는 중에 나가면 묶음을 버리라고 보낸다', async () => {
  serve({ [`${BASE}/bundles/7`]: { status: 204 } })
  await discardBundle(7)
  const sent = calls.find((call) => call.path === `${BASE}/bundles/7`)
  assert.equal(sent?.init.method, 'DELETE')
})

test('Q-149: 여러 줄이 나올 수 있는 오류만 “오류 n건”과 오류 줄 CSV 단추를 보인다', () => {
  assert.deepEqual(
    [...MANY_ROW_CODES],
    ['ROW_INVALID', 'UNKNOWN_BIN', 'HOUR_INVALID', 'PERIOD_INVALID', 'PERIOD_MISMATCH', 'FILE_CONFLICT'],
  )
  assert.deepEqual(
    [...ONE_FILE_CODES],
    [
      'FILE_TYPE',
      'FILE_READ',
      'FILE_TOO_LARGE',
      'ROW_LIMIT',
      'SHEET_MISSING',
      'HEADER_MISSING',
      'EMPTY_FILE',
      'PERIOD_LENGTH',
      'PIN_MISMATCH',
      'MASTER_EMPTY',
      // 종류가 다른 결과 파일도 파일 하나로 끝나는 오류(2026-12-09 Q-208)
      'KIND_MISMATCH',
    ],
  )
  for (const code of MANY_ROW_CODES) assert.equal(showsErrorRows(code), true, code)
  for (const code of ONE_FILE_CODES) assert.equal(showsErrorRows(code), false, code)
  // 코드를 모르면(답을 받지 못한 뒤 확인한 오류 파일) 지금처럼 보인다.
  assert.equal(showsErrorRows(undefined), true)
  // 검사 오류만 코드로 본다. 권한·연결·묶음 오류는 아니다.
  assert.equal(checkCode(failure(400, 'FILE_TYPE')), 'FILE_TYPE')
  assert.equal(checkCode(failure(400, 'ROW_INVALID')), 'ROW_INVALID')
  for (const other of [failure(403, 'FORBIDDEN'), failure(409, 'BUNDLE_INCOMPLETE'), noAnswerError(true), null]) {
    assert.equal(checkCode(other), undefined)
  }
})

test('Q-149: 파일 하나로 끝나는 오류는 다시 불러온 묶음의 오류 파일에도 코드를 맞춰 단추를 숨긴다', async () => {
  // 서버는 파일 하나로 끝나는 오류에 file_id·error_count를 주지 않는다. 묶음 GET은 오류 파일과 error_count 1을 준다.
  const [latest, hourly] = bundle().files
  const failedFile = { ...latest!, file_id: 5, original_name: 'bad.csv', status: 'ERROR' as const, preview: null, error_count: 1 }
  serve({
    [`${BASE}/bundles/7/files`]: { status: 400, body: { code: 'FILE_TYPE', message: '.xlsx 파일만 올릴 수 있습니다', field: 'file' } },
    [`${BASE}/bundles/7`]: {
      status: 200,
      body: bundle({ status: 'ERROR', files: [{ ...latest!, status: 'REPLACED' }, hourly!, failedFile] }),
    },
  })
  const error = await fails(uploadFile(7, 'bin_latest', 'bin_latest', file('bad.csv')))
  assert.equal(error.fileId, undefined)
  const codes = rememberCodes({}, await fetchBundle(7), [{ kind: 'bin_latest', error }])
  assert.deepEqual(codes, { 5: 'FILE_TYPE' })
  assert.equal(showsErrorRows(codes[5]), false)
})

test('Q-149: 줄 오류는 답의 파일 번호로 기억하고 단추를 보인다', async () => {
  const errors = [{ row: 3, field: 'bin_id', message: '등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요' }]
  serve({
    [`${BASE}/bundles/7/files`]: {
      status: 400,
      body: { code: 'UNKNOWN_BIN', message: '3행 bin_id: 등록되지 않은 수거함입니다. CSV를 텍스트로 다시 가져오세요', row: 3, field: 'bin_id', errors, error_count: 1, file_id: 9 },
    },
  })
  const error = await fails(uploadFile(7, 'bin_latest', 'bin_latest', file()))
  const codes = rememberCodes({}, null, [{ kind: 'bin_latest', error }])
  assert.deepEqual(codes, { 9: 'UNKNOWN_BIN' })
  assert.equal(showsErrorRows(codes[9]), true)
})

test('Q-149: 반영에서 걸렸는데 파일 번호가 없으면 코드를 모르는 오류 파일이 하나일 때만 맞춘다', () => {
  const [latest, hourly] = bundle().files
  const bad = (file_id: number, kind: 'bin_latest' | 'bin_hourly') => ({
    ...(kind === 'bin_latest' ? latest! : hourly!),
    file_id,
    status: 'ERROR' as const,
    error_count: 1,
  })
  const read = failure(400, 'FILE_READ')
  // 하나면 맞춘다.
  assert.deepEqual(rememberCodes({}, bundle({ status: 'ERROR', files: [bad(3, 'bin_latest'), hourly!] }), [{ error: read }]), {
    3: 'FILE_READ',
  })
  // 이미 아는 파일은 건드리지 않고 남은 하나에 맞춘다.
  const both = bundle({ status: 'ERROR', files: [bad(3, 'bin_latest'), bad(4, 'bin_hourly')] })
  assert.deepEqual(rememberCodes({ 3: 'ROW_INVALID' }, both, [{ error: read }]), { 3: 'ROW_INVALID', 4: 'FILE_READ' })
  // 둘 다 모르면 정하지 않는다(지금처럼 보인다).
  assert.deepEqual(rememberCodes({}, both, [{ error: read }]), {})
  // 검사 오류가 아니면 기억하지 않는다.
  assert.deepEqual(rememberCodes({}, both, [{ kind: 'bin_latest', error: failure(409, 'BUNDLE_INCOMPLETE') }]), {})
  // 올리기는 그 종류의 오류 파일에만 맞춘다. 바뀐 앞 파일(REPLACED)은 보지 않는다.
  const replacedToo = bundle({ status: 'ERROR', files: [{ ...bad(3, 'bin_latest'), status: 'REPLACED' }, bad(6, 'bin_latest'), bad(4, 'bin_hourly')] })
  assert.deepEqual(rememberCodes({}, replacedToo, [{ kind: 'bin_latest', error: failure(400, 'SHEET_MISSING') }]), {
    6: 'SHEET_MISSING',
  })
})

test('Q-149: 올리기 답을 받지 못한 뒤 묶음 GET의 error_codes로 단추를 가린다(설계 4.6절)', async () => {
  const [latest, hourly] = bundle().files
  const failedFile = (error_codes: string[]) => ({
    ...latest!,
    file_id: 5,
    original_name: 'bad.xlsx',
    status: 'ERROR' as const,
    preview: null,
    error_count: error_codes.length,
    error_codes,
  })
  for (const [codes, shown] of [
    [['FILE_TYPE'], false], // 파일 하나로 끝나는 오류: 숨김
    [['SHEET_MISSING'], false],
    [['ROW_INVALID'], true], // 줄 오류: 보임
    [['HOUR_INVALID', 'UNKNOWN_BIN'], true],
    [['FILE_CONFLICT'], true],
  ] as const) {
    serve({
      // 올리기 답이 끊김 → 화면은 코드를 모른다. “지금 상태 확인”으로 묶음을 다시 받는다.
      [`${BASE}/bundles/7/files`]: 'cut',
      [`${BASE}/bundles/7`]: { status: 200, body: bundle({ status: 'ERROR', files: [hourly!, failedFile([...codes])] }) },
    })
    const lost = await fails(uploadFile(7, 'bin_latest', 'bin_latest', file()))
    assert.equal(checkCode(lost), undefined)
    const remembered = rememberCodes({}, await fetchBundle(7), [{ kind: 'bin_latest', error: lost }])
    assert.deepEqual(remembered, {}, '답을 받지 못했으니 기억한 코드는 없다')
    const fetched = (await fetchBundle(7)).files.find((item) => item.file_id === 5)!
    assert.deepEqual(fetched.error_codes, codes)
    assert.equal(errorRowsShown(fetched.error_codes, remembered[5]), shown, codes.join(','))
  }
})

test('Q-149: error_codes를 기억한 코드보다 먼저 쓰고, 없을 때(옛 서버)만 기억한 코드를 쓴다', () => {
  // error_codes가 있으면 그것만 본다. 빈 목록이면 오류가 없으니 숨긴다.
  assert.equal(errorRowsShown(['FILE_TYPE'], 'ROW_INVALID'), false)
  assert.equal(errorRowsShown(['PERIOD_MISMATCH'], 'FILE_TYPE'), true)
  assert.equal(errorRowsShown(['PERIOD_INVALID'], undefined), true)
  assert.equal(errorRowsShown([], undefined), false)
  for (const code of MANY_ROW_CODES) assert.equal(errorRowsShown([code], undefined), true, code)
  for (const code of ONE_FILE_CODES) assert.equal(errorRowsShown([code], undefined), false, code)
  // 옛 서버: 기억한 코드로, 그것도 모르면 보인다.
  assert.equal(errorRowsShown(undefined, 'FILE_TYPE'), false)
  assert.equal(errorRowsShown(undefined, 'UNKNOWN_BIN'), true)
  assert.equal(errorRowsShown(undefined, undefined), true)
  assert.equal(errorRowsShown(null, undefined), true)
})

test('Q-177: 데이터 줄이 10,000줄을 넘으면(ROW_LIMIT) 다른 파일 오류처럼 파일 칸에 문구만 보이고 앞 파일도 버린다', async () => {
  const message = '데이터 행은 10,000줄까지입니다'
  const before = bundle()
  const [latest, hourly] = before.files
  const failedFile = { ...latest!, file_id: 5, original_name: 'big.xlsx', status: 'ERROR' as const, preview: null, error_count: 1 }
  serve({
    // 서버는 파일 하나로 끝나는 오류에 field·file_id·error_count를 주지 않을 수 있다.
    [`${BASE}/bundles/7/files`]: { status: 400, body: { code: 'ROW_LIMIT', message } },
    [`${BASE}/bundles/7`]: {
      status: 200,
      body: bundle({ status: 'ERROR', files: [{ ...latest!, status: 'REPLACED' }, hourly!, failedFile] }),
    },
  })
  const error = await fails(uploadFile(7, 'bin_latest', 'bin_latest', file('big.xlsx')))
  assert.deepEqual([error.status, error.code, error.fileId], [400, 'ROW_LIMIT', undefined])
  // 파일 칸 아래에 서버 문구 그대로. 따로 보일 문구는 없다.
  assert.equal(fieldMessage(error, 'file'), message)
  assert.deepEqual(otherMessages(error, ['kind', 'pin', 'file']), [])
  // 파일을 다시 고르게 비우고, 다음 칸의 파일은 계속 올리고, 묶음을 다시 불러온다.
  assert.equal(mustChooseAgain(error), true)
  assert.equal(goesOnAfter(error), true)
  // 같은 종류의 통과한 앞 파일도 버린 것으로 보인다(Q-137). 반영 단추는 꺼진다.
  const gone = droppedFileId(before, 'bin_latest', error)
  assert.equal(gone, 1)
  const base = { canApply: true, slots: [slot(), slot()], applyError: null }
  assert.equal(
    applyBlockReason({ ...base, bundle: shownBundle(before, [gone!]) }),
    '오류가 있는 파일을 고쳐서 다시 올려 주세요',
  )
  // “오류 n건”과 오류 줄 CSV 단추는 숨긴다(Q-149). 다시 불러온 묶음의 오류 파일에도 코드를 맞춘다.
  assert.equal(checkCode(error), 'ROW_LIMIT')
  assert.equal(showsErrorRows('ROW_LIMIT'), false)
  const codes = rememberCodes({}, await fetchBundle(7), [{ kind: 'bin_latest', error }])
  assert.deepEqual(codes, { 5: 'ROW_LIMIT' })
  assert.equal(errorRowsShown(['ROW_LIMIT'], codes[5]), false)
  assert.equal(errorRowsShown(undefined, codes[5]), false)
})

test('Q-192: 이미 반영된 기간을 바꾸는 묶음은 열린 묶음(반영 전)에만 알린다', () => {
  const period = { start: '2026-11-30 00:00:00', end: '2026-12-01 00:00:00' }
  assert.equal(replacesApplied(bundle({ period, period_applied: true })), true)
  assert.equal(replacesApplied(bundle({ period, period_applied: true, status: 'WAITING' })), true)
  // 새 기간이거나, 옛 서버라 값이 없거나, 기간을 아직 모르면 알리지 않는다
  assert.equal(replacesApplied(bundle({ period, period_applied: false })), false)
  assert.equal(replacesApplied(bundle({ period })), false)
  assert.equal(replacesApplied(bundle({ period_applied: true })), false)
  // 반영한 뒤 다시 받으면 true지만 쓰지 않는다
  assert.equal(replacesApplied(bundle({ period, period_applied: true, status: 'APPLIED' })), false)
  assert.equal(replacesApplied(null), false)
  assert.equal(REPLACE_NOTICE, '이미 반영된 기간을 바꿉니다')
  assert.deepEqual(replaceDialogText(period), {
    title: '이미 반영된 기간을 바꿉니다',
    text: '2026-11-30 00:00:00 ~ 2026-12-01 00:00:00 결과를 올린 파일로 바꿉니다. 되돌리려면 앞의 파일을 다시 올려 반영하세요.',
  })
})
