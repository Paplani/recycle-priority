// 오류·디자인 점검 뒤 사용자 결정(2026-12-09) 화면 B3의 규칙: 관리자 “회원 관리”와 “권한·메뉴 관리”.
//   Q-204 회원 상세 새 비밀번호 칸을 입력 오류로 비웠을 때만 안내, Q-205 R-30 지운 회원 404는 서버 문구 그대로,
//   Q-210 R-31 확인창의 이름 뒤 아이디, R-32 메뉴 탭 칸별 문구, R-33 메뉴 탭 칸 이름.
// 화면 시험은 tests/errorFix2B3Screen.test.ts. 문구는 확정 문구표의 글자 그대로와 견준다.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, fieldMessage, otherMessages } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import { changeRole, deleteMember, issuePassword, setMemberActive, updateMember } from '../src/api/members.ts'
import { saveMenus } from '../src/api/permissions.ts'
import { ROLE_NAMES } from '../src/lib/labels.ts'
import { goesBackToList, memberWho, notFoundNotice, offConfirmText, roleConfirmTitle } from '../src/lib/members.ts'
import { clearedByInputError, clearsPassword } from '../src/lib/password.ts'
import { menuFieldLabel, menuFieldName, menuRows, menuSaveBody } from '../src/lib/permissions.ts'
import { fails, serve, useFakeApi } from './helpers/fakeApi.ts'

useFakeApi()

const DELETED = '삭제된 회원입니다. 목록을 다시 불러옵니다.'
const NO_TARGET = '대상을 찾을 수 없습니다. 목록을 다시 불러옵니다'

test('Q-210 R-31: 확인창은 “(표시 이름)((아이디))”. 문구표의 예 그대로', () => {
  assert.equal(memberWho('최고관리자', 'qa_super'), '최고관리자(qa_super)')
  // 문구표 예: “최고관리자(qa_super)의 역할을 관리자로 바꿀까요?”
  assert.equal(roleConfirmTitle('최고관리자', 'qa_super', '관리자'), '최고관리자(qa_super)의 역할을 관리자로 바꿀까요?')
  assert.equal(
    roleConfirmTitle('김일반', 'gen01', ROLE_NAMES.MIDDLE),
    '김일반(gen01)의 역할을 중간관리자로 바꿀까요?',
  )
  assert.equal(offConfirmText('김일반', 'gen01').title, '김일반(gen01) 계정을 끌까요?')
  assert.equal(offConfirmText('김일반', 'gen01').text, '끄면 이 회원은 로그인할 수 없습니다.')
})

test('Q-205 R-30: 지운 회원을 저장하면 404의 서버 문구 그대로 목록 위 알림. 다섯 가지 저장 모두 목록으로', async () => {
  const gone = { status: 404, body: { code: 'NOT_FOUND', message: DELETED } }
  serve({
    'PATCH /api/admin/members/7': gone,
    'POST /api/admin/members/7/password': gone,
    'POST /api/admin/members/7/status': gone,
    'DELETE /api/admin/members/7': gone,
    'PUT /api/admin/members/7/role': gone,
  })
  const errors = [
    await fails(updateMember(7, { display_name: '가', email: 'a@b.kr', phone: '' })),
    await fails(issuePassword(7, { new_password: 'a'.repeat(12), new_password_confirm: 'a'.repeat(12) })),
    await fails(setMemberActive(7, false)),
    await fails(deleteMember(7)),
    await fails(changeRole(7, 'USER')),
  ]
  for (const error of errors) {
    assert.equal(error.status, 404)
    assert.equal(goesBackToList(error), true)
    assert.equal(notFoundNotice(error), DELETED)
  }
})

test('Q-205 R-30: 없는 회원 id는 서버의 옛 문구 그대로. 서버 문구가 비면 같은 옛 문구', () => {
  assert.equal(notFoundNotice(new ApiError(404, 'NOT_FOUND', { message: NO_TARGET })), NO_TARGET)
  assert.equal(notFoundNotice(new ApiError(404, 'NOT_FOUND', { message: '  ' })), NO_TARGET)
  assert.equal(MESSAGES.NOT_FOUND_RELOAD, NO_TARGET)
})

