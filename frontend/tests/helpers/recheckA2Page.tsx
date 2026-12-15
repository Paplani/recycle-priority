// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 A2(권한·지금 상태 확인·포커스)의 화면 시험용 화면.
//   Q-220 쓰던 메뉴의 권한이 사라짐(사람이 누른 단추·메뉴 줄 링크·저절로 한 요청), Q-221 권한 없음 안내·최고관리자 회원,
//   재점검 E1-2·E2-1 “지금 상태 확인”, E1-14 차트 화면을 떠난 뒤 남는 글자, E2-8 확인창을 닫은 뒤 포커스,
//   E2-11 회원 등록 403의 비밀번호 칸, 409 중복의 칸 포커스.
// tests/recheckA2.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
// 실제 화면과 실제 화면 틀(src/auth/Layout.tsx)을 넣고, src/main.tsx처럼 403 처리(noteForbidden)를 등록한다.
// 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다.
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, ScrollRestoration } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { request, setForbiddenHandler } from '../../src/api/client.ts'
import { toApiError } from '../../src/api/errors.ts'
import { MESSAGES } from '../../src/api/messages.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { noteForbidden } from '../../src/auth/session.ts'
import { ChartLeftover } from '../../src/components/ChartLeftover.tsx'
import { QueryView } from '../../src/components/states.tsx'
import { TitleFocus } from '../../src/components/TitleFocus.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { MemberDetailPage } from '../../src/pages/admin/MemberDetailPage.tsx'
import { MemberNewPage } from '../../src/pages/admin/MemberNewPage.tsx'
import { MembersPage } from '../../src/pages/admin/MembersPage.tsx'
import { LoginPage } from '../../src/pages/LoginPage.tsx'
import { MePage } from '../../src/pages/MePage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const mode = location.hash.slice(1)

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})

const MEMBERS_MENU = {
  code: 'MEMBERS',
  name: '회원 관리',
  path: '/admin/members',
  area: 'ADMIN',
  in_nav: true,
  actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'STATUS'],
}
const PERMISSIONS_MENU = {
  code: 'PERMISSIONS',
  name: '권한·메뉴 관리',
  path: '/admin/permissions',
  area: 'ADMIN',
  in_nav: true,
  actions: ['ACCESS', 'READ', 'UPDATE'],
}
const SUPER_USER = { id: 1, login_id: 'qa_super', display_name: '시험 최고관리자', role: 'SUPER' }
/** 화면을 열 때 아는 메뉴(옛것일 수 있음) */
const ME = { user: SUPER_USER, menus: [MEMBERS_MENU, PERMISSIONS_MENU], first_path: '/admin/members' }
/** 다른 창에서 회원 관리 권한을 거둔 뒤의 메뉴 */
const ME_LOST = { user: SUPER_USER, menus: [PERMISSIONS_MENU], first_path: '/admin/permissions' }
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
const SUPER_MEMBER = {
  ...MEMBER,
  id: 7,
  login_id: 'super01',
  display_name: '최고',
  role: 'SUPER',
  can_update: false,
  can_change_status: false,
  can_change_role: false,
}
const PROFILE = {
  login_id: 'qa_super',
  display_name: '시험 최고관리자',
  email: 'super@example.kr',
  phone: null,
  role: 'SUPER',
  status: 'ACTIVE',
  join_route: 'COMMAND',
  created_at: '2026-12-01 10:00:00',
}
/** 고치기에 쓰는 값(앞뒤 빈칸·대문자·- 포함)과, 서버가 맞춰 저장한 모습 */
const TYPED = { display_name: '  새 이름 ', email: ' New@Example.KR', phone: '010-1111-2222' }
const STORED = { display_name: '새 이름', email: 'new@example.kr', phone: '01011112222' }

const FORBIDDEN = { status: 403, body: { code: 'FORBIDDEN', message: '권한이 없습니다' } }
const LIST = { status: 200, body: { items: [MEMBER], total: 1, page: 1, size: 20 } }

