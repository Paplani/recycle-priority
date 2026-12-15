// 오류·디자인 점검 뒤 사용자 결정(2026-12-09 Q-202~214) 가운데 관리자 “결과 관리” 화면의 규칙 시험.
//   Q-202 결과 반영 500의 덧붙임, Q-207 BUNDLE_REPLACED·REPLACED·STALE_UPLOAD 문구,
//   Q-208 KIND_MISMATCH(파일 하나로 끝나는 오류)·FILE_CONFLICT 한 줄·빠진 수거함 알림의 덧붙임, Q-206 결과 줄의 쪽 번호.
// 화면 시험은 tests/errorFix2B1Screen.test.ts. 문구는 확정 문구표(오류·디자인 점검)의 글자 그대로와 견준다.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ApiError, errorFromResponse, fieldMessage, isRowItem, noAnswerError, otherMessages } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { applyBundle, fetchRows, type Bundle } from '../src/api/results.ts'
import { fixedPage, pageBeyond } from '../src/lib/paging.ts'
import {
  applyBlockReason,
  applyFailure,
  bundleGone,
  checkCode,
  closedMessage,
  EMPTY_SLOT,
  errorRowsShown,
  goneMessage,
  mustChooseAgain,
  ONE_FILE_CODES,
  showsErrorRows,
  warningMessages,
} from '../src/lib/results.ts'
import { fails, serve, useFakeApi } from './helpers/fakeApi.ts'

useFakeApi()

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPLACED = '다른 창에서 결과 화면을 열어 이 창의 파일이 버려졌습니다. 다시 올려 주세요'
const STALE = '다른 관리자가 이 기간을 먼저 반영해, 올린 파일은 버렸습니다.'
const KEPT = '지금 반영된 결과는 그대로입니다.'
const SAVE_FAILED = '저장하지 못했습니다. 잠시 후 다시 시도하세요'
const KIND_HOURLY = '고른 결과 종류와 다른 파일입니다(시간대 파일로 보입니다)'
const CONFLICT = '두 파일의 내용이 다릅니다: B001, zone_name (최신 상태 PZ001 / 시간대 PZ002)'
const SLOT_FIELDS = ['kind', 'pin', 'file']

function bundle(part: Partial<Bundle> = {}): Bundle {
  return { id: 7, status: 'READY', period: null, files: [], missing_kinds: [], ...part }
}

test('오류점검 R-1(Q-207): 묶음 GET의 status REPLACED면 “다른 창에서 결과 화면을 열어 …” 문구로 처음부터 다시', () => {
  assert.equal(closedMessage(bundle({ status: 'REPLACED' })), REPLACED)
  assert.equal(MESSAGES.BUNDLE_REPLACED, REPLACED)
  // 로그아웃·취소·나가기·24시간 지남은 CANCELLED 그대로
  assert.equal(closedMessage(bundle({ status: 'CANCELLED' })), '올리던 파일이 없어졌습니다. 다시 올려 주세요')
})

// 올리기(파일을 담은 요청)의 답은 흉내 서버(JSON 본문만 읽음) 대신 답을 바꾸는 함수로 만든다.
const uploadAnswer = (status: number, body: unknown) => errorFromResponse(status, body, true)

test('오류점검 R-1(Q-207): BUNDLE_REPLACED(404)는 BUNDLE_EXPIRED와 같게 칸을 비우고, 문구는 서버 것', () => {
  const error = uploadAnswer(404, { code: 'BUNDLE_REPLACED', message: REPLACED })
  assert.equal(bundleGone(error), true)
  assert.equal(error.message, REPLACED)
  assert.equal(goneMessage(error), REPLACED)
  // 묶음 GET이 404를 주면(서버가 까닭을 주지 않음) 옛 BUNDLE_EXPIRED 문구
  assert.equal(goneMessage(new ApiError(404, 'NOT_FOUND', { message: '대상을 찾을 수 없습니다' })), MESSAGES.BUNDLE_EXPIRED)
  assert.equal(goneMessage(new ApiError(404, 'BUNDLE_EXPIRED', { message: MESSAGES.BUNDLE_EXPIRED })), MESSAGES.BUNDLE_EXPIRED)
})

test('오류점검 R-19(Q-207): 묶음 GET의 status STALE은 새 STALE_UPLOAD 문구', () => {
  assert.equal(MESSAGES.STALE_UPLOAD, STALE)
  assert.equal(closedMessage(bundle({ status: 'STALE' })), STALE)
})

test('Q-207: 화면이 적어 둔 BUNDLE_REPLACED·STALE_UPLOAD·BUNDLE_EXPIRED 글이 서버 문구와 같다', () => {
  const file = join(root, '../backend/app/core/error_codes.py')
  if (!existsSync(file)) return
  const text = readFileSync(file, 'utf-8')
  const serverMessage = (code: string) => new RegExp(`"${code}": ErrorSpec\\(\\s*\\d+,\\s*"([^"]+)"`).exec(text)?.[1]
  assert.equal(serverMessage('BUNDLE_REPLACED'), MESSAGES.BUNDLE_REPLACED)
  assert.equal(serverMessage('STALE_UPLOAD'), MESSAGES.STALE_UPLOAD)
  assert.equal(serverMessage('BUNDLE_EXPIRED'), MESSAGES.BUNDLE_EXPIRED)
})

