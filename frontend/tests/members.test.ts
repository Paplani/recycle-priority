// 3단계 회원 관리와 권한·메뉴 관리. 흉내 답은 서버의 응답 모양(backend/app/schemas/admin.py)과 같게 둔다.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { clearCsrfToken, setLoginRequiredHandler } from '../src/api/client.ts'
import { ApiError, fieldMessage, otherMessages } from '../src/api/errors.ts'
import { MESSAGES } from '../src/api/messages.ts'
import {
  changeRole,
  createMember,
  deleteMember,
  fetchMember,
  fetchMemberLogs,
  fetchMembers,
  issuePassword,
  setMemberActive,
  updateMember,
} from '../src/api/members.ts'
import {
  createDelegation,
  fetchDelegations,
  fetchPermissionLogs,
  fetchPermissions,
  revokeDelegation,
  saveMenus,
  savePermissions,
  type AdminMenu,
  type Delegation,
  type Grantee,
  type PermissionLog,
  type PermissionTable,
} from '../src/api/permissions.ts'
import { STATUS_NAMES } from '../src/lib/labels.ts'
import {
  activeButtonText,
  offConfirmText,
  roleConfirmTitle,
  canBeChanged,
  CHANGEABLE_ROLES,
  goesBackToList,
  listToReturn,
  memberButtons,
  MEMBER_LOG_ACTION_NAMES,
  memberLogActionText,
  memberLogActorText,
  memberLogFieldsText,
  memberLogPage,
  memberLogPagePath,
  memberPagePath,
  membersPath,
  membersQuery,
  readMemberFilter,
  searchMemberFilter,
  STATUS_OPTIONS,
  visibleRoles,
} from '../src/lib/members.ts'
import { clearsPassword } from '../src/lib/password.ts'
import {
  cellKey,
  changeTypeText,
  delegationBody,
  delegationCandidates,
  delegationChoices,
  delegationTargets,
  logActorText,
  logsQuery,
  logTargetText,
  logValueText,
  menuFieldName,
  menuRows,
  menuSaveBody,
  NO_CELL,
  permissionChanges,
  permissionGrid,
  permissionsPath,
  readPermissionsFilter,
  rolesInTable,
  showsRevoke,
  shownRole,
  ACCESS_OFF_NOTE,
} from '../src/lib/permissions.ts'

type Answer = { status: number; body?: unknown } | 'cut'
interface Call {
  method: string
  path: string
  body: unknown
  csrf: string | null
}
let calls: Call[] = []
let sentToLogin = 0
const realFetch = globalThis.fetch

/** 흉내 서버. 열쇠는 `방법 주소`(물음표 뒤까지). CSRF 토큰은 늘 준다. */
function serve(answers: Record<string, Answer>) {
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const path = decodeURIComponent(url.pathname + url.search).replaceAll('+', ' ')
    const method = init.method ?? 'GET'
    if (url.pathname === '/api/auth/csrf') return new Response(JSON.stringify({ csrf_token: 't1' }), { status: 200 })
    const headers = new Headers(init.headers)
    calls.push({
      method,
      path,
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
      csrf: headers.get('X-CSRF-Token'),
    })
    const answer = answers[`${method} ${path}`] ?? 'cut'
    if (answer === 'cut') throw new TypeError('Failed to fetch')
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status })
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
})