type Answer = { status: number; body?: unknown } | 'cut'
/** 저장 요청의 답 */
let saveAnswer: Answer = 'cut'
/** 조회의 답. 할 일이 단계마다 바꾼다. */
let meAnswer: Answer = { status: 200, body: ME }
let listAnswer: Answer = LIST
let memberAnswer: Answer = { status: 200, body: MEMBER }
let profileAnswer: Answer = { status: 200, body: PROFILE }
let probeAnswer: Answer = FORBIDDEN
/** 받은 요청(방법 주소, 물음표 앞)마다 횟수 */
const got: Record<string, number> = {}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(answer: Answer): Response {
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

function answerFor(method: string, url: URL): Answer {
  const path = url.pathname
  if (path === '/api/auth/me') {
    // 차트 할 일의 로그인 화면은 로그인하지 않은 사람으로 본다.
    if (mode === 'chart') return { status: 401, body: { code: 'LOGIN_REQUIRED', message: '로그인이 필요합니다' } }
    return meAnswer
  }
  if (method !== 'GET') return saveAnswer
  if (path === '/api/admin/members') return listAnswer
  if (path === '/api/admin/members/5') return memberAnswer
  if (path === '/api/admin/members/7') return { status: 200, body: SUPER_MEMBER }
  if (/^\/api\/admin\/members\/\d+\/logs$/.test(path)) return { status: 200, body: { items: [], total: 0, page: 1, size: 20 } }
  if (path === '/api/me') return profileAnswer
  if (path === '/api/probe') return probeAnswer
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
  const answer = answerFor(method, url)
  // 실제 서버처럼 답은 조금 뒤에 온다(화면이 다 그려진 뒤).
  await sleep(20)
  return reply(answer)
}) as typeof fetch

/** src/router.tsx의 Root와 같다. */
function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
      <TitleFocus />
      <ChartLeftover />
    </>
  )
}

/** 메뉴 줄 링크로 옮기기 전의 화면(권한·메뉴 관리 자리) */
function OtherPage() {
  return <h1>다른 화면</h1>
}

/**
 * 403을 받는 작은 시험 화면(회원 관리 메뉴 자리). “사람 요청”은 사람이 누른 단추처럼 auto 없이,
 * “저절로 조회”는 새로고침처럼 auto=1로 부른다. 저절로 조회의 실패는 실제 화면처럼 QueryView가 보인다.
 */
function ProbePage() {
  const [text, setText] = useState('')
  const [autoOn, setAutoOn] = useState(false)
  const probe = useQuery({
    queryKey: ['probe-auto'],
    queryFn: () => request<{ ok: boolean }>('/api/probe', { auto: true }),
    enabled: autoOn,
  })
  return (
    <>
      <h1>시험 화면</h1>
      <button
        type="button"
        onClick={() =>
          void request('/api/probe').then(
            () => setText('됨'),
            (error) => setText(toApiError(error).message),
          )
        }
      >
        사람 요청
      </button>
      <p className="probe-text">{text}</p>
      <button type="button" onClick={() => setAutoOn(true)}>
        저절로 조회
      </button>
      {autoOn && <QueryView query={probe}>{() => <p>저절로 됨</p>}</QueryView>}
    </>
  )
}

/** 차트를 연 횟수. recharts는 잰 글자를 기억해 두므로, 다시 열 때는 다른 축 글자를 넣어 새로 재게 한다. */
let chartRound = 0
/** recharts 차트 화면(축 글자를 잰다) */
function ChartPage() {
  const [data] = useState(() => {
    chartRound += 1
    return [0, 1, 2].map((step) => ({ hour: `${chartRound}회 ${step}시`, fill: step * 40 }))
  })
  return (
    <>
      <h1>차트 화면</h1>
      <LineChart width={600} height={300} data={data}>
        <CartesianGrid />
        <XAxis dataKey="hour" />
        <YAxis domain={[0, 100]} />
        <Line dataKey="fill" isAnimationActive={false} />
      </LineChart>
    </>
  )
}

