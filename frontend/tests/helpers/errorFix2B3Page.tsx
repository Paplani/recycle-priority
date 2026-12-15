// 오류·디자인 점검 뒤 사용자 결정(2026-12-09) 화면 B3의 화면 시험용 화면: 관리자 “회원 관리”와 “권한·메뉴 관리”.
// tests/errorFix2B3Screen.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면(src/pages/admin/MembersPage.tsx, MemberDetailPage.tsx, PermissionsPage.tsx)을 실제 화면 틀(src/auth/Layout.tsx)에 넣는다.
// 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { TitleFocus } from '../../src/components/TitleFocus.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { MemberDetailPage } from '../../src/pages/admin/MemberDetailPage.tsx'
import { MembersPage } from '../../src/pages/admin/MembersPage.tsx'
import { PermissionsPage } from '../../src/pages/admin/PermissionsPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const mode = location.hash.slice(1)

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})

const ME = {
  user: { id: 1, login_id: 'qa_super', display_name: '시험 최고관리자', role: 'SUPER' },
  menus: [
    { code: 'MEMBERS', name: '회원 관리', path: '/admin/members', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'STATUS'] },
    { code: 'PERMISSIONS', name: '권한·메뉴 관리', path: '/admin/permissions', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'UPDATE'] },
  ],
  first_path: '/admin/members',
}
queryClient.setQueryData(['me'], ME)

const MEMBER = {
  id: 5,
  login_id: 'mid01',
  display_name: '김중간',
  email: 'mid01@example.kr',
  phone: null,
  role: 'MIDDLE',
  status: 'ACTIVE',
  join_route: 'ADMIN',
  created_at: '2026-12-01 10:00:00',
  updated_at: '2026-12-01 10:00:00',
  deleted_at: null,
  can_update: true,
  can_change_status: true,
  can_change_role: true,
}
const MENUS = [
  { code: 'DASHBOARD', name: '대시보드', path: '/dashboard', area: 'USER', sort_order: 1, is_active: true, is_fixed: false, in_nav: true },
  { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', sort_order: 2, is_active: true, is_fixed: false, in_nav: true },
  { code: 'PERMISSIONS', name: '권한·메뉴 관리', path: '/admin/permissions', area: 'ADMIN', sort_order: 7, is_active: true, is_fixed: true, in_nav: true },
]
const DELETED = { status: 404, body: { code: 'NOT_FOUND', message: '삭제된 회원입니다. 목록을 다시 불러옵니다.' } }

type Answer = { status: number; body?: unknown } | 'cut'
/** 저장 요청의 답. 할 일이 단계마다 바꾼다. */
let saveAnswer: Answer = 'cut'
/** 받은 요청(방법 주소, 물음표 앞)마다 횟수 */
const got: Record<string, number> = {}

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(answer: Answer): Response {
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

function answerFor(method: string, url: URL): Answer {
  const path = url.pathname
  const page = Number(url.searchParams.get('page') ?? '1')
  if (method !== 'GET') return saveAnswer
  if (path === '/api/admin/members') {
    if (mode === 'paging') return { status: 200, body: { items: page <= 3 ? [MEMBER] : [], total: 45, page, size: 20 } }
    return { status: 200, body: { items: [MEMBER], total: 1, page: 1, size: 20 } }
  }
  if (path === '/api/admin/members/5') return { status: 200, body: MEMBER }
  if (path === '/api/admin/members/5/logs') return { status: 200, body: { items: [], total: 0, page: 1, size: 20 } }
  if (path === '/api/admin/menus') return { status: 200, body: MENUS }
  return 'cut'
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') return reply({ status: 200, body: { csrf_token: 't1' } })
  const key = `${method} ${url.pathname}`
  got[key] = (got[key] ?? 0) + 1
  // 같은 조회를 끝없이 다시 부르면 Chrome이 멈추지 않으므로 거기서 결과를 적고 끝낸다.
  if (got[key] > 40 && !document.body.hasAttribute('data-out')) {
    document.body.setAttribute('data-out', JSON.stringify({ mode, error: `${key}를 ${got[key]}번 다시 부름(끝없이 다시 부름)`, got }))
  }
  if (got[key] > 40) return new Promise<Response>(() => {})
  return reply(answerFor(method, url))
}) as typeof fetch

/** src/router.tsx의 Root와 같다. */
function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
      <TitleFocus />
    </>
  )
}

const START: Record<string, string> = {
  issue: '/admin/members/5',
  confirm: '/admin/members/5',
  deleted: '/admin/members/5',
  menus: '/admin/permissions?tab=menus',
  paging: '/admin/members?page=9',
}