const forbidden: Answer = { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } }
const notFound: Answer = { status: 404, body: { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다' } }
const lastSuper: Answer = {
  status: 409,
  body: { code: 'LAST_SUPER_ADMIN', message: '최고관리자는 한 명 이상 있어야 합니다' },
}

const member = {
  id: 7,
  login_id: 'user_7',
  display_name: '회원칠',
  email: 'u7@example.com',
  phone: null,
  role: 'USER',
  status: 'ACTIVE',
  join_route: 'SELF',
  created_at: '2026-12-01 09:00:00',
}

/** 상세는 목록의 칸에 아래 다섯 칸이 더해진다(서버 MemberOut). */
const detail = {
  ...member,
  updated_at: '2026-12-02 10:00:00',
  deleted_at: null,
  can_update: true,
  can_change_status: true,
  can_change_role: false,
}

/** 삭제한 회원: 이름은 서버가 “삭제한 회원”으로, 이메일·휴대전화는 비움(설계 2절) */
const deleted = {
  ...member,
  id: 8,
  login_id: 'gone_8',
  display_name: '삭제한 회원',
  email: null,
  status: 'DELETED',
}

// ── 회원 목록 ──

test('회원 목록의 조건은 주소에 남고, 서버에는 설계 4.5절의 이름(q, role, status, page)으로 보낸다', async () => {
  const filter = readMemberFilter(new URLSearchParams('q=kim&role=USER&status=INACTIVE&page=2'))
  assert.equal(membersPath(filter), '/admin/members?q=kim&role=USER&status=INACTIVE&page=2')
  assert.equal(membersPath(readMemberFilter(new URLSearchParams(''))), '/admin/members')
  assert.equal(memberPagePath(filter, 1), '/admin/members?q=kim&role=USER&status=INACTIVE')
  // 조회 단추는 처음 쪽부터
  assert.equal(membersPath(searchMemberFilter(filter)), '/admin/members?q=kim&role=USER&status=INACTIVE')

  serve({
    'GET /api/admin/members?q=kim&role=USER&status=INACTIVE&page=2': {
      status: 200,
      body: { items: [member], total: 21, page: 2, size: 20 },
    },
    'GET /api/admin/members': { status: 200, body: { items: [], total: 0, page: 1, size: 20 } },
  })
  const page = await fetchMembers(membersQuery(filter))
  assert.equal(page.items[0].login_id, 'user_7')
  const empty = await fetchMembers(membersQuery(readMemberFilter(new URLSearchParams(''))))
  assert.equal(empty.total, 0)
})

test('역할 거르기는 자기보다 낮은 역할만, 최고관리자는 모두 고른다(Q-22)', () => {
  assert.deepEqual(visibleRoles('SUPER'), ['SUPER', 'MIDDLE', 'GENERAL', 'USER'])
  assert.deepEqual(visibleRoles('MIDDLE'), ['GENERAL', 'USER'])
  assert.deepEqual(visibleRoles('GENERAL'), ['USER'])
  assert.deepEqual(CHANGEABLE_ROLES, ['MIDDLE', 'GENERAL', 'USER'])
})

test('잘못된 조회 조건(400)은 칸 아래에 보인다', async () => {
  serve({
    'GET /api/admin/members?page=0': {
      status: 400,
      body: { code: 'INVALID_FILTER', message: '조회 조건을 확인해 주세요: page', field: 'page' },
    },
  })
  const error = await fails(fetchMembers({ page: '0' }))
  assert.equal(fieldMessage(error, 'page'), '조회 조건을 확인해 주세요: page')
  // 화면에 page 칸이 없으므로 위에 따로 보인다.
  assert.deepEqual(otherMessages(error, ['q', 'role', 'status']), ['조회 조건을 확인해 주세요: page'])
})

// ── 회원 상세 ──

test('볼 수 없는 역할의 회원(403)과 없는 회원(404)은 로그인을 유지한 채 문구를 보인다', async () => {
  serve({
    'GET /api/admin/members/1': forbidden,
    'GET /api/admin/members/99': notFound,
    'GET /api/admin/members/7': { status: 200, body: detail },
  })
  const shown = await fetchMember('7')
  assert.equal(shown.updated_at, '2026-12-02 10:00:00')
  assert.equal(shown.can_change_role, false)
  assert.equal((await fails(fetchMember('1'))).message, MESSAGES.FORBIDDEN)
  assert.equal((await fails(fetchMember('99'))).code, 'NOT_FOUND')
  assert.equal(sentToLogin, 0)
})

test('정보 고치기는 세 칸을 PATCH로 보낸다. 이메일이 겹치면 이메일 칸 아래, 남의 범위면 문구만', async () => {
  serve({
    'PATCH /api/admin/members/7': {
      status: 409,
      body: { code: 'DUPLICATE_EMAIL', message: '이미 쓰는 이메일입니다' },
    },
    'PATCH /api/admin/members/8': forbidden,
  })
  const form = { display_name: '새 이름', email: 'dup@example.com', phone: '' }
  const duplicate = await fails(updateMember(7, form))
  assert.deepEqual(calls[0], { method: 'PATCH', path: '/api/admin/members/7', body: form, csrf: 't1' })
  assert.equal(fieldMessage(duplicate, 'email'), '이미 쓰는 이메일입니다')
  assert.deepEqual(otherMessages(duplicate, ['display_name', 'email', 'phone']), [])

  const denied = await fails(updateMember(8, form))
  assert.deepEqual(otherMessages(denied, ['display_name', 'email', 'phone']), ['권한이 없습니다'])
  assert.equal(sentToLogin, 0)
})

test('새 비밀번호: 두 칸을 보내고, 서버가 답한 실패면 비우고(그 밖의 403은 남김) 답을 못 받았으면 남긴다', async () => {
  serve({
    'POST /api/admin/members/7/password': {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: '비밀번호는 12~128자로 입력하세요',
        field: 'new_password',
        errors: [
          { field: 'new_password', message: '비밀번호는 12~128자로 입력하세요' },
          { field: 'new_password_confirm', message: '확인값이 다릅니다' },
        ],
      },
    },
    'POST /api/admin/members/8/password': { status: 204 },
    'POST /api/admin/members/9/password': 'cut',
  })
  const body = { new_password: 'short', new_password_confirm: 'other' }
  const invalid = await fails(issuePassword(7, body))
  assert.deepEqual(calls[0].body, body)
  assert.equal(fieldMessage(invalid, 'new_password'), MESSAGES.PASSWORD_LENGTH)
  assert.equal(fieldMessage(invalid, 'new_password_confirm'), '확인값이 다릅니다')
  assert.equal(clearsPassword.issue(invalid), true)

  await issuePassword(8, { new_password: '새비밀번호는열두자이상', new_password_confirm: '새비밀번호는열두자이상' })

  const unknown = await fails(issuePassword(9, body))
  assert.equal(unknown.code, 'RESULT_UNKNOWN')
  assert.equal(clearsPassword.issue(unknown), false)
  for (const status of [404, 500]) {
    assert.equal(clearsPassword.issue(new ApiError(status, 'X', { message: 'x' })), true)
  }
  // 그 밖의 403은 쓴 글을 지우지 않는다(설계 5.2절 오류 표 “그 밖의 403”, 재E2-11)
  assert.equal(clearsPassword.issue(new ApiError(403, 'FORBIDDEN', { message: 'x' })), false)
})

test('켜고 끄기·삭제·역할 바꾸기의 주소와 보내는 것', async () => {
  serve({
    'POST /api/admin/members/7/status': { status: 200, body: { ...detail, status: 'INACTIVE' } },
    'DELETE /api/admin/members/7': { status: 204 },
    'PUT /api/admin/members/7/role': { status: 200, body: { ...detail, role: 'GENERAL' } },
  })
  await setMemberActive(7, false)
  await deleteMember(7)
  await changeRole(7, 'GENERAL')
  assert.deepEqual(
    calls.map(({ method, path, body, csrf }) => [method, path, body, csrf]),
    [
      ['POST', '/api/admin/members/7/status', { active: false }, 't1'],
      ['DELETE', '/api/admin/members/7', undefined, 't1'],
      ['PUT', '/api/admin/members/7/role', { role: 'GENERAL' }, 't1'],
    ],
  )
  assert.equal(activeButtonText('ACTIVE'), '계정 끄기')
  assert.equal(activeButtonText('INACTIVE'), '계정 켜기')
})

test('S-11: 마지막 최고관리자는 409 문구, 다른 최고관리자를 끄려 하면 403 문구. 로그인은 유지', async () => {
  serve({ 'POST /api/admin/members/1/status': lastSuper, 'POST /api/admin/members/2/status': forbidden })
  const last = await fails(setMemberActive(1, false))
  assert.equal(last.status, 409)
  assert.deepEqual(otherMessages(last, []), ['최고관리자는 한 명 이상 있어야 합니다'])
  const other = await fails(setMemberActive(2, false))
  assert.deepEqual(otherMessages(other, []), ['권한이 없습니다'])
  assert.equal(goesBackToList(last), false)
  assert.equal(sentToLogin, 0)
})

test('지운 회원을 바꾸려 해 404면 목록으로 돌아가 다시 불러온다(Q-107). 목록에서 왔으면 그 조건 그대로', async () => {
  serve({ 'DELETE /api/admin/members/7': notFound })
  const gone = await fails(deleteMember(7))
  assert.equal(goesBackToList(gone), true)
  assert.equal(MESSAGES.NOT_FOUND_RELOAD, '대상을 찾을 수 없습니다. 목록을 다시 불러옵니다')
  assert.equal(listToReturn({ fromList: true, list: '/admin/members?status=ACTIVE&page=2' }), '/admin/members?status=ACTIVE&page=2')
  assert.equal(listToReturn(null), '/admin/members')
  assert.equal(listToReturn({ fromList: true, list: 'https://other.example' }), '/admin/members')
  // 삭제한 회원에게는 바꾸는 단추를 보이지 않는다.
  assert.equal(canBeChanged('DELETED'), false)
  assert.equal(canBeChanged('INACTIVE'), true)
})

test('오류점검 R-3: 상세 단추는 메뉴 기능과 서버의 can_update·can_change_status·can_change_role을 함께 봄', () => {
  const all = () => true
  const open = { status: 'ACTIVE', can_update: true, can_change_status: true, can_change_role: true } as const
  assert.deepEqual(memberButtons(open, all, true), { edit: true, status: true, role: true })
  // 서버가 최고관리자 대상에게 주는 값(모두 false): 고치기·새 비밀번호·끄기·삭제·역할 바꾸기를 모두 숨김
  const superTarget = { status: 'ACTIVE', can_update: false, can_change_status: false, can_change_role: false } as const
  assert.deepEqual(memberButtons(superTarget, all, true), { edit: false, status: false, role: false })
  // 값마다 따로
  assert.deepEqual(memberButtons({ ...open, can_update: false }, all, true), { edit: false, status: true, role: true })
  assert.deepEqual(memberButtons({ ...open, can_change_status: false }, all, true), { edit: true, status: false, role: true })
  assert.deepEqual(memberButtons({ ...open, can_change_role: false }, all, true), { edit: true, status: true, role: false })
  // 메뉴 기능 검사는 그대로: 서버 값이 true여도 기능이 없으면 숨김, 역할 바꾸기는 최고관리자만
  assert.deepEqual(memberButtons(open, (action) => action === 'UPDATE', false), { edit: true, status: false, role: false })
  assert.deepEqual(memberButtons(open, () => false, true), { edit: false, status: false, role: true })
  // 삭제한 회원은 모두 숨김
  assert.deepEqual(memberButtons({ ...open, status: 'DELETED' }, all, true), { edit: false, status: false, role: false })
})

// ── 회원 등록 ──

test('등록은 가입과 같은 칸을 보낸다. 휴대전화가 비면 빼고, 아이디가 겹치면 아이디 칸 아래에', async () => {
  serve({
    'POST /api/admin/members': {
      status: 409,
      body: { code: 'DUPLICATE_LOGIN_ID', message: '이미 쓰는 아이디입니다' },
    },
  })
  const form = {
    login_id: 'new_user',
    display_name: '새 회원',
    email: 'n@example.com',
    phone: ' ',
    password: '열두자이상인비밀번호',
    password_confirm: '열두자이상인비밀번호',
  }
  const error = await fails(createMember(form))
  const { phone: _phone, ...withoutPhone } = form
  assert.deepEqual(calls[0].body, withoutPhone)
  assert.equal(calls[0].csrf, 't1')
  assert.equal(fieldMessage(error, 'login_id'), '이미 쓰는 아이디입니다')
  assert.equal(clearsPassword.signup(error), true)
})

// ── 권한 ──

const table: PermissionTable = {
  roles: ['SUPER', 'MIDDLE', 'GENERAL', 'USER'],
  actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS'],
  menus: [
    { code: 'MEMBERS', name: '회원 관리' },
    { code: 'INSPECTIONS', name: '점검 요청·내 점검 요청' },
  ],
  cells: [
    { role: 'SUPER', menu: 'MEMBERS', action: 'ACCESS', granted: true, can_change: false },
    { role: 'MIDDLE', menu: 'MEMBERS', action: 'ACCESS', granted: false, can_change: true },
    { role: 'MIDDLE', menu: 'MEMBERS', action: 'READ', granted: false, can_change: true },
    { role: 'GENERAL', menu: 'MEMBERS', action: 'ACCESS', granted: false, can_change: true },
    { role: 'USER', menu: 'INSPECTIONS', action: 'CREATE', granted: true, can_change: false },
  ],
}

test('권한 표: 줄이 없는 칸은 “–”, 바꿀 수 없는 칸은 표시, 바꾼 칸만 한 번에 보낸다', async () => {
  const draft = {
    [cellKey('MIDDLE', 'MEMBERS', 'ACCESS')]: true,
    [cellKey('MIDDLE', 'MEMBERS', 'READ')]: false, // 처음과 같으면 보내지 않음
    [cellKey('GENERAL', 'MEMBERS', 'ACCESS')]: true,
  }
  const rows = permissionGrid(table, 'MIDDLE', draft)
  assert.equal(NO_CELL, '–')
  assert.deepEqual(rows[0].cells[0], {
    kind: 'cell',
    key: 'MIDDLE|MEMBERS|ACCESS',
    granted: true,
    canChange: true,
    changed: true,
  })
  assert.equal(rows[0].cells[2].kind, 'none') // 등록은 줄이 없음
  assert.ok(rows[1].cells.every((cell) => cell.kind === 'none')) // 중간관리자의 점검 요청
  const superRow = permissionGrid(table, 'SUPER', {})[0].cells[0]
  assert.equal(superRow.kind === 'cell' && superRow.canChange, false)

  const changes = permissionChanges(table, draft)
  assert.deepEqual(changes, [
    { role: 'MIDDLE', menu: 'MEMBERS', action: 'ACCESS', granted: true },
    { role: 'GENERAL', menu: 'MEMBERS', action: 'ACCESS', granted: true },
  ])

  serve({ 'PUT /api/admin/permissions': forbidden, 'GET /api/admin/permissions': { status: 200, body: table } })
  assert.deepEqual((await fetchPermissions()).cells.length, 5)
  const denied = await fails(savePermissions(changes))
  assert.deepEqual(calls[1].body, { changes })
  assert.deepEqual(otherMessages(denied, []), ['권한이 없습니다'])
  assert.equal(sentToLogin, 0)
})

test('권한 탭의 역할: 주소의 역할, 없으면 바꿀 수 있는 첫 역할', () => {
  assert.deepEqual(rolesInTable(table), ['SUPER', 'MIDDLE', 'GENERAL', 'USER'])
  assert.equal(shownRole(table, 'GENERAL'), 'GENERAL')
  assert.equal(shownRole(table, ''), 'MIDDLE')
  assert.equal(shownRole(table, 'NOBODY'), 'MIDDLE')
  assert.equal(shownRole({ roles: [], actions: [], menus: [], cells: [] }, ''), undefined)
})

// ── 위임 ──

test('위임: 대상 역할은 받는 사람보다 낮은 역할, 메뉴·기능은 그 역할의 권한 표 칸 + 회원 관리·수정·상태 변경(설계 3.2절)', async () => {
  assert.deepEqual(delegationTargets('MIDDLE'), ['GENERAL', 'USER'])
  assert.deepEqual(delegationTargets('GENERAL'), ['USER'])
  assert.deepEqual(delegationTargets(undefined), [])
  assert.deepEqual(delegationChoices(table, 'GENERAL'), [
    { menu: 'MEMBERS', name: '회원 관리', actions: ['ACCESS', 'UPDATE', 'STATUS'] },
  ])
  // 사용자 역할은 권한 표에 회원 관리 칸이 없어도 회원 관리·수정과 상태 변경을 고른다(3단계 qa 실패).
  assert.deepEqual(delegationChoices(table, 'USER'), [
    { menu: 'MEMBERS', name: '회원 관리', actions: ['UPDATE', 'STATUS'] },
    { menu: 'INSPECTIONS', name: '점검 요청·내 점검 요청', actions: ['CREATE'] },
  ])
  assert.deepEqual(delegationChoices(undefined, 'USER'), [])
  assert.deepEqual(delegationChoices(table, ''), [])
  // 권한 표의 메뉴 목록에 회원 관리가 없어도 끝에 붙인다.
  const noMembers = { ...table, menus: [table.menus[1]] }
  assert.deepEqual(delegationChoices(noMembers, 'USER'), [
    { menu: 'INSPECTIONS', name: '점검 요청·내 점검 요청', actions: ['CREATE'] },
    { menu: 'MEMBERS', name: '회원 관리', actions: ['UPDATE', 'STATUS'] },
  ])

  // 저장 본문: 고를 수 있는 짝만 보낸다.
  const general: Grantee = { id: 12, login_id: 'general1', display_name: '일반관리자', role: 'GENERAL' }
  const update = delegationBody(general, table, { role: 'USER', menu: 'MEMBERS', action: 'UPDATE' })
  assert.deepEqual(update, { grantee_id: 12, target_role: 'USER', menu: 'MEMBERS', action: 'UPDATE' })
  assert.deepEqual(delegationBody(general, table, { role: 'USER', menu: 'MEMBERS', action: 'STATUS' }), {
    grantee_id: 12,
    target_role: 'USER',
    menu: 'MEMBERS',
    action: 'STATUS',
  })
  assert.equal(delegationBody(general, table, { role: 'USER', menu: 'MEMBERS', action: 'ACCESS' }), null) // 표에 없는 칸
  assert.equal(delegationBody(general, table, { role: 'GENERAL', menu: 'MEMBERS', action: 'UPDATE' }), null) // 받는 사람과 같은 역할
  assert.equal(delegationBody(undefined, table, { role: 'USER', menu: 'MEMBERS', action: 'UPDATE' }), null)
  assert.equal(delegationBody(general, table, { role: 'USER', menu: 'MEMBERS', action: '' }), null)
  serve({ 'POST /api/admin/delegations': { status: 201, body: delegation } })
  assert.ok(update)
  await createDelegation(update)
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].path, '/api/admin/delegations')
  assert.deepEqual(calls[0].body, { grantee_id: 12, target_role: 'USER', menu: 'MEMBERS', action: 'UPDATE' })
  calls = []

  serve({
    'POST /api/admin/delegations': forbidden,
    'DELETE /api/admin/delegations/3': notFound,
  })
  const body = { grantee_id: 12, target_role: 'USER' as const, menu: 'MEMBERS' as const, action: 'UPDATE' as const }
  const denied = await fails(createDelegation(body))
  assert.deepEqual(calls[0].body, body)
  assert.equal(denied.message, '권한이 없습니다')
  assert.equal((await fails(revokeDelegation(3))).status, 404)
})