const START: Record<string, string> = {
  human: '/admin/members',
  kept: '/admin/members',
  link: '/admin/permissions',
  auto: '/admin/probe',
  super: '/admin/members/7',
  me: '/me',
  detail: '/admin/members/5',
  focus: '/admin/members/5',
  memberNew: '/admin/members/new',
  chart: '/chart',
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
        { path: '/login', element: <LoginPage /> },
        { path: '/chart', element: <ChartPage /> },
        {
          element: <Layout />,
          children: [
            { path: '/me', element: <MePage /> },
            admin('/admin/members', 'MEMBERS', <MembersPage />),
            admin('/admin/members/new', 'MEMBERS', <MemberNewPage />),
            admin('/admin/members/:id', 'MEMBERS', <MemberDetailPage />),
            admin('/admin/probe', 'MEMBERS', <ProbePage />),
            admin('/admin/permissions', 'PERMISSIONS', <OtherPage />),
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/admin/members'] },
)
// src/main.tsx와 같다(Q-220).
setForbiddenHandler(({ auto }) => noteForbidden(auto, router.state.location.pathname))
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

// ---- 도우미 ----

const $ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => from.querySelector<T>(selector)
const $$ = <T extends Element = HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)]
const where = () => router.state.location.pathname
const mainText = () => $('main#main')?.textContent ?? ''
const field = (name: string) => $<HTMLInputElement>(`[name="${name}"]`)!
/** React가 받는 방식으로 칸에 글을 넣는다. */
function type(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}
function choose(element: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('change', { bubbles: true }))
}
/** 포커스가 있는 곳: 이름이 있으면 “태그:이름”, 단추면 “button:글자” */
const active = () => {
  const element = document.activeElement as HTMLElement | null
  if (!element || element === document.body) return 'body'
  const tag = element.tagName.toLowerCase()
  return `${tag}:${element.getAttribute('name') ?? element.textContent?.trim() ?? ''}`
}
const buttonByText = (text: string, from: ParentNode = document) =>
  $$<HTMLButtonElement>('button', from).find((one) => one.textContent?.trim() === text)
const count = (key: string) => got[key] ?? 0
const logoutCount = () => count('POST /api/auth/logout')
const saveCount = () => Object.entries(got).filter(([key]) => !key.startsWith('GET') && key !== 'POST /api/auth/logout').reduce((sum, [, n]) => sum + n, 0)
const section = (id: string) => $(`section[aria-labelledby="${id}"]`)
const openDialog = () => $<HTMLDialogElement>('dialog[open]')
/** 메뉴 줄의 링크 글자 */
const navNames = () => $$('nav.menubar a').map((one) => one.textContent)
/** 경고 알림마다 그 안의 조각 글(조각이 없으면 알림의 글 하나) */
const warnings = () =>
  $$('.notice-warn').map((one) => (one.children.length > 0 ? [...one.children].map((part) => part.textContent) : [one.textContent]))
const statusNotices = () => $$('.notice[role="status"]').map((one) => one.textContent)
/** 권한 화면의 모습 */
function permissionView() {
  return {
    path: where(),
    // 안내 화면(NoPermission)은 화면 틀(main#main) 없이 PlainFrame(main.plain)에 큰 제목과 안내 한 줄
    shell: $('main#main') !== null,
    plainTitle: $('main.plain h1')?.textContent ?? null,
    plainHelp: $$('main.plain p').map((one) => one.textContent),
    mainAlerts: $$('main#main [role="alert"]').map((one) => one.textContent),
    nav: navNames(),
    menuLost: document.body.textContent?.includes(MESSAGES.MENU_LOST) ?? false,
    logout: logoutCount(),
  }
}

/** 보내고 끝날 때까지 기다린다. */
async function send(form: HTMLFormElement | null | undefined, answer: Answer, before: () => boolean = () => true) {
  saveAnswer = answer
  const sent = saveCount()
  form!.requestSubmit()
  await waitFor(() => saveCount() > sent, '저장 요청을 보내지 않음')
  await waitFor(() => !form!.querySelector<HTMLButtonElement>('button:not([type])')?.disabled && before(), '저장이 끝나지 않음')
  await sleep(150)
}

// ---- 할 일 ----