test('오류점검 R-20(Q-202): 결과 반영 500이면 저장 실패 문구 뒤에 “지금 반영된 결과는 그대로입니다.”, 문의 번호는 그대로', async () => {
  serve({
    'POST /api/admin/results/bundles/7/apply': {
      status: 500,
      body: { code: 'INTERNAL_ERROR', message: SAVE_FAILED, trace_id: 'abc123' },
    },
  })
  const raw = await fails(applyBundle(7))
  const error = applyFailure(raw)
  // 앞 문구 끝에 마침표를 넣고 빈칸 하나(메인 결정)
  assert.equal(error.message, `${SAVE_FAILED}. ${KEPT}`)
  assert.equal(error.message, '저장하지 못했습니다. 잠시 후 다시 시도하세요. 지금 반영된 결과는 그대로입니다.')
  assert.equal(error.traceId, 'abc123')
  assert.equal(error.status, 500)
  // 다른 오류는 그대로(400·409·답 못 받음)
  for (const other of [
    new ApiError(400, 'ROW_INVALID', { message: '3행 bin_id: 이유' }),
    new ApiError(409, 'BUNDLE_INCOMPLETE', { message: '두 파일이 모두 필요합니다' }),
    noAnswerError(true),
  ]) {
    assert.equal(applyFailure(other), other)
  }
  // 500은 반영 단추를 끄지 않는다(머묾, 다시 누를 수 있음)
  const ready = bundle({
    files: (['bin_latest', 'bin_hourly'] as const).map((kind, at) => ({
      file_id: at + 1,
      kind,
      pin: kind,
      original_name: `${kind}.xlsx`,
      uploaded_at: '2026-12-03 10:00:00',
      status: 'CHECKED' as const,
      row_count: 1,
      preview: [],
      warnings: null,
      error_count: 0,
    })),
  })
  assert.equal(applyBlockReason({ canApply: true, bundle: ready, slots: [EMPTY_SLOT, EMPTY_SLOT], applyError: error }), null)
})

test('오류점검 R-14(Q-208): KIND_MISMATCH는 파일 하나로 끝나는 오류: 파일 칸에 서버 문구, 오류 n건·CSV 없음, 파일을 다시 고름', () => {
  const error = uploadAnswer(400, { code: 'KIND_MISMATCH', message: KIND_HOURLY })
  assert.ok((ONE_FILE_CODES as readonly string[]).includes('KIND_MISMATCH'))
  assert.equal(checkCode(error), 'KIND_MISMATCH')
  assert.equal(showsErrorRows('KIND_MISMATCH'), false)
  assert.equal(errorRowsShown(['KIND_MISMATCH'], undefined), false)
  assert.equal(fieldMessage(error, 'file'), KIND_HOURLY)
  // 파일 칸 아래에 보이므로 따로 보일 문구는 없다
  assert.deepEqual(otherMessages(error, SLOT_FIELDS), [])
  assert.equal(mustChooseAgain(error), true)
})

test('오류점검 R-43(Q-208): FILE_CONFLICT 한 건도 줄 오류 표의 한 줄, 위쪽 문구는 한 번만', () => {
  const line = { field: 'zone_name', message: CONFLICT, bin_id: 'B001', latest_value: 'PZ001', hourly_value: 'PZ002' }
  const body = { code: 'FILE_CONFLICT', message: CONFLICT, field: 'zone_name', errors: [line], error_count: 1, file_id: 9 }
  const error = uploadAnswer(400, body)
  assert.deepEqual([error.errors, error.errorCount, error.fileId], [[line], 1, 9])
  assert.equal(isRowItem(error.errors![0]!), true)
  assert.equal(isRowItem({ field: 'name', message: '이름을 쓰세요' }), false)
  assert.equal(isRowItem({ row: 3, field: 'bin_id', message: '이유' }), true)
  // 입력 칸의 오류로 보지 않는다: 위쪽 문구가 한 번만 나오고, 줄은 표에만
  assert.deepEqual(otherMessages(error, SLOT_FIELDS), [CONFLICT])
  const two = new ApiError(400, 'FILE_CONFLICT', {
    message: CONFLICT,
    field: 'zone_name',
    errors: [line, { ...line, bin_id: 'B002', message: CONFLICT.replace('B001', 'B002') }],
    error_count: 2,
  })
  assert.deepEqual(otherMessages(two, SLOT_FIELDS), [CONFLICT])
  assert.equal(errorRowsShown(['FILE_CONFLICT'], undefined), true)
})

test('오류점검 R-45(Q-208): 빠진 수거함 알림 뒤에 “빠진 수거함은 대시보드와 목록에 보이지 않습니다.”', () => {
  assert.deepEqual(warningMessages({ missing_bins: ['B007'] }), [
    '빠진 수거함: B007 빠진 수거함은 대시보드와 목록에 보이지 않습니다.',
  ])
  // 빠진 시간대 줄에는 붙이지 않는다
  assert.deepEqual(warningMessages({ missing_hour_rows: 3 }), ['빠진 시간대 줄: 3'])
})

test('Q-212: 파일을 고르지 않았을 때의 글', () => {
  assert.equal(MESSAGES.NO_FILE_CHOSEN, '고른 파일 없음')
})

test('오류점검 R-34·R-35(Q-206): 결과 줄의 쪽 번호가 틀리면 보내지 않고(1쪽), 너무 크면 마지막 쪽을 안다', async () => {
  assert.equal(fixedPage('abc'), '')
  assert.equal(fixedPage('0'), '')
  assert.equal(fixedPage('1'), '')
  assert.equal(fixedPage('3'), '3')
  assert.equal(pageBeyond('9', { total: 45, size: 20 }), 3)
  assert.equal(pageBeyond('2', { total: 45, size: 20 }), null)
  // 빈 쪽 번호는 서버에 보내지 않는다(서버가 1쪽으로 답함)
  serve({ 'GET /api/admin/results/rows/latest': { status: 200, body: { items: [], total: 0, page: 1, size: 20 } } })
  await fetchRows('bin_latest', { period_start: '', zone_id: '', bin_id: '', page: fixedPage('abc') })
})