test('Q-204: 새 비밀번호 칸은 서버가 답한 실패면 비우고, 안내는 400·409로 비웠을 때만(500·403·답 못 받음은 안 보임)', () => {
  const at = (status: number, code = 'X') => new ApiError(status, code, { message: '?' })
  assert.equal(clearedByInputError(at(400, 'VALIDATION_ERROR'), clearsPassword.issue), true)
  assert.equal(clearedByInputError(at(409, 'CONFLICT'), clearsPassword.issue), true)
  assert.equal(clearedByInputError(at(500, 'INTERNAL_ERROR'), clearsPassword.issue), false)
  assert.equal(clearsPassword.issue(at(500)), true, '500도 칸은 비움(지금대로)')
  assert.equal(clearedByInputError(at(403, 'FORBIDDEN'), clearsPassword.issue), false)
  assert.equal(clearedByInputError(at(0, 'RESULT_UNKNOWN'), clearsPassword.issue), false)
  assert.equal(clearsPassword.issue(at(0)), false, '답을 못 받으면 칸을 남김')
  assert.equal(clearedByInputError(null, clearsPassword.issue), false)
  assert.equal(MESSAGES.PASSWORD_AGAIN, '비밀번호를 다시 입력해 주세요')
})

test('Q-210 R-32: 메뉴 탭 400의 칸마다 문구가 그 칸으로 가고 위에 따로 보일 것이 없다', async () => {
  const rows = menuRows([
    { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', sort_order: 1, is_active: true, is_fixed: false, in_nav: true },
    { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', sort_order: 2, is_active: true, is_fixed: false, in_nav: true },
    { code: 'PERMISSIONS', name: '권한·메뉴 관리', path: '/admin/permissions', area: 'ADMIN', sort_order: 7, is_active: true, is_fixed: true, in_nav: true },
  ])
  rows[0] = { ...rows[0], name: '', sortOrder: '첫째' }
  rows[1] = { ...rows[1], sortOrder: '10000' }
  serve({
    'PUT /api/admin/menus': {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: '이름을 쓰세요',
        field: '0.name',
        errors: [
          { field: '0.name', message: '이름을 쓰세요' },
          { field: '0.sort_order', message: '순서는 숫자로 쓰세요' },
          { field: '1.sort_order', message: '순서는 0~9999 사이로 쓰세요' },
        ],
      },
    },
  })
  const error = await fails(saveMenus(menuSaveBody(rows)))
  const at = (index: number, part: 'name' | 'sort_order') =>
    menuFieldName(index, part).map((name) => fieldMessage(error, name)).find((one) => one !== undefined)
  assert.equal(at(0, 'name'), '이름을 쓰세요')
  assert.equal(at(0, 'sort_order'), '순서는 숫자로 쓰세요')
  assert.equal(at(1, 'sort_order'), '순서는 0~9999 사이로 쓰세요')
  assert.equal(at(1, 'name'), undefined)
  assert.equal(at(2, 'sort_order'), undefined)
  const shown = rows.flatMap((_, index) => [...menuFieldName(index, 'name'), ...menuFieldName(index, 'sort_order')])
  assert.deepEqual(otherMessages(error, shown), [])
})

test('Q-210 R-32: 화면은 순서를 미리 거르지 않는다. 정수 모양은 숫자로, 그 밖은 글 그대로 보내 서버가 칸마다 고른다', () => {
  const row = { code: 'DASHBOARD' as const, name: '대시보드', isActive: true }
  const sent = (sortOrder: string) => menuSaveBody([{ ...row, sortOrder }])[0].sort_order
  assert.equal(sent('1.5'), '1.5')
  assert.equal(sent('첫째'), '첫째')
  assert.equal(sent(''), '')
  assert.equal(sent('-1'), -1)
  assert.equal(sent('10000'), 10000)
  assert.equal(sent(' 3 '), 3)
})

test('Q-210 R-33: 메뉴 탭 칸 이름의 앞부분은 메뉴 이름(“대시보드 이름”). 이름이 비면 메뉴 코드', () => {
  assert.equal(`${menuFieldLabel('대시보드', 'DASHBOARD')} 이름`, '대시보드 이름')
  assert.equal(`${menuFieldLabel('대시보드', 'DASHBOARD')} 켜짐`, '대시보드 켜짐')
  assert.equal(menuFieldLabel(' 현황판 ', 'DASHBOARD'), '현황판')
  assert.equal(menuFieldLabel('  ', 'DASHBOARD'), 'DASHBOARD')
})