// ── 메뉴 ──

const menus: AdminMenu[] = [
  { code: 'PERMISSIONS', name: '권한·메뉴 관리', path: '/admin/permissions', area: 'ADMIN', sort_order: 7, is_active: true, is_fixed: true, in_nav: true },
  { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', sort_order: 1, is_active: true, is_fixed: false, in_nav: true },
]

test('메뉴: 순서대로 보이고, 네 칸만 보낸다. 숫자가 아닌 순서는 글 그대로 보내 서버가 400을 준다', async () => {
  const rows = menuRows(menus)
  assert.deepEqual(rows.map((row) => row.code), ['DASHBOARD', 'PERMISSIONS'])
  rows[0] = { ...rows[0], name: '', sortOrder: '첫째' }
  rows[1] = { ...rows[1], sortOrder: ' 2 ' }
  const body = menuSaveBody(rows)
  assert.deepEqual(body, [
    { code: 'DASHBOARD', name: '', sort_order: '첫째', is_active: true },
    { code: 'PERMISSIONS', name: '권한·메뉴 관리', sort_order: 2, is_active: true },
  ])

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
        ],
      },
    },
  })
  const error = await fails(saveMenus(body))
  assert.deepEqual(calls[0].body, body)
  const [plain, named] = menuFieldName(0, 'name')
  assert.equal(fieldMessage(error, plain), '이름을 쓰세요')
  assert.equal(fieldMessage(error, menuFieldName(0, 'sort_order')[0]), '순서는 숫자로 쓰세요')
  assert.equal(named, 'menus.0.name')
  const shown = rows.flatMap((_, index) => [...menuFieldName(index, 'name'), ...menuFieldName(index, 'sort_order')])
  assert.deepEqual(otherMessages(error, shown), [])
})