const admin = (path: string, menu: string, element: React.ReactNode) => ({
  path,
  element,
  handle: { menu, area: 'ADMIN' } as RouteHandle,
})
const router = createMemoryRouter(
  [
    {
      element: <Root />,
      children: [
        {
          element: <Layout />,
          children: [
            admin('/admin/members', 'MEMBERS', <MembersPage />),
            admin('/admin/members/:id', 'MEMBERS', <MemberDetailPage />),
            admin('/admin/permissions', 'PERMISSIONS', <PermissionsPage />),
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/admin/members'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

// ---- 도우미 ----

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]
const where = () => `${router.state.location.pathname}${decodeURIComponent(router.state.location.search).replaceAll('+', ' ')}`
const params = () => Object.fromEntries(new URLSearchParams(router.state.location.search))
const mainText = () => document.querySelector('main')?.textContent ?? ''
/** React가 받는 방식으로 칸에 글을 넣는다. */
function type(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
}
function choose(element: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('change', { bubbles: true }))
}
const activeLabel = () => {
  const element = document.activeElement as HTMLElement | null
  if (!element || element === document.body) return 'body'
  return element.getAttribute('aria-label') ?? element.getAttribute('name') ?? element.tagName.toLowerCase()
}
const buttonByText = (text: string, from: ParentNode = document) =>
  $$<HTMLButtonElement>('button', from).find((one) => one.textContent === text)
const saveCount = () => Object.entries(got).filter(([key]) => !key.startsWith('GET')).reduce((sum, [, n]) => sum + n, 0)
const section = (id: string) => $(`section[aria-labelledby="${id}"]`)
const openDialog = () => $<HTMLDialogElement>('dialog[open]')

/** 보내고 끝날 때까지 기다린다. */
async function send(form: HTMLFormElement | null | undefined, answer: Answer) {
  saveAnswer = answer
  const count = saveCount()
  form!.requestSubmit()
  await waitFor(() => saveCount() > count, '저장 요청을 보내지 않음')
  await waitFor(() => !form!.querySelector<HTMLButtonElement>('button:not([type])')?.disabled, '저장이 끝나지 않음')
  await sleep(150)
}

// ---- 할 일 ----

/** 새 비밀번호 칸의 안내(Q-204): 칸마다 [라벨, 값, 칸 아래 문구들] */
function passwordFields() {
  return $$('.field', section('issue-password')!).map((box) => {
    const input = $<HTMLInputElement>('input', box)!
    return {
      label: $('label', box)?.textContent,
      value: input.value,
      // 칸 아래 줄 모두(경고색 줄과 회색 안내 줄, 2026-12-10 Q-219)
      errors: $$('p.field-error, p.field-again', box).map((one) => one.textContent),
      // 그 가운데 회색 안내 줄(틀리지 않고 비우기만 한 칸)
      grey: $$('p.field-again', box).map((one) => one.textContent),
      hint: $$('p.field-hint', box).map((one) => one.textContent),
      // 안내가 칸의 설명으로 이어졌는지(읽기 프로그램)
      described: (input.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent),
    }
  })
}

async function runIssue(out: Record<string, unknown>) {
  await waitFor(() => section('issue-password') !== null, '새 비밀번호 칸이 없음')
  const form = () => $<HTMLFormElement>('form', section('issue-password')!)
  const fill = () => {
    for (const input of $$<HTMLInputElement>('input', section('issue-password')!)) type(input, 'short-pass')
  }
  fill()
  await send(form(), {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '비밀번호는 12~128자로 입력하세요',
      field: 'new_password',
      errors: [{ field: 'new_password', message: '비밀번호는 12~128자로 입력하세요' }],
    },
  })
  out.bad = { fields: passwordFields(), focus: activeLabel() }
  // 한 칸에 글을 치면 그 칸의 안내만 사라짐
  type($$<HTMLInputElement>('input', section('issue-password')!)[1]!, 'x')
  await sleep(100)
  out.typed = { fields: passwordFields() }
  fill()
  await send(form(), { status: 409, body: { code: 'CONFLICT', message: '다른 곳에서 먼저 바꿨습니다' } })
  out.conflict = { fields: passwordFields() }
  fill()
  await send(form(), { status: 500, body: { code: 'INTERNAL_ERROR', message: '서버 오류', trace_id: 'abc' } })
  out.server = { fields: passwordFields() }
  // 재점검 E1-11·D1-2(Q-219): 확인값만 다름 → 확인 칸이 틀린 칸, 두 칸을 비우고 보냄 → 두 칸 “필수 항목입니다”
  for (const input of $$<HTMLInputElement>('input', section('issue-password')!)) type(input, 'long-enough-pass')
  $$<HTMLButtonElement>('button', section('issue-password')!)[0]?.focus()
  await send(form(), {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '확인값이 다릅니다',
      field: 'new_password_confirm',
      errors: [{ field: 'new_password_confirm', message: '확인값이 다릅니다' }],
    },
  })
  out.mismatch = { fields: passwordFields(), focus: activeLabel(), colors: fieldColors() }
  await send(form(), {
    status: 400,
    body: {
      code: 'VALIDATION_ERROR',
      message: '필수 항목입니다',
      field: 'new_password',
      errors: [
        { field: 'new_password', message: '필수 항목입니다' },
        { field: 'new_password_confirm', message: '필수 항목입니다' },
      ],
    },
  })
  out.blank = { fields: passwordFields(), focus: activeLabel(), colors: fieldColors() }
}

/** 새 비밀번호 칸마다 [칸 아래 줄의 글자색, 입력 칸 테두리색] */
function fieldColors() {
  return $$('.field', section('issue-password')!).map((box) => {
    const line = $('p.field-error, p.field-again', box)
    const input = $<HTMLInputElement>('input', box)!
    return [line ? getComputedStyle(line).color : null, getComputedStyle(input).borderTopColor]
  })
}

/** 확인창 문구와 “취소”·Esc 되돌림(Q-210 R-31) */
async function runConfirm(out: Record<string, unknown>) {
  await waitFor(() => section('member-role') !== null, '역할 바꾸기가 없음')
  const select = () => $<HTMLSelectElement>('select[name="role"]', section('member-role')!)!
  const form = () => $<HTMLFormElement>('form', section('member-role')!)!
  out.before = select().value
  choose(select(), 'GENERAL')
  await sleep(50)
  form().requestSubmit()
  await waitFor(() => openDialog() !== null, '역할 확인창이 열리지 않음')
  out.roleTitle = $('h2', openDialog()!)?.textContent
  out.roleButtons = $$('button', openDialog()!).map((one) => one.textContent)
  const saves = saveCount()
  buttonByText('취소', openDialog()!)!.click()
  await waitUntil(() => openDialog() === null, 3_000)
  await sleep(100)
  out.afterCancel = { value: select().value, open: openDialog() !== null, sent: saveCount() - saves }
  // Esc로 닫아도 같다
  choose(select(), 'USER')
  await sleep(50)
  form().requestSubmit()
  await waitFor(() => openDialog() !== null, '역할 확인창이 다시 열리지 않음')
  out.roleTitleUser = $('h2', openDialog()!)?.textContent
  openDialog()!.dispatchEvent(new Event('cancel', { cancelable: true }))
  await waitUntil(() => openDialog() === null, 3_000)
  await sleep(100)
  out.afterEsc = { value: select().value, open: openDialog() !== null, sent: saveCount() - saves }
  // 계정 끄기
  buttonByText('계정 끄기', section('member-status')!)!.click()
  await waitFor(() => openDialog() !== null, '끄기 확인창이 열리지 않음')
  out.offTitle = $('h2', openDialog()!)?.textContent
  out.offText = $('p', openDialog()!)?.textContent
  buttonByText('취소', openDialog()!)!.click()
  await waitUntil(() => openDialog() === null, 3_000)
  out.afterOff = { sent: saveCount() - saves, open: openDialog() !== null }
}

/** 지운 회원을 저장하면 서버 문구로 목록에 돌아가 다시 부름(Q-205 R-30): 정보 고치기, 계정 끄기 */
async function runDeleted(out: Record<string, unknown>) {
  await waitFor(() => buttonByText('정보 고치기') !== undefined, '정보 고치기 단추가 없음')
  buttonByText('정보 고치기')!.click()
  await waitFor(() => $('input[name="display_name"]') !== null, '고치기 칸이 없음')
  const listBefore = got['GET /api/admin/members'] ?? 0
  saveAnswer = DELETED
  $<HTMLInputElement>('input[name="display_name"]')!.form!.requestSubmit()
  await waitFor(() => router.state.location.pathname === '/admin/members', '목록으로 돌아가지 않음')
  await waitUntil(() => $('.notice[role="status"]') !== null, 3_000)
  await waitUntil(() => (got['GET /api/admin/members'] ?? 0) > listBefore, 3_000)
  out.edit = {
    path: router.state.location.pathname,
    notice: $('.notice[role="status"]')?.textContent,
    warn: $('.notice[role="status"]')?.classList.contains('notice-warn'),
    listCalls: (got['GET /api/admin/members'] ?? 0) - listBefore,
  }
  await router.navigate('/admin/members/5')
  await waitFor(() => buttonByText('계정 끄기') !== undefined, '계정 끄기 단추가 없음')
  buttonByText('계정 끄기')!.click()
  await waitFor(() => openDialog() !== null, '끄기 확인창이 열리지 않음')
  const listBefore2 = got['GET /api/admin/members'] ?? 0
  buttonByText('끄기', openDialog()!)!.click()
  await waitFor(() => router.state.location.pathname === '/admin/members', '끄기 뒤 목록으로 돌아가지 않음')
  await waitUntil(() => $('.notice[role="status"]') !== null, 3_000)
  await waitUntil(() => (got['GET /api/admin/members'] ?? 0) > listBefore2, 3_000)
  out.off = {
    path: router.state.location.pathname,
    notice: $('.notice[role="status"]')?.textContent,
    listCalls: (got['GET /api/admin/members'] ?? 0) - listBefore2,
  }
}

/** 메뉴 탭 줄마다 칸 이름과 칸 아래 문구 */
function menuRowsNow() {
  return $$<HTMLTableRowElement>('.menu-grid tbody tr').map((tr) => {
    const [order, name] = $$<HTMLInputElement>('input:not([type="checkbox"])', tr)
    const check = $<HTMLInputElement>('input[type="checkbox"]', tr)!
    const cells = $$('td', tr)
    const describedOf = (input: HTMLInputElement) =>
      (input.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent)
    return {
      labels: [order.getAttribute('aria-label'), name.getAttribute('aria-label'), check.getAttribute('aria-label')],
      orderErrors: $$('.field-error', cells[0]).map((one) => one.textContent),
      nameErrors: $$('.field-error', cells[1]).map((one) => one.textContent),
      invalid: [order.getAttribute('aria-invalid'), name.getAttribute('aria-invalid')],
      described: [describedOf(order), describedOf(name)],
    }
  })
}

async function saveMenus(answer: Answer) {
  saveAnswer = answer
  const count = saveCount()
  buttonByText('저장')!.click()
  await waitFor(() => saveCount() > count, '메뉴 저장을 보내지 않음')
  await waitFor(() => buttonByText('저장')?.disabled === false, '메뉴 저장이 끝나지 않음')
  await sleep(200)
}

/** 메뉴 탭 칸 오류(Q-210 R-32)와 칸 이름(R-33), 첫 틀린 칸 포커스(Q-204) */
async function runMenus(out: Record<string, unknown>) {
  await waitFor(() => $$('.menu-grid tbody tr').length === 3, '메뉴 줄이 없음')
  out.start = menuRowsNow()
  const inputs = (row: number) => $$<HTMLInputElement>('input:not([type="checkbox"])', $$('.menu-grid tbody tr')[row]!)
  type(inputs(0)[0]!, '첫째')
  type(inputs(0)[1]!, '')
  type(inputs(1)[0]!, '10000')
  await sleep(50)
  await saveMenus({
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
  })
  out.three = { rows: menuRowsNow(), focus: activeLabel(), alerts: $$('.notice-warn').map((one) => one.textContent) }
  // 둘째 줄 이름만 틀림 → 그 칸으로 포커스
  type(inputs(0)[0]!, '1')
  type(inputs(0)[1]!, '대시보드')
  type(inputs(1)[0]!, '2')
  await sleep(50)
  await saveMenus({
    status: 400,
    body: { code: 'VALIDATION_ERROR', message: '이름을 쓰세요', field: '1.name', errors: [{ field: '1.name', message: '이름을 쓰세요' }] },
  })
  out.second = { rows: menuRowsNow(), focus: activeLabel() }
}

/** 회원 목록 주소의 쪽 번호(lib/paging.ts, Q-206). 45건이라 마지막 쪽은 3 */
async function runPaging(out: Record<string, unknown>) {
  await waitFor(() => params().page === '3', '마지막 쪽보다 큰 쪽이 마지막 쪽으로 옮기지 않음')
  out.beyond = { params: params(), action: router.state.historyAction }
  for (const [name, path] of [
    ['zero', '/admin/members?page=0'],
    ['text', '/admin/members?page=x'],
    ['minus', '/admin/members?status=ACTIVE&page=-2'],
    ['good', '/admin/members?page=2'],
  ] as const) {
    await router.navigate(path)
    await sleep(600)
    await waitUntil(() => !mainText().includes('불러오는 중'), 3_000)
    out[name] = params()
  }
  out.badAlerts = $$('.notice-warn').length
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'issue') await runIssue(out)
    else if (mode === 'confirm') await runConfirm(out)
    else if (mode === 'deleted') await runDeleted(out)
    else if (mode === 'menus') await runMenus(out)
    else if (mode === 'paging') await runPaging(out)
    else out.error = `모르는 할 일 ${mode}`
  } catch (error) {
    out.error = `${String(error)} (주소 ${where()}, 포커스 ${activeLabel()})`
  }
  out.got = got
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
