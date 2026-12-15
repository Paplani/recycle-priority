// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 C2(점검 요청·조치 요청)의 화면 시험용 화면.
// tests/recheckC2.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
//   reqSaved:    수거함 상세의 점검 요청. 사유 칸 오류 뒤 칸을 고치면 그 문구가 지워짐(재E4-6), 저장의 답을 못 받은 뒤
//                “지금 상태 확인” → 요청이 들어가 있어 “저장됐습니다”, 경고가 지워짐(재E4-1)
//   reqNotSaved: 같은 곳. “지금 상태 확인”이 먼저 실패하면 경고·단추를 두고 “지금 상태를 불러오지 못했습니다”, 다시 누르면
//                요청이 없어 경고를 지우고 “저장되지 않았습니다. 다시 저장해 주세요”, 쓴 사유는 칸에 그대로(재E4-1)
//   startConflict: 조치 요청 상세의 검토 시작이 409. 지금도 접수면 쓴 이유를 칸에 그대로, 다시 409이고 지금은 끝난 요청이면
//                읽기 글 “앞에서 쓴 검토 시작 이유 (저장되지 않음)”(Q-225)
//   finishSame:  완료가 409이고 지금도 검토 중: 쓴 사유가 칸에 그대로(Q-225). “지금 상태 다시 불러오기”를 누르면 앞 충돌 문구를
//                지우고 지금 상태로 그림(재E4-4). 그 뒤 사유 칸 오류(400) → 칸을 고치면 그 문구가 지워짐(재E4-6)
//   finishOther: 완료가 409이고 지금은 다른 관리자가 끝냄: 읽기 글 “앞에서 쓴 처리 사유 (저장되지 않음)”, 다시 불러오면
//                충돌 문구만 지워지고 읽기 글은 남음(Q-225, 재E4-4)
//   startCheck:  검토 시작의 답을 못 받음 → “지금 상태 확인”. 내 처리 기록이 있으면 “저장됐습니다”, 완료도 같음(Q-203)
//   finishCheck: 완료의 답을 못 받음 → 확인이 먼저 실패하면 경고·단추와 “지금 상태를 불러오지 못했습니다”, 다시 누르면
//                들어가지 않아 “저장되지 않았습니다. 다시 저장해 주세요”, 쓴 것은 칸에 그대로(Q-203)
//   otherCheck:  보류의 답을 못 받았는데 다른 관리자가 완료로 끝냄 → “다른 사람이 먼저 바꿨습니다”와 지금 상태, 읽기 글(Q-309)
//   startTaken:  검토 시작의 답을 못 받았는데 다른 관리자가 같은 값으로 검토를 시작함 → 같은 문구. 이어서 완료하면 지워짐(Q-309)
//   startCancelled: 검토 시작의 답을 못 받았는데 요청한 사용자가 취소함 → 같은 문구, 쓴 이유는 읽기 글(Q-309)
//   startNotSaved: 검토 시작이 들어가지 않았고 지금도 접수 → “저장되지 않았습니다. 다시 저장해 주세요”, 쓴 이유는 칸에 그대로
//   reqNewer:    점검 요청이 409 NEWER_RESULT → “새 결과 보기”와 그 아래 “점검 요청” 단추 사이 간격
//   queueNewer:  대기 목록에 담기가 409 NEWER_RESULT → “새 결과 보기”와 그 아래 “담기” 단추 사이 간격
//   queueUnknown: 대기 목록에 담기의 답을 못 받음 → “대기 목록에서 확인”과 그 아래 “담기” 단추 사이 간격
// 실제 화면(수거함 상세 BinDetailPage, 조치 요청 상세 InspectionDetailPage)을 실제 화면 틀(src/auth/Layout.tsx)에 넣는다.
// 서버는 부르지 않는다: 흉내 fetch가 답한다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import type { BinRow } from '../../src/api/dashboard.ts'
import { MESSAGES } from '../../src/api/messages.ts'
import { Layout, type RouteHandle } from '../../src/auth/Layout.tsx'
import { queryClient } from '../../src/lib/queryClient.ts'
import { InspectionDetailPage } from '../../src/pages/admin/InspectionDetailPage.tsx'
import { BinDetailPage } from '../../src/pages/BinDetailPage.tsx'
import { QueueAdd } from '../../src/pages/bins/QueueAdd.tsx'
import '../../src/styles.css'
import { waitFor } from './waitFor.ts'