test('“권한·메뉴 관리”를 끄려 하면 409 문구만 보이고 머문다(Q-87)', async () => {
  serve({ 'PUT /api/admin/menus': { status: 409, body: { code: 'MENU_REQUIRED', message: '이 메뉴는 끌 수 없습니다' } } })
  const error = await fails(saveMenus(menuSaveBody(menuRows(menus).map((row) => ({ ...row, isActive: false })))))
  assert.deepEqual(otherMessages(error, []), ['이 메뉴는 끌 수 없습니다'])
  assert.equal(sentToLogin, 0)
})

// ── 화면 주소와 기록 ──

test('탭과 조건은 주소에 남는다. 기록은 kind, role, page로 부른다', async () => {
  assert.equal(permissionsPath({ tab: 'permissions' }), '/admin/permissions')
  assert.equal(permissionsPath({ tab: 'permissions', role: 'GENERAL' }), '/admin/permissions?role=GENERAL')
  assert.equal(permissionsPath({ tab: 'menus', role: 'GENERAL' }), '/admin/permissions?tab=menus')
  const path = permissionsPath({ tab: 'logs', kind: 'DELEGATION', logRole: 'USER', page: '3' })
  assert.equal(path, '/admin/permissions?tab=logs&kind=DELEGATION&log_role=USER&page=3')
  const filter = readPermissionsFilter(new URLSearchParams(path.split('?')[1]))
  assert.deepEqual(filter, { tab: 'logs', role: '', kind: 'DELEGATION', logRole: 'USER', page: '3' })
  assert.equal(readPermissionsFilter(new URLSearchParams('tab=nothing')).tab, 'permissions')

  serve({
    'GET /api/admin/permission-logs?kind=DELEGATION&role=USER&page=3': {
      status: 200,
      body: { items: [], total: 41, page: 3, size: 20 },
    },
  })
  assert.equal((await fetchPermissionLogs(logsQuery(filter))).total, 41)
  assert.equal(logValueText('true'), '켜짐')
  assert.equal(logValueText('false'), '꺼짐')
  assert.equal(logValueText(null), '–')
  assert.equal(logValueText('GENERAL'), 'GENERAL')
})