/** Q-220 사람: 회원 목록에서 “조회”를 눌러 403. 메뉴를 다시 불러오니 회원 관리가 없어짐(gone) 또는 그대로(kept) */
async function runSearch403(out: Record<string, unknown>, gone: boolean) {
  await waitFor(() => mainText().includes('mid01'), '회원 목록이 그려지지 않음')
  out.before = permissionView()
  listAnswer = FORBIDDEN
  if (gone) meAnswer = { status: 200, body: ME_LOST }
  const meBefore = count('GET /api/auth/me')
  buttonByText('조회', $('main')!)!.click()
  if (gone) await waitFor(() => permissionView().menuLost, '“권한이 없어졌습니다”가 보이지 않음')
  else await waitFor(() => mainText().includes(MESSAGES.FORBIDDEN), '“권한이 없습니다”가 보이지 않음')
  await waitUntil(() => count('GET /api/auth/me') > meBefore, 3_000)
  await sleep(400)
  out.after = { ...permissionView(), form: $('main form') !== null, meCalls: count('GET /api/auth/me') - meBefore }
}

/** Q-220 메뉴 줄 링크: 옛 메뉴로 회원 관리 링크를 눌렀는데 첫 조회가 403이고 메뉴가 빠짐(사람이 누른 단추로 봄) */
async function runLink(out: Record<string, unknown>) {
  await waitFor(() => $('main h1')?.textContent === '다른 화면', '처음 화면이 그려지지 않음')
  out.before = permissionView()
  listAnswer = FORBIDDEN
  meAnswer = { status: 200, body: ME_LOST }
  $$<HTMLAnchorElement>('nav.menubar a').find((one) => one.textContent === '회원 관리')!.click()
  await waitFor(() => where() === '/admin/members', '회원 관리로 옮기지 않음')
  await waitFor(() => permissionView().menuLost, '“권한이 없어졌습니다”가 보이지 않음')
  await sleep(400)
  out.after = permissionView()
  // 메뉴 줄의 다른 메뉴로 옮기면 문구를 거둔다.
  $$<HTMLAnchorElement>('nav.menubar a').find((one) => one.textContent === '권한·메뉴 관리')!.click()
  await waitFor(() => $('main h1')?.textContent === '다른 화면', '다른 화면으로 옮기지 않음')
  await sleep(200)
  out.moved = permissionView()
}

/** Q-220 저절로: 사람 요청의 403(메뉴 그대로) 뒤에 저절로 한 조회가 403이고 메뉴가 빠짐 → 안내 화면 */
async function runAuto(out: Record<string, unknown>) {
  await waitFor(() => $('main h1')?.textContent === '시험 화면', '시험 화면이 그려지지 않음')
  buttonByText('사람 요청')!.click()
  await waitFor(() => $('.probe-text')?.textContent !== '', '사람 요청이 끝나지 않음')
  await sleep(400)
  out.human = { ...permissionView(), text: $('.probe-text')?.textContent }
  meAnswer = { status: 200, body: ME_LOST }
  buttonByText('저절로 조회')!.click()
  await waitFor(() => $('main.plain') !== null, '안내 화면으로 바뀌지 않음')
  await sleep(400)
  out.after = permissionView()
}

/** Q-221: 최고관리자 회원의 상세 */
async function runSuper(out: Record<string, unknown>) {
  await waitFor(() => mainText().includes('super01'), '회원 상세가 그려지지 않음')
  await sleep(200)
  out.captions = $$('main p.caption').map((one) => one.textContent)
  out.buttons = $$('main button').map((one) => one.textContent)
}

/** 고치기 칸의 지금 값 */
const editValues = () => ({
  display_name: field('display_name')?.value,
  email: field('email')?.value,
  phone: field('phone')?.value,
})
/** “지금 상태 확인” 장면마다 모습 */
const checkView = () => ({
  warnings: warnings(),
  checkButton: buttonByText('지금 상태 확인') !== undefined,
  checkFailed: $$('.check-failed').map((one) => one.textContent),
  form: $('input[name="display_name"]') !== null,
  values: $('input[name="display_name"]') ? editValues() : null,
  status: statusNotices(),
  facts: $('main dl')?.textContent ?? '',
})