const mode = location.hash.slice(1)
const admin = !mode.startsWith('req')

const P = '2026-11-30 00:00:00'
const E = '2026-12-01 00:00:00'
const U = '2026-12-01 09:00:00'
const period = { start: P, end: E }
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** 서버의 처리 충돌 문구(backend error_codes VERSION_CONFLICT) */
const CONFLICT = '다른 사람이 먼저 바꿨습니다'

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
queryClient.setQueryData(
  ['me'],
  admin
    ? {
        user: { id: 1, login_id: 'test_admin', display_name: '시험 관리자', role: 'ADMIN' },
        menus: [
          { code: 'ACTIONS', name: '조치 요청 처리', path: '/admin/inspections', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'UPDATE'] },
          // “대기 목록에서 확인”은 대기 목록을 조회할 수 있을 때만 보인다.
          ...(mode === 'queueUnknown'
            ? [{ code: 'QUEUE', name: '대기 목록', path: '/admin/queue', area: 'ADMIN', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE'] }]
            : []),
        ],
        first_path: '/admin/inspections',
      }
    : {
        user: { id: 2, login_id: 'test_user', display_name: '시험 사용자', role: 'USER' },
        menus: [
          { code: 'BINS', name: '목록·상세', path: '/bins', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ'] },
          { code: 'INSPECTIONS', name: '내 점검 요청', path: '/requests', area: 'USER', in_nav: true, actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE'] },
        ],
        first_path: '/bins',
      },
)

// ── 수거함 상세(사용자) ──
const BIN = {
  rank: 1,
  bin_id: 'B001',
  bin_name: '시험 수거함 1',
  zone_id: 'PZ005',
  zone_name: '구역5',
  bin_type: '종이팩',
  fill_pct: '90.00',
  threshold_pct: '80.00',
  over_by: '10.00',
  measured_at: '2026-11-30 23:00:00',
  days_ago: 0,
  last_collected_at: null,
  state: 'OVER',
  queued: false,
}
const POINTS = [0, 6, 12, 18].map((hour) => ({
  hour_start: `2026-11-30 ${String(hour).padStart(2, '0')}:00:00`,
  measurement_count: 4,
  over_count: 1,
  avg_fill_pct: '70.00',
}))
/** 서버에 있는 내 요청 */
let myRequest: Record<string, unknown> | null = null
/** 다음 POST /api/inspections의 답. 'unknown'이면 보낸 뒤 답이 끊김(saved면 서버에는 들어감) */
const posts: ({ unknown: true; saved: boolean } | { status: number; body: unknown })[] = []
/** 다음 GET /api/bins/B001을 몇 번 실패시킬지 */
let binFails = 0

// ── 조치 요청 상세(관리자) ──
const SNAPSHOT = { period, state: 'OVER', measured_at: '2026-11-30 23:00:00', fill_pct: '90.00', threshold_pct: '80.00' }
let detail: Record<string, unknown> = {
  id: 7,
  bin_id: 'B001',
  bin_name: '시험 수거함 1',
  zone_id: 'PZ005',
  zone_name: '구역5',
  period_start: P,
  reason: '넘쳐 보임',
  status: mode.startsWith('start') ? 'RECEIVED' : 'REVIEWING',
  result: null,
  handle_reason: null,
  created_at: '2026-12-01 10:00:00',
  handled_at: null,
  version: 2,
  requested: SNAPSHOT,
  current: SNAPSHOT,
  requester: { id: 2, login_id: 'test_user', display_name: '시험 사용자' },
  handler: null,
  logs: [],
}
/** 다음 PATCH의 답. then은 그 답을 주기 전에 서버 상태를 바꾼다(다른 관리자가 먼저 바꿈). */
const patches: { status: number; body: unknown; then?: Record<string, unknown> }[] = []
/** 다음 GET /api/admin/inspections/7을 몇 번 실패시킬지 */
let detailFails = 0
const got: Record<string, number> = {}
const sentBodies: unknown[] = []

/** 더 새로운 결과가 있을 때의 답 */
const NEWER = { code: 'NEWER_RESULT', message: '더 새로운 결과가 있습니다. 다시 확인해 주세요' }

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(listNowPage.tsx와 같은 까닭). */
function reply(status: number, body: unknown) {
  const text = JSON.stringify(body)
  return { status, blob: async () => ({ text: async () => text }) } as unknown as Response
}

window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const method = init.method ?? 'GET'
  const path = url.pathname
  if (path === '/api/auth/csrf') return reply(200, { csrf_token: 't1' })
  got[`${method} ${path}`] = (got[`${method} ${path}`] ?? 0) + 1
  await sleep(60)
  if (path === '/api/periods') return reply(200, [{ ...period, uploaded_at: U }])
  if (path === '/api/bins/B001' && method === 'GET') {
    if (binFails > 0) {
      binFails -= 1
      throw new TypeError('Failed to fetch')
    }
    return reply(200, { result_state: 'OK', period, uploaded_at: U, ...BIN, points: POINTS, is_latest_period: true, my_request: myRequest })
  }
  if (path === '/api/inspections' && method === 'POST') {
    const body = JSON.parse(String(init.body)) as { reason: string }
    sentBodies.push(body)
    const next = posts.shift()
    if (!next) throw new TypeError('Failed to fetch')
    if ('unknown' in next) {
      if (next.saved) {
        myRequest = {
          id: 11,
          status: 'RECEIVED',
          result: null,
          reason: body.reason.trim(),
          handle_reason: null,
          created_at: '2026-12-01 11:00:00',
          handled_at: null,
        }
      }
      throw new TypeError('Failed to fetch')
    }
    return reply(next.status, next.body)
  }
  if (path === '/api/admin/queue' && method === 'POST') {
    if (mode === 'queueUnknown') throw new TypeError('Failed to fetch') // 답을 못 받음
    return reply(409, NEWER)
  }
  if (path === '/api/inspections' && method === 'GET') return reply(200, { items: [], total: 0, page: 1, size: 20 })
  if (path === '/api/admin/inspections/7' && method === 'GET') {
    if (detailFails > 0) {
      detailFails -= 1
      throw new TypeError('Failed to fetch')
    }
    return reply(200, detail)
  }
  if (path === '/api/admin/inspections/7' && method === 'PATCH') {
    sentBodies.push(JSON.parse(String(init.body)))
    const next = patches.shift()
    if (!next) throw new TypeError('Failed to fetch')
    if (next.then) detail = { ...detail, ...next.then }
    if (next.status === 0) throw new TypeError('Failed to fetch') // 답을 못 받음
    return reply(next.status, next.body)
  }
  if (path === '/api/admin/inspections' && method === 'GET') return reply(200, { items: [], total: 0, page: 1, size: 20 })
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const START: Record<string, string> = {
  reqSaved: `/bins/B001?period=${encodeURIComponent(P)}`,
  reqNotSaved: `/bins/B001?period=${encodeURIComponent(P)}`,
  reqNewer: `/bins/B001?period=${encodeURIComponent(P)}`,
  queueNewer: '/queue-add',
  queueUnknown: '/queue-add',
}
const router = createMemoryRouter(
  [
    {
      element: <Outlet />,
      children: [
        {
          element: <Layout />,
          children: [
            { path: '/bins/:id', element: <BinDetailPage />, handle: { menu: 'BINS' } satisfies RouteHandle },
            { path: '/admin/inspections/:id', element: <InspectionDetailPage />, handle: { menu: 'ACTIONS', area: 'ADMIN' } as RouteHandle },
            {
              path: '/queue-add',
              element: <QueueAdd row={BIN as BinRow} period={P} onNewer={() => {}} onClose={() => {}} />,
              handle: { menu: 'ACTIONS', area: 'ADMIN' } as RouteHandle,
            },
          ],
        },
      ],
    },
  ],
  { initialEntries: [START[mode] ?? '/admin/inspections/7'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const text = (element: Element | null | undefined) => (element?.textContent ?? '').trim()
/** React가 받는 방법으로 칸 값을 바꾼다. */
function setValue(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const proto =
    element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}
function buttonIn(root: Element | null, label: string) {
  return [...(root?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((one) => text(one) === label)
}

/** 충돌했거나 답을 못 받은 뒤의 단추(또는 단추 모양 링크) 아래 끝에서 그다음 요소 위 끝까지(px). 다음 요소의 글자도 함께 적는다. 단추가 없으면 null */
function gapBelow(root: Element | null, label: string) {
  const button = [...(root?.querySelectorAll('.buttons .btn') ?? [])].find((one) => text(one) === label)
  const next = button?.closest('.buttons')?.nextElementSibling
  if (!button || !next) return null
  return { next: text(next), px: next.getBoundingClientRect().top - button.getBoundingClientRect().bottom }
}

// ── 점검 요청 ──
const card = () => $('section[aria-labelledby="my-request"]')
const reason = () => card()?.querySelector<HTMLTextAreaElement>('textarea[name="reason"]') ?? null
const fieldErrors = (root: Element | null) => [...(root?.querySelectorAll('.field-error') ?? [])].map(text)
const warns = (root: Element | null) => [...(root?.querySelectorAll('.notice-warn') ?? [])].map(text)
const notices = (root: Element | null) => [...(root?.querySelectorAll('[role="status"]') ?? [])].map(text)
function lookCard() {
  return {
    fieldErrors: fieldErrors(card()),
    warns: warns(card()),
    notices: notices(card()),
    reason: reason()?.value ?? null,
    checkButton: buttonIn(card(), '지금 상태 확인') !== undefined,
    formShown: reason() !== null,
    sub: [...(card()?.querySelectorAll('.sub') ?? [])].map(text),
  }
}
async function sendRequest() {
  buttonIn(card(), '점검 요청')!.click()
}

async function runReqSaved(out: Record<string, unknown>) {
  await waitFor(() => reason() !== null, '점검 요청 칸이 없음')
  // 재E4-6: 사유 칸 오류 뒤 칸을 고치면 그 문구가 지워진다.
  posts.push({ status: 400, body: { code: 'VALIDATION_ERROR', message: '사유는 500자까지 쓸 수 있습니다', field: 'reason' } })
  setValue(reason()!, '넘쳐 보임')
  await sleep(50)
  await sendRequest()
  await waitFor(() => fieldErrors(card()).length > 0, '사유 칸 오류가 없음')
  out.fieldError = lookCard()
  setValue(reason()!, '넘쳐 보임  ')
  await sleep(100)
  out.edited = lookCard()
  // 재E4-1: 답을 못 받음(서버에는 들어감) → 지금 상태 확인 → 저장됐습니다
  posts.push({ unknown: true, saved: true })
  await sendRequest()
  await waitFor(() => buttonIn(card(), '지금 상태 확인') !== undefined, '지금 상태 확인 단추가 없음')
  out.unknown = lookCard()
  const binGets = got['GET /api/bins/B001'] ?? 0
  buttonIn(card(), '지금 상태 확인')!.click()
  await waitFor(() => notices(card()).includes(MESSAGES.CHECK_SAVED), '저장됐습니다가 없음')
  await sleep(150)
  out.checked = { ...lookCard(), binGets: (got['GET /api/bins/B001'] ?? 0) - binGets, sent: sentBodies }
}

async function runReqNotSaved(out: Record<string, unknown>) {
  await waitFor(() => reason() !== null, '점검 요청 칸이 없음')
  setValue(reason()!, '뚜껑이 깨짐')
  await sleep(50)
  posts.push({ unknown: true, saved: false })
  await sendRequest()
  await waitFor(() => buttonIn(card(), '지금 상태 확인') !== undefined, '지금 상태 확인 단추가 없음')
  out.unknown = lookCard()
  // 확인도 실패 → 경고와 단추를 두고 그 아래 한 줄
  binFails = 1
  buttonIn(card(), '지금 상태 확인')!.click()
  await waitFor(() => (text(card()).includes(MESSAGES.CHECK_FAILED)), '불러오지 못했습니다가 없음')
  await sleep(100)
  out.checkFailed = { ...lookCard(), pageAlerts: [...document.querySelectorAll('[role="alert"]')].map(text) }
  // 다시 누름 → 요청이 없음 → 저장되지 않았습니다
  buttonIn(card(), '지금 상태 확인')!.click()
  await waitFor(() => warns(card()).includes(MESSAGES.CHECK_NOT_SAVED), '저장되지 않았습니다가 없음')
  await sleep(100)
  out.checked = lookCard()
}

async function runReqNewer(out: Record<string, unknown>) {
  await waitFor(() => reason() !== null, '점검 요청 칸이 없음')
  setValue(reason()!, '넘쳐 보임')
  await sleep(50)
  posts.push({ status: 409, body: NEWER })
  await sendRequest()
  await waitFor(() => buttonIn(card(), '새 결과 보기') !== undefined, '새 결과 보기 단추가 없음')
  await sleep(100)
  out.gap = gapBelow(card(), '새 결과 보기')
}

async function runQueueNewer(out: Record<string, unknown>) {
  const form = () => $('section[aria-labelledby="queue-add"]')
  await waitFor(() => buttonIn(form(), '담기') !== undefined, '담기 단추가 없음')
  buttonIn(form(), '담기')!.click()
  await waitFor(() => buttonIn(form(), '새 결과 보기') !== undefined, '새 결과 보기 단추가 없음')
  await sleep(100)
  out.gap = gapBelow(form(), '새 결과 보기')
}

async function runQueueUnknown(out: Record<string, unknown>) {
  const form = () => $('section[aria-labelledby="queue-add"]')
  await waitFor(() => buttonIn(form(), '담기') !== undefined, '담기 단추가 없음')
  buttonIn(form(), '담기')!.click()
  await waitFor(() => text(form()).includes('대기 목록에서 확인'), '대기 목록에서 확인 단추가 없음')
  await sleep(100)
  out.gap = gapBelow(form(), '대기 목록에서 확인')
}

// ── 조치 요청 상세 ──
const panel = () => $('section[aria-labelledby="handle"]')
const panelReason = () => panel()?.querySelector<HTMLTextAreaElement>('textarea[name="reason"]') ?? null
function lookPanel() {
  return {
    status: text($('.facts-detail dd strong')),
    reason: panelReason()?.value ?? null,
    alerts: [...(panel()?.querySelectorAll('[role="alert"]') ?? [])].map(text),
    fieldErrors: fieldErrors(panel()),
    kept: [...(panel()?.querySelectorAll('.notice[role="status"]') ?? [])].map((one) => ({
      title: text(one.querySelector('strong')),
      body: text(one.querySelector('.pre')),
    })),
    reloadButton: buttonIn(panel(), '지금 상태 다시 불러오기') !== undefined,
    reloadGap: gapBelow(panel(), '지금 상태 다시 불러오기'),
    gets: got['GET /api/admin/inspections/7'] ?? 0,
  }
}
const conflict = (current: Record<string, unknown>) => ({
  status: 409,
  body: { code: 'VERSION_CONFLICT', message: CONFLICT, current },
})

async function runStartConflict(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '검토 시작 칸이 없음')
  setValue(panelReason()!, '먼저 봄')
  await sleep(50)
  // 1) 409인데 지금도 접수(같은 처리를 할 수 있음) → 쓴 이유는 칸에 그대로
  patches.push({ ...conflict({ status: 'RECEIVED' }), then: { version: 3 } })
  buttonIn(panel(), '검토 시작')!.click()
  await waitFor(() => lookPanel().alerts.some((one) => one.includes(CONFLICT)), '충돌 문구가 없음')
  await sleep(200)
  out.same = lookPanel()
  // 2) 409이고 지금은 다른 관리자가 시작해 끝냄 → 읽기 글과 (저장되지 않음)
  patches.push({
    ...conflict({ status: 'DONE', result: 'NEED_COLLECT' }),
    then: { version: 5, status: 'DONE', result: 'NEED_COLLECT', handle_reason: '다른 관리자', handled_at: U },
  })
  buttonIn(panel(), '검토 시작')!.click()
  await waitFor(() => panelReason() === null && lookPanel().kept.length > 0, '읽기 글이 없음')
  await sleep(200)
  out.other = lookPanel()
}

async function fillFinish(reasonText: string, status: 'DONE' | 'HELD' = 'DONE') {
  panel()!.querySelector<HTMLInputElement>(`input[name="status"][value="${status}"]`)!.click()
  await sleep(50)
  setValue(panel()!.querySelector<HTMLSelectElement>('select[name="result"]')!, status === 'DONE' ? 'NEED_COLLECT' : 'ON_HOLD')
  await sleep(50)
  setValue(panelReason()!, reasonText)
  await sleep(50)
}

async function runFinishSame(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '처리 사유 칸이 없음')
  await fillFinish('수거차 보냄')
  patches.push({ ...conflict({ status: 'REVIEWING' }), then: { version: 3 } })
  buttonIn(panel(), '처리 저장')!.click()
  await waitFor(() => lookPanel().alerts.some((one) => one.includes(CONFLICT)), '충돌 문구가 없음')
  await sleep(200)
  out.conflict = lookPanel()
  // 재E4-4: 다시 불러오면 앞 충돌 문구를 지움
  const before = lookPanel().gets
  buttonIn(panel(), '지금 상태 다시 불러오기')!.click()
  await waitFor(() => lookPanel().gets > before, '다시 불러오지 않음')
  await sleep(200)
  out.reloaded = lookPanel()
  // 재E4-6: 사유 칸 오류 뒤 칸을 고치면 그 문구가 지워짐
  patches.push({ status: 400, body: { code: 'VALIDATION_ERROR', message: '사유는 500자까지 쓸 수 있습니다', field: 'reason' } })
  buttonIn(panel(), '처리 저장')!.click()
  await waitFor(() => lookPanel().fieldErrors.length > 0, '사유 칸 오류가 없음')
  out.fieldError = lookPanel()
  setValue(panelReason()!, '수거차 보냄.')
  await sleep(100)
  out.edited = { ...lookPanel(), sent: sentBodies }
}

async function runFinishOther(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '처리 사유 칸이 없음')
  await fillFinish('수거차 보냄')
  patches.push({
    ...conflict({ status: 'HELD', result: 'ON_HOLD' }),
    then: { version: 4, status: 'HELD', result: 'ON_HOLD', handle_reason: '다른 관리자', handled_at: U },
  })
  buttonIn(panel(), '처리 저장')!.click()
  await waitFor(() => panelReason() === null && lookPanel().kept.length > 0, '읽기 글이 없음')
  await sleep(200)
  out.conflict = lookPanel()
  const before = lookPanel().gets
  buttonIn(panel(), '지금 상태 다시 불러오기')!.click()
  await waitFor(() => lookPanel().gets > before, '다시 불러오지 않음')
  await sleep(200)
  out.reloaded = lookPanel()
}

const ME = { id: 1, login_id: 'test_admin', display_name: '시험 관리자' }
const OTHER = { id: 9, login_id: 'other_admin', display_name: '다른 관리자' }
const START_LOG = { from_status: 'RECEIVED', to_status: 'REVIEWING', result: null, reason: '먼저 봄', actor: ME, created_at: U }
const DONE_LOG = { from_status: 'REVIEWING', to_status: 'DONE', result: 'NEED_COLLECT', reason: '수거차 보냄', actor: ME, created_at: U }
/** 처리를 보냈는데 답을 못 받음. then은 서버에 들어간 것 */
const cut = (then?: Record<string, unknown>) => ({ status: 0, body: null, then })
const checkButton = () => buttonIn(panel(), '지금 상태 확인')
/** 이 상세 화면 전체의 경고 */
const pageAlerts = () => [...document.querySelectorAll('[role="alert"]')].map(text)
const lookCheck = () => ({
  ...lookPanel(),
  kept: lookPanel().kept.filter((one) => one.title !== ''),
  notices: [...(panel()?.querySelectorAll('p.notice[role="status"]') ?? [])].map(text),
  checkButton: checkButton() !== undefined,
  pageAlerts: pageAlerts(),
  done: panel()?.querySelector<HTMLInputElement>('input[name="status"][value="DONE"]')?.checked ?? null,
  result: panel()?.querySelector<HTMLSelectElement>('select[name="result"]')?.value ?? null,
  sends: sentBodies.length,
})

async function runStartCheck(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '검토 시작 칸이 없음')
  setValue(panelReason()!, '먼저 봄 ')
  await sleep(50)
  patches.push(cut({ version: 3, status: 'REVIEWING', logs: [START_LOG] }))
  buttonIn(panel(), '검토 시작')!.click()
  await waitFor(() => checkButton() !== undefined, '지금 상태 확인 단추가 없음')
  out.unknown = lookCheck()
  checkButton()!.click()
  await waitFor(() => lookCheck().notices.includes(MESSAGES.CHECK_SAVED), '저장됐습니다가 없음')
  await sleep(200)
  out.started = lookCheck()
  // 이어서 완료도 같음
  await fillFinish('수거차 보냄')
  const finished = { version: 4, status: 'DONE', result: 'NEED_COLLECT', handle_reason: '수거차 보냄', handled_at: U }
  patches.push(cut({ ...finished, logs: [START_LOG, DONE_LOG] }))
  buttonIn(panel(), '처리 저장')!.click()
  await waitFor(() => checkButton() !== undefined, '지금 상태 확인 단추가 없음(완료)')
  checkButton()!.click()
  await waitFor(() => lookCheck().notices.includes(MESSAGES.CHECK_SAVED), '저장됐습니다가 없음(완료)')
  await sleep(200)
  out.finished = lookCheck()
}

async function runFinishCheck(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '처리 사유 칸이 없음')
  await fillFinish('수거차 보냄')
  patches.push(cut())
  buttonIn(panel(), '처리 저장')!.click()
  await waitFor(() => checkButton() !== undefined, '지금 상태 확인 단추가 없음')
  // 확인도 실패
  detailFails = 1
  checkButton()!.click()
  await waitFor(() => text(panel()).includes(MESSAGES.CHECK_FAILED), '불러오지 못했습니다가 없음')
  await sleep(200)
  out.checkFailed = lookCheck()
  // 다시 누름: 들어가지 않음. 그사이 버전은 바뀌어 있음
  detail = { ...detail, version: 8 }
  checkButton()!.click()
  await waitFor(() => lookCheck().alerts.includes(MESSAGES.CHECK_NOT_SAVED), '저장되지 않았습니다가 없음')
  await sleep(200)
  out.notSaved = lookCheck()
  // 다시 저장: 지금 버전으로 보내고 앞 문구가 지워짐
  patches.push({ status: 200, body: {}, then: { version: 9, status: 'DONE', result: 'NEED_COLLECT', handle_reason: '수거차 보냄', logs: [DONE_LOG] } })
  buttonIn(panel(), '처리 저장')!.click()
  await waitFor(() => lookPanel().status === '완료', '다시 저장되지 않음')
  await sleep(200)
  out.again = { ...lookCheck(), sent: sentBodies }
}

/** 답을 못 받은 뒤 “지금 상태 확인”을 누르고, 지금 상태(status)로 그려질 때까지 기다린다. 어떤 문구가 나왔는지는 시험이 본다. */
async function checkUntil(status: string) {
  await waitFor(() => checkButton() !== undefined, '지금 상태 확인 단추가 없음')
  checkButton()!.click()
  await waitFor(() => lookPanel().status === status, `${status} 상태로 그려지지 않음`)
  await sleep(200)
  return lookCheck()
}

async function runOtherCheck(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '처리 사유 칸이 없음')
  await fillFinish('내일 다시 봄', 'HELD')
  patches.push(
    cut({ version: 4, status: 'DONE', result: 'NEED_COLLECT', handle_reason: '수거차 보냄', handled_at: U, logs: [{ ...DONE_LOG, actor: OTHER }] }),
  )
  buttonIn(panel(), '처리 저장')!.click()
  out.other = { ...(await checkUntil('완료')), sent: sentBodies }
}

async function runStartTaken(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '검토 시작 칸이 없음')
  setValue(panelReason()!, '먼저 봄')
  await sleep(50)
  patches.push(cut({ version: 3, status: 'REVIEWING', logs: [{ ...START_LOG, actor: OTHER }] }))
  buttonIn(panel(), '검토 시작')!.click()
  out.taken = await checkUntil('검토 중')
  // 이어서 완료를 저장하면 앞 문구가 지워짐
  await fillFinish('수거차 보냄')
  patches.push({ status: 200, body: {}, then: { version: 4, status: 'DONE', result: 'NEED_COLLECT', handle_reason: '수거차 보냄', logs: [DONE_LOG] } })
  buttonIn(panel(), '처리 저장')!.click()
  await waitFor(() => lookPanel().status === '완료', '완료가 저장되지 않음')
  await sleep(200)
  out.finished = lookCheck()
}

async function runStartCancelled(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '검토 시작 칸이 없음')
  setValue(panelReason()!, '먼저 봄')
  await sleep(50)
  const log = { ...START_LOG, to_status: 'CANCELLED', reason: null, actor: { id: 2, login_id: 'test_user', display_name: '시험 사용자' } }
  patches.push(cut({ version: 3, status: 'CANCELLED', logs: [log] }))
  buttonIn(panel(), '검토 시작')!.click()
  out.cancelled = await checkUntil('취소')
}