// ── 서버 응답 모양과 사용자 결정(Q-157~161) ──

test('Q-157: 상태 거르기의 처음 값은 “전체”라 status를 보내지 않고, 삭제한 회원도 “삭제”로 보인다. 상세는 읽기만', async () => {
  const filter = readMemberFilter(new URLSearchParams(''))
  assert.equal(filter.status, '')
  assert.deepEqual(membersQuery(filter), {})
  assert.deepEqual(STATUS_OPTIONS, ['ACTIVE', 'INACTIVE', 'DELETED'])
  assert.equal(STATUS_NAMES.DELETED, '삭제')

  serve({
    'GET /api/admin/members': { status: 200, body: { items: [member, deleted], total: 2, page: 1, size: 20 } },
    'GET /api/admin/members/8': {
      status: 200,
      body: { ...detail, ...deleted, deleted_at: '2026-12-03 11:00:00', can_update: false, can_change_status: false },
    },
  })
  const list = await fetchMembers(membersQuery(filter))
  assert.equal(calls[0].path, '/api/admin/members')
  const row = list.items.find((item) => item.id === 8)
  assert.ok(row)
  assert.equal(row.display_name, '삭제한 회원')
  assert.equal(STATUS_NAMES[row.status], '삭제')
  const gone = await fetchMember('8')
  // 고치기·켜고 끄기·새 비밀번호·삭제·역할 단추는 모두 숨긴다.
  assert.equal(canBeChanged(gone.status), false)
})