/**
 * 재점검 E1-2·E2-1: 저장의 답을 못 받음 → “지금 상태 확인”이 (1) 못 불러옴 (2) 옛 값 (3) 새 값.
 * setNow는 지금 값 조회의 답을 바꾼다.
 */
async function runCheck(out: Record<string, unknown>, editText: string, setNow: (answer: Answer) => void, old: object, ready: () => boolean) {
  await waitFor(ready, '화면이 그려지지 않음')
  buttonByText(editText, $('main')!)!.click()
  await waitFor(() => $('input[name="display_name"]') !== null, '고치기 칸이 없음')
  for (const [name, value] of Object.entries(TYPED)) type(field(name), value)
  const form = () => field('display_name').form
  await send(form(), 'cut', () => buttonByText('지금 상태 확인') !== undefined)
  out.cut = checkView()

  // (1) 지금 값도 못 불러옴
  setNow('cut')
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => $('.check-failed') !== null, '“지금 상태를 불러오지 못했습니다”가 없음')
  await sleep(150)
  out.failed = checkView()

  // (2) 옛 값이 옴: 들어가지 않음
  setNow({ status: 200, body: old })
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => mainText().includes(MESSAGES.CHECK_NOT_SAVED), '“저장되지 않았습니다”가 없음')
  await sleep(150)
  out.notSaved = checkView()

  // (3) 다시 보내 답을 못 받음 → 새 값이 옴: 들어감
  await send(form(), 'cut', () => buttonByText('지금 상태 확인') !== undefined)
  out.cutAgain = checkView()
  setNow({ status: 200, body: { ...old, ...STORED } })
  buttonByText('지금 상태 확인')!.click()
  await waitFor(() => $('input[name="display_name"]') === null, '고치기가 닫히지 않음')
  await waitUntil(() => statusNotices().length > 0, 3_000)
  await sleep(300)
  out.saved = checkView()
}

/** 재점검 E2-8: 확인창을 “취소”·Esc(cancel 이벤트)로 닫으면 연 단추로, 단추가 꺼지면 같은 칸의 첫 입력으로 포커스 */
async function runFocus(out: Record<string, unknown>) {
  await waitFor(() => section('member-role') !== null && section('member-delete') !== null, '회원 상세가 그려지지 않음')
  await sleep(200)
  out.captions = $$('main p.caption').map((one) => one.textContent)
  const closeBy = async (how: 'stay' | 'esc') => {
    const dialog = openDialog()!
    if (how === 'stay') buttonByText('취소', dialog)!.click()
    else dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    await waitFor(() => openDialog() === null, '확인창이 닫히지 않음', 3_000)
    await sleep(100)
  }
  const openBy = async (button: HTMLButtonElement) => {
    button.focus()
    button.click()
    await waitFor(() => openDialog() !== null, '확인창이 열리지 않음')
    await sleep(100)
  }
  const saves = saveCount()
  const result: Record<string, string> = {}
  for (const [name, sectionId, text] of [
    ['off', 'member-status', '계정 끄기'],
    ['delete', 'member-delete', '삭제'],
  ] as const) {
    for (const how of ['stay', 'esc'] as const) {
      await openBy(buttonByText(text, section(sectionId)!)!)
      result[`${name}-${how}-inDialog`] = active()
      await closeBy(how)
      result[`${name}-${how}`] = active()
    }
  }
  for (const how of ['stay', 'esc'] as const) {
    const select = $<HTMLSelectElement>('select[name="role"]', section('member-role')!)!
    choose(select, 'GENERAL')
    await sleep(100)
    await openBy(buttonByText('역할 바꾸기', section('member-role')!)!)
    await closeBy(how)
    result[`role-${how}`] = active()
    result[`role-${how}-value`] = $<HTMLSelectElement>('select[name="role"]', section('member-role')!)!.value
  }
  out.focus = result
  out.sent = saveCount() - saves
}