async function runStartNotSaved(out: Record<string, unknown>) {
  await waitFor(() => panelReason() !== null, '검토 시작 칸이 없음')
  setValue(panelReason()!, '먼저 봄')
  await sleep(50)
  patches.push(cut())
  buttonIn(panel(), '검토 시작')!.click()
  await waitFor(() => checkButton() !== undefined, '지금 상태 확인 단추가 없음')
  checkButton()!.click()
  await waitFor(() => checkButton() === undefined, '저장 경고가 지워지지 않음')
  await sleep(200)
  out.notSaved = lookCheck()
}

async function run() {
  const out: Record<string, unknown> = { mode }
  try {
    if (mode === 'reqSaved') await runReqSaved(out)
    else if (mode === 'reqNotSaved') await runReqNotSaved(out)
    else if (mode === 'reqNewer') await runReqNewer(out)
    else if (mode === 'queueNewer') await runQueueNewer(out)
    else if (mode === 'queueUnknown') await runQueueUnknown(out)
    else if (mode === 'startConflict') await runStartConflict(out)
    else if (mode === 'finishSame') await runFinishSame(out)
    else if (mode === 'finishOther') await runFinishOther(out)
    else if (mode === 'startCheck') await runStartCheck(out)
    else if (mode === 'finishCheck') await runFinishCheck(out)
    else if (mode === 'otherCheck') await runOtherCheck(out)
    else if (mode === 'startTaken') await runStartTaken(out)
    else if (mode === 'startCancelled') await runStartCancelled(out)
    else if (mode === 'startNotSaved') await runStartNotSaved(out)
  } catch (error) {
    out.error = String(error)
    out.body = text(document.body).slice(0, 800)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