test('등록 성공은 201과 상세를 받아 그 번호로 상세에 간다', async () => {
  serve({ 'POST /api/admin/members': { status: 201, body: { ...detail, id: 31, login_id: 'new_user', join_route: 'ADMIN' } } })
  const made = await createMember({
    login_id: 'new_user',
    display_name: '새 회원',
    email: 'n@example.com',
    phone: '',
    password: '열두자이상인비밀번호',
    password_confirm: '열두자이상인비밀번호',
  })
  assert.equal(made.id, 31)
})

test('Q-161: 회원 작업 기록은 /members/{id}/logs?page=로 부르고 무엇을·누가·언제를 보인다. 서버 명령은 작업자가 없다', async () => {
  serve({
    'GET /api/admin/members/7/logs': {
      status: 200,
      body: {
        items: [
          {
            id: 3,
            action: 'UPDATE',
            changed_fields: 'display_name,email',
            actor_login_id: 'mid_1',
            actor_name: '중간일',
            created_at: '2026-12-04 10:00:00',
          },
          {
            id: 2,
            action: 'PASSWORD_ISSUE',
            changed_fields: 'password_hash',
            actor_login_id: null,
            actor_name: null,
            created_at: '2026-12-03 10:00:00',
          },
          { id: 1, action: 'CREATE', changed_fields: null, actor_login_id: 'boss', actor_name: '대표', created_at: '2026-12-01 09:00:00' },
        ],
        total: 3,
        page: 1,
        size: 20,
      },
    },
    'GET /api/admin/members/7/logs?page=2': { status: 200, body: { items: [], total: 21, page: 2, size: 20 } },
    'GET /api/admin/members/1/logs': forbidden,
  })
  const first = await fetchMemberLogs('7', '')
  assert.equal(calls[0].path, '/api/admin/members/7/logs')
  const [update, issued, created] = first.items
  assert.equal(memberLogActionText(update.action), '정보 수정')
  assert.equal(memberLogFieldsText(update.changed_fields), '표시 이름, 이메일')
  assert.equal(memberLogActorText(update), '중간일 mid_1')
  assert.equal(memberLogActionText(issued.action), '새 비밀번호')
  assert.equal(memberLogActorText(issued), '서버 명령')
  assert.equal(memberLogFieldsText(created.changed_fields), '')
  assert.equal(memberLogActionText(created.action), '등록')
  assert.deepEqual(MEMBER_LOG_ACTION_NAMES, {
    CREATE: '등록',
    UPDATE: '정보 수정',
    ACTIVATE: '켜기',
    DEACTIVATE: '끄기',
    DELETE: '삭제',
    PASSWORD_ISSUE: '새 비밀번호',
    ROLE_CHANGE: '역할 변경',
  })
  assert.equal(memberLogFieldsText('status,display_name,email,phone,password_hash'), '상태, 표시 이름, 이메일, 휴대전화, 비밀번호')
  assert.equal(memberLogFieldsText(['role']), '역할')
  assert.equal(memberLogActionText('SOMETHING'), 'SOMETHING')

  // 20줄씩 쪽. 쪽은 상세 주소의 log_page에 남기고 1쪽은 적지 않는다.
  assert.equal((await fetchMemberLogs('7', '2')).page, 2)
  assert.equal(calls[1].path, '/api/admin/members/7/logs?page=2')
  assert.equal(memberLogPage(new URLSearchParams('log_page=2')), '2')
  assert.equal(memberLogPage(new URLSearchParams('')), '')
  assert.equal(memberLogPagePath(7, 2), '/admin/members/7?log_page=2')
  assert.equal(memberLogPagePath(7, 1), '/admin/members/7')

  assert.deepEqual(otherMessages(await fails(fetchMemberLogs('1', '')), []), ['권한이 없습니다'])
  assert.equal(sentToLogin, 0)
})