/** 재점검 E2-11: 회원 등록의 403은 비밀번호 칸을 비우지 않음. 409 중복은 그 칸으로 포커스 */
async function runMemberNew(out: Record<string, unknown>) {
  await waitFor(() => $('main form') !== null && $('[name="login_id"]') !== null, '회원 등록 화면이 그려지지 않음')
  const form = $<HTMLFormElement>('main form')
  type(field('login_id'), 'new_user')
  type(field('display_name'), '새 사람')
  type(field('email'), 'new@example.com')
  type(field('phone'), '010-1234-5678')
  type(field('password'), 'abcdefghijkl1')
  type(field('password_confirm'), 'abcdefghijkl1')
  field('phone').focus()
  const meBefore = count('GET /api/auth/me')
  await send(form, FORBIDDEN, () => warnings().length > 0)
  await waitUntil(() => count('GET /api/auth/me') > meBefore, 3_000)
  await sleep(300)
  out.forbidden = {
    ...permissionView(),
    passwords: [field('password').value, field('password_confirm').value],
    warnings: warnings(),
    form: $('main form') !== null,
    active: active(),
  }
  field('phone').focus()
  await send(form, { status: 409, body: { code: 'DUPLICATE_EMAIL', message: '이미 쓰는 이메일입니다', field: 'email' } }, () =>
    $$('p.field-error').length > 0,
  )
  out.duplicate = {
    active: active(),
    emailErrors: $$('p.field-error', field('email').closest('.field')!).map((one) => one.textContent),
  }
}

/** 0이나 빈칸만 든 글자 조각(보이지 않게 남은 차트 글자) */
const zeroTexts = () => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const found: string[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.textContent?.trim() === '0') found.push((node.parentElement?.id || node.parentElement?.tagName) ?? '?')
  }
  return found
}

/** 재점검 E1-14: 차트 화면에서 내 정보·로그인 화면으로 옮기면 recharts의 글자 재기 span이 남지 않음 */
async function runChart(out: Record<string, unknown>) {
  await waitFor(() => $('svg.recharts-surface') !== null, '차트가 그려지지 않음')
  await waitUntil(() => document.getElementById('recharts_measurement_span') !== null, 3_000)
  out.onChart = {
    span: document.getElementById('recharts_measurement_span') !== null,
    ticks: $$('.recharts-cartesian-axis-tick').map((one) => one.textContent),
  }
  await router.navigate('/me')
  await waitFor(() => mainText().includes('qa_super'), '내 정보가 그려지지 않음')
  await sleep(300)
  out.me = { span: document.getElementById('recharts_measurement_span') !== null, zeros: zeroTexts() }
  await router.navigate('/chart')
  await waitFor(() => $('svg.recharts-surface') !== null, '차트가 다시 그려지지 않음')
  await waitUntil(() => document.getElementById('recharts_measurement_span') !== null, 3_000)
  out.again = { span: document.getElementById('recharts_measurement_span') !== null }
  await router.navigate('/login')
  await waitFor(() => $('h1')?.textContent === '로그인', '로그인 화면이 그려지지 않음')
  await sleep(300)
  out.login = { span: document.getElementById('recharts_measurement_span') !== null, zeros: zeroTexts() }
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'human') await runSearch403(out, true)
    else if (mode === 'kept') await runSearch403(out, false)
    else if (mode === 'link') await runLink(out)
    else if (mode === 'auto') await runAuto(out)
    else if (mode === 'super') await runSuper(out)
    else if (mode === 'me')
      await runCheck(out, '고치기', (answer) => (profileAnswer = answer), PROFILE, () => mainText().includes('qa_super'))
    else if (mode === 'detail')
      await runCheck(out, '정보 고치기', (answer) => (memberAnswer = answer), MEMBER, () => mainText().includes('mid01'))
    else if (mode === 'focus') await runFocus(out)
    else if (mode === 'memberNew') await runMemberNew(out)
    else if (mode === 'chart') await runChart(out)
    else out.error = `모르는 할 일 ${mode}`
  } catch (error) {
    out.error = `${String(error)} (주소 ${where()}, 포커스 ${active()})`
  }
  out.got = got
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