const delegation: Delegation = {
  id: 5,
  grantee_id: 12,
  grantee_login_id: 'mid_1',
  grantee_name: '중간일',
  grantee_role: 'MIDDLE',
  target_role: 'USER',
  menu: 'MEMBERS',
  menu_name: '회원 관리',
  action: 'UPDATE',
  is_active: true,
  granted_by_id: 1,
  granted_by_login_id: 'boss',
  created_at: '2026-12-04 09:00:00',
  revoked_by_login_id: null,
  revoked_at: null,
  can_revoke: true,
}

test('위임 받는 사람은 위임 목록 응답의 candidates에서 고른다. 목록은 20줄씩이고 쪽은 주소에 남는다', async () => {
  const candidate = { id: 12, login_id: 'mid_1', display_name: '중간일', role: 'MIDDLE' }
  serve({
    'GET /api/admin/delegations': {
      status: 200,
      body: { items: [delegation], total: 21, page: 1, size: 20, candidates: [candidate] },
    },
    'GET /api/admin/delegations?page=2': { status: 200, body: { items: [], total: 21, page: 2, size: 20, candidates: [] } },
  })
  const first = await fetchDelegations('')
  assert.equal(calls[0].path, '/api/admin/delegations')
  assert.deepEqual(delegationCandidates(first), [candidate])
  assert.equal(first.items[0].menu_name, '회원 관리')
  assert.equal((await fetchDelegations('2')).page, 2)
  assert.equal(calls[1].path, '/api/admin/delegations?page=2')
  // 서버가 candidates를 아직 주지 않으면 고를 사람이 없다고 보인다.
  assert.deepEqual(delegationCandidates({} as never), [])
  // 위임 탭의 쪽
  assert.equal(permissionsPath({ tab: 'delegations', page: '2' }), '/admin/permissions?tab=delegations&page=2')
  assert.equal(permissionsPath({ tab: 'delegations', page: '1' }), '/admin/permissions?tab=delegations')
  assert.equal(readPermissionsFilter(new URLSearchParams('tab=delegations&page=2')).page, '2')
})

test('Q-158: 켜진 위임을 다시 맡겨도, 거둔 위임을 다시 맡겨도 오류 없이 201(같은 줄)', async () => {
  serve({ 'POST /api/admin/delegations': { status: 201, body: delegation } })
  const body = { grantee_id: 12, target_role: 'USER' as const, menu: 'MEMBERS' as const, action: 'UPDATE' as const }
  const again = await createDelegation(body)
  assert.equal(again.id, 5)
  const revived = await createDelegation(body)
  assert.equal(revived.is_active, true)
  assert.equal(calls.length, 2)
  assert.ok(calls.every((call) => call.csrf === 't1'))
})

test('Q-160: 위임 목록은 모두 보이고 “거두기”는 can_revoke인 줄에만. 거두기는 본문 없이 204', async () => {
  const others: Delegation = { ...delegation, id: 6, can_revoke: false }
  const old: Delegation = { ...delegation, id: 7, is_active: false, can_revoke: false, revoked_at: '2026-12-04 11:00:00' }
  assert.deepEqual([delegation, others, old].map(showsRevoke), [true, false, false])

  serve({ 'DELETE /api/admin/delegations/5': { status: 204 } })
  await revokeDelegation(5)
  assert.deepEqual(calls[0], { method: 'DELETE', path: '/api/admin/delegations/5', body: undefined, csrf: 't1' })
})

test('변경 기록: 서버의 칸 이름(target_login_id, menu_name)을 쓰고, 서버 명령은 바꾼 사람이 “서버 명령”', async () => {
  const roleLog: PermissionLog = {
    id: 9,
    kind: 'ROLE',
    target_role: null,
    target_user_id: 30,
    target_login_id: 'boss2',
    menu: null,
    menu_name: null,
    action: null,
    change_type: 'CHANGE',
    before_value: 'SUPER',
    after_value: 'MIDDLE',
    actor_id: null,
    actor_login_id: null,
    created_at: '2026-12-04 12:00:00',
  }
  const grant: PermissionLog = {
    ...roleLog,
    id: 10,
    kind: 'DELEGATION',
    target_role: 'USER',
    target_login_id: 'mid_1',
    menu: 'MEMBERS',
    menu_name: '회원 관리',
    action: 'UPDATE',
    change_type: 'REVOKE',
    before_value: 'true',
    after_value: 'false',
    actor_id: 1,
    actor_login_id: 'boss',
  }
  assert.equal(logActorText(roleLog), '서버 명령')
  assert.equal(logActorText(grant), 'boss')
  assert.equal(logTargetText(roleLog), 'boss2')
  assert.equal(logTargetText(grant), '사용자 · mid_1')
  assert.equal(logTargetText({ target_role: null, target_login_id: null }), '–')
  assert.equal(logValueText(roleLog.before_value, roleLog.kind), '최고관리자')
  assert.equal(logValueText(roleLog.after_value, roleLog.kind), '중간관리자')
  assert.equal(logValueText('SUPER', 'MENU'), 'SUPER') // 메뉴 이름은 바꾸지 않음
  assert.equal(changeTypeText(grant), '거두기')
  assert.equal(changeTypeText({ kind: 'DELEGATION', change_type: 'GRANT' }), '위임')
  assert.equal(changeTypeText({ kind: 'PERMISSION', change_type: 'GRANT' }), '켜기')
  assert.equal(changeTypeText({ kind: 'MENU', change_type: 'SORT_ORDER' }), '순서')
  assert.equal(changeTypeText(roleLog), '역할')
  assert.equal(changeTypeText({ kind: 'MENU', change_type: 'NEW' }), 'NEW')
})

test('권한 저장의 400은 칸 이름이 changes.0.menu로 와도 문구가 위에 보인다', async () => {
  serve({
    'PUT /api/admin/permissions': {
      status: 400,
      body: { code: 'VALIDATION_ERROR', message: '입력값을 확인해 주세요', field: 'changes.0.menu' },
    },
  })
  const error = await fails(savePermissions([{ role: 'MIDDLE', menu: 'MEMBERS', action: 'ACCESS', granted: true }]))
  assert.deepEqual(otherMessages(error, []), ['입력값을 확인해 주세요'])
})

test('Q-194·Q-210: 역할 바꾸기와 계정 끄기의 확인창 글(요구사항 6절). 이름 뒤에 괄호로 아이디', () => {
  assert.equal(roleConfirmTitle('홍길동', 'hong01', '중간관리자'), '홍길동(hong01)의 역할을 중간관리자로 바꿀까요?')
  assert.deepEqual(offConfirmText('홍길동', 'hong01'), {
    title: '홍길동(hong01) 계정을 끌까요?',
    text: '끄면 이 회원은 로그인할 수 없습니다.',
  })
})

test('Q-199: 접근이 꺼진 메뉴 줄은 accessOff. 저장하지 않은 값도 따르고, 접근 칸이 없는 줄은 흐리지 않는다', () => {
  // 중간관리자의 회원 관리: 접근 꺼짐 → 흐림
  assert.equal(permissionGrid(table, 'MIDDLE', {})[0].accessOff, true)
  // 접근을 켜면(저장 전) 흐림이 풀린다
  assert.equal(permissionGrid(table, 'MIDDLE', { [cellKey('MIDDLE', 'MEMBERS', 'ACCESS')]: true })[0].accessOff, false)
  // 최고관리자는 접근이 켜져 있다
  assert.equal(permissionGrid(table, 'SUPER', {})[0].accessOff, false)
  // 접근 칸이 없는 줄(사용자의 점검 요청)은 흐리지 않는다
  assert.equal(permissionGrid(table, 'USER', {})[1].accessOff, false)
  assert.ok(ACCESS_OFF_NOTE.includes('접근이 꺼져'))
})
