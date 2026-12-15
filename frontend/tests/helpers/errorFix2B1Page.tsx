// 오류·디자인 점검 뒤 사용자 결정(2026-12-09 Q-202·Q-207·Q-208·Q-211·Q-212) 가운데 관리자 “결과 관리” 화면의 화면 시험용 화면.
// tests/errorFix2B1Screen.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
//   wide:      1280. 파일 고르기 단추와 “고른 파일 없음”, 숨긴 파일 칸의 이름·포커스, 두 파일을 올린 뒤 칸 비움,
//              미리보기가 올릴 칸·검사 요약 아래 전체 너비, 빠진 수거함 알림, 반영 500의 덧붙임과 문의 번호 줄, 다시 반영하면 404 BUNDLE_REPLACED
//   kind:      KIND_MISMATCH 400. 파일 칸 아래 서버 문구, 오류 n건·CSV 없음, “오류가 있는 파일:” 줄의 색
//   conflict:  390. FILE_CONFLICT 한 건이 줄 오류 표의 한 줄, 이유 칸 줄바꿈(옆으로 밀지 않음)
//   replaced:  묶음 GET이 status REPLACED
//   staleGet:  묶음 GET이 status STALE
//   stale:     반영이 409 STALE_UPLOAD
// 실제 결과 관리 화면(ResultsPage)을 넣는다. 서버는 부르지 않는다: 흉내 fetch가 할 일마다 정한 답을 준다.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { queryClient } from '../../src/lib/queryClient.ts'
import { ResultsPage } from '../../src/pages/admin/ResultsPage.tsx'
import '../../src/styles.css'
import { waitFor, waitUntil } from './waitFor.ts'

const mode = location.hash.slice(1)
const U = '2026-12-01 09:00:00'
const PERIOD = { start: '2026-11-30 00:00:00', end: '2026-11-30 12:00:00' }
const REPLACED = '다른 창에서 결과 화면을 열어 이 창의 파일이 버려졌습니다. 다시 올려 주세요'
const STALE = '다른 관리자가 이 기간을 먼저 반영해, 올린 파일은 버렸습니다.'
const KIND_HOURLY = '고른 결과 종류와 다른 파일입니다(시간대 파일로 보입니다)'
const CONFLICT = '두 파일의 내용이 다릅니다: B001, zone_name (최신 상태 PZ001 / 시간대 PZ002)'

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
const ME = {
  user: { id: 1, login_id: 'qa_admin', display_name: '관리자', role: 'ADMIN' },
  menus: [
    {
      code: 'RESULTS',
      name: '전처리 결과 관리',
      path: '/admin/results',
      area: 'ADMIN',
      in_nav: true,
      actions: ['ACCESS', 'READ', 'CREATE', 'APPLY', 'DOWNLOAD'],
    },
  ],
  first_path: '/admin/results',
}
queryClient.setQueryData(['me'], ME)

type Answer = { status: number; body?: unknown } | 'cut'
/** 받은 저장 요청(방법 주소) */
const sent: string[] = []
let applyCount = 0

function file(id: number, kind: 'bin_latest' | 'bin_hourly', status: 'CHECKED' | 'ERROR', extra: Record<string, unknown> = {}) {
  const latest = {
    period_start: PERIOD.start,
    period_end: PERIOD.end,
    zone_id: 'PZ001',
    zone_name: '운정1동 행정복지센터',
    bin_id: 'B001',
    bin_name: '시험 수거함 1',
    bin_type: '종이팩',
    measured_at: '2026-11-30 11:00:00',
    last_collected_at: null,
    fill_pct: '90.5',
    threshold_pct: '80',
    is_over_threshold: 1,
  }
  const hourly = {
    period_start: PERIOD.start,
    period_end: PERIOD.end,
    zone_id: 'PZ001',
    zone_name: '운정1동 행정복지센터',
    bin_id: 'B001',
    bin_name: '시험 수거함 1',
    hour_start: '2026-11-30 00:00:00',
    measurement_count: 4,
    over_count: 1,
    avg_fill_pct: '61.25',
  }
  return {
    file_id: id,
    kind,
    pin: kind,
    original_name: `${kind}.xlsx`,
    uploaded_at: U,
    status,
    row_count: status === 'CHECKED' ? 120 : null,
    preview: status === 'CHECKED' ? [kind === 'bin_latest' ? latest : hourly] : null,
    warnings: status === 'CHECKED' && kind === 'bin_latest' ? { missing_bins: ['B007'] } : null,
    error_count: status === 'ERROR' ? 1 : 0,
    error_codes: [],
    ...extra,
  }
}

function bundleAnswer(): Answer {
  const base = { id: 7, period: PERIOD, missing_kinds: [], period_applied: false }
  if (mode === 'replaced') return { status: 200, body: { ...base, status: 'REPLACED', files: [] } }
  if (mode === 'staleGet') return { status: 200, body: { ...base, status: 'STALE', files: [] } }
  if (mode === 'kind') {
    const one = file(5, 'bin_latest', 'ERROR', { error_codes: ['KIND_MISMATCH'] })
    return { status: 200, body: { ...base, status: 'ERROR', period: null, files: [one], missing_kinds: ['bin_hourly'] } }
  }
  if (mode === 'conflict') {
    const files = [file(8, 'bin_latest', 'CHECKED'), file(9, 'bin_hourly', 'ERROR', { error_codes: ['FILE_CONFLICT'] })]
    return { status: 200, body: { ...base, status: 'ERROR', files } }
  }
  return { status: 200, body: { ...base, status: 'READY', files: [file(1, 'bin_latest', 'CHECKED'), file(2, 'bin_hourly', 'CHECKED')] } }
}

let uploads = 0
function uploadAnswer(): Answer {
  uploads += 1
  if (mode === 'kind') return { status: 400, body: { code: 'KIND_MISMATCH', message: KIND_HOURLY } }
  if (mode === 'conflict' && uploads === 2) {
    const line = { field: 'zone_name', message: CONFLICT, bin_id: 'B001', latest_value: 'PZ001', hourly_value: 'PZ002' }
    return {
      status: 400,
      body: { code: 'FILE_CONFLICT', message: CONFLICT, field: 'zone_name', errors: [line], error_count: 1, file_id: 9 },
    }
  }
  return { status: 201, body: {} }
}

function applyAnswer(): Answer {
  applyCount += 1
  if (mode === 'stale') return { status: 409, body: { code: 'STALE_UPLOAD', message: STALE } }
  if (applyCount === 1) {
    return { status: 500, body: { code: 'INTERNAL_ERROR', message: '저장하지 못했습니다. 잠시 후 다시 시도하세요', trace_id: 't500' } }
  }
  return { status: 404, body: { code: 'BUNDLE_REPLACED', message: REPLACED } }
}

function answerFor(method: string, path: string): Answer {
  if (path === '/api/auth/me') return { status: 200, body: ME }
  if (path === '/api/admin/results/current') return { status: 200, body: { items: [] } }
  if (method === 'POST' && path === '/api/admin/results/bundles') return { status: 201, body: { id: 7, status: 'WAITING' } }
  if (method === 'POST' && path === '/api/admin/results/bundles/7/files') return uploadAnswer()
  if (method === 'POST' && path === '/api/admin/results/bundles/7/apply') return applyAnswer()
  if (method === 'GET' && path === '/api/admin/results/bundles/7') return bundleAnswer()
  if (method === 'DELETE') return { status: 204 }
  return 'cut'
}

/** 진짜 Response는 본문을 다른 스레드에서 읽어 가상 시간과 어긋난다(errorFix2Page.tsx와 같은 까닭). */
window.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  if (url.pathname === '/api/auth/csrf') {
    const text = JSON.stringify({ csrf_token: 't1' })
    return { status: 200, blob: async () => ({ text: async () => text }) } as unknown as Response
  }
  if (method !== 'GET') sent.push(`${method} ${url.pathname}`)
  const answer = answerFor(method, url.pathname)
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  return { status: answer.status, blob: async () => ({ text: async () => text }) } as unknown as Response
}) as typeof fetch

function Shell() {
  return (
    <div className="shell">
      <main className="main wrap">
        <Outlet />
      </main>
    </div>
  )
}
const router = createMemoryRouter(
  [{ element: <Shell />, children: [{ path: '/admin/results', element: <ResultsPage /> }] }],
  { initialEntries: ['/admin/results'] },
)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((one) => text(one) === label)
const slots = () => [...document.querySelectorAll<HTMLFieldSetElement>('fieldset.slot')]
const rect = (element: Element | null) => {
  const box = element!.getBoundingClientRect()
  return { left: Math.round(box.left), right: Math.round(box.right), top: Math.round(box.top), bottom: Math.round(box.bottom), width: Math.round(box.width), height: Math.round(box.height) }
}

/** React가 받는 방법으로 고르기 칸 값을 바꾼다. */
function choose(select: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}
/** 파일 칸에 파일을 넣는다(사람이 고른 것과 같은 change). */
function pick(input: HTMLInputElement, name: string) {
  const data = new DataTransfer()
  data.items.add(new File(['x'], name))
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
}
async function fill(index: number, kind: 'bin_latest' | 'bin_hourly', name = `${kind}.xlsx`) {
  const slot = slots()[index]!
  const [kindSelect, pinSelect] = [...slot.querySelectorAll('select')]
  choose(kindSelect!, kind)
  await waitFor(() => kindSelect!.value === kind, '종류를 고르지 못함')
  choose(pinSelect!, kind)
  await waitFor(() => pinSelect!.value === kind, 'Pin을 고르지 못함')
  pick(slot.querySelector<HTMLInputElement>('input[type=file]')!, name)
  await waitFor(() => text(slot.querySelector('.file-name')) === name, '고른 파일 이름이 보이지 않음')
}
const fileNames = () => slots().map((slot) => text(slot.querySelector('.file-name')))
/** 올리기 탭 맨 위의 알림(검사 요약 안의 알림이 아님) */
const topNotice = () => document.querySelector('main > p.notice')
const notice = () => text(topNotice())

async function upload(count: number) {
  await waitFor(() => sent.includes('POST /api/admin/results/bundles'), '묶음을 만들지 않음')
  await fill(0, 'bin_latest')
  if (count === 2) await fill(1, 'bin_hourly')
  await waitFor(() => button(document, '올리기')?.disabled === false, '올리기 단추가 켜지지 않음')
  button(document, '올리기')!.click()
}

async function runWide(out: Record<string, unknown>) {
  await waitFor(() => slots().length === 2, '올릴 칸이 없음')
  const first = slots()[0]!
  const input = first.querySelector<HTMLInputElement>('input[type=file]')!
  const label = first.querySelector<HTMLLabelElement>('label.file-button')!
  out.before = {
    names: fileNames(),
    buttons: slots().map((slot) => text(slot.querySelector('.file-button'))),
    buttonRadius: getComputedStyle(label).borderTopLeftRadius,
    inputBox: rect(input),
    inputLabels: [...(input.labels ?? [])].map(text),
    describedName: (input.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => text(document.getElementById(id)))
      .filter(Boolean),
    sameRow: Math.abs(rect(label).top + rect(label).height / 2 - (rect(first.querySelector('.file-name')).top + rect(first.querySelector('.file-name')).height / 2)) <= 2,
    nameRightOfButton: rect(first.querySelector('.file-name')).left > rect(label).right,
  }
  // 키보드로 파일 칸에 가면 단추에 포커스가 보인다.
  input.focus()
  out.focus = {
    active: document.activeElement === input,
    outline: getComputedStyle(label).outlineStyle,
    outlineWidth: getComputedStyle(label).outlineWidth,
  }
  input.blur()

  await upload(2)
  await waitFor(() => document.querySelector('.preview-card .preview') !== null, '미리보기가 없음')
  await waitFor(() => button(document, '반영')?.disabled === false, '반영 단추가 켜지지 않음')
  const uploadCard = document.querySelector('section[aria-labelledby=upload-title]')
  const summary = document.querySelector('.check-summary')
  const preview = document.querySelector('.preview-card')
  const bar = document.querySelector('.apply-bar')
  out.after = {
    names: fileNames(),
    upload: rect(uploadCard),
    summary: rect(summary),
    preview: rect(preview),
    bar: rect(bar),
    warnings: [...document.querySelectorAll('.check-summary .notice')].map(text),
  }

  // 반영 500: 저장 실패 문구 뒤에 덧붙임, 그 아래 문의 번호 줄. 머물고 올린 파일은 그대로
  button(document, '반영')!.click()
  await waitFor(() => bar!.querySelector('.notice-warn') !== null, '반영 오류가 없음')
  const failed = bar!.querySelector('.notice-warn')!
  // 반영하는 중 표시가 끝날 때까지 기다린다(500은 반영 단추를 끄지 않음)
  await waitUntil(() => button(document, '반영')?.disabled === false, 3_000)
  const spans = [...failed.querySelectorAll('span')]
  out.apply500 = {
    lines: spans.map(text),
    traceBelow: spans.length === 2 && rect(spans[1]!).top >= rect(spans[0]!).bottom - 1,
    previewKept: document.querySelector('.preview-card .preview') !== null,
    applyEnabled: button(document, '반영')?.disabled === false,
    applyHint: text(bar!.querySelector('.buttons > .field-hint, .buttons > [role=status]')),
  }

  // 다시 반영하면 404 BUNDLE_REPLACED: 서버 문구, 칸을 비우고 처음부터
  button(document, '반영')!.click()
  await waitFor(() => notice() !== '', '알림이 없음')
  out.replaced404 = {
    notice: notice(),
    noticeColor: getComputedStyle(topNotice()!).color,
    preview: document.querySelector('.preview-card') !== null,
    names: fileNames(),
  }
  out.sent = [...sent]
}

async function runKind(out: Record<string, unknown>) {
  await upload(1)
  await waitFor(() => slots()[0]!.querySelector('.slot-state') !== null, '오류 파일 줄이 없음')
  const slot = slots()[0]!
  const input = slot.querySelector<HTMLInputElement>('input[type=file]')!
  out.fieldError = text(slot.querySelector('.field-error'))
  out.fieldErrorFor = slot.querySelector('.field-error')?.id !== undefined && (input.getAttribute('aria-describedby') ?? '').includes(slot.querySelector('.field-error')!.id)
  out.rowErrors = slot.querySelector('.row-errors') !== null
  out.csv = button(slot, '오류 줄 CSV 받기') !== undefined
  out.otherAlerts = [...slot.querySelectorAll('.notice-warn')].map(text)
  out.names = fileNames()
  out.state = text(slot.querySelector('.slot-state'))
  out.stateColor = getComputedStyle(slot.querySelector('.slot-state')!).color
  out.buttonBorder = getComputedStyle(slot.querySelector('.file-button')!).borderTopColor
}

async function runConflict(out: Record<string, unknown>) {
  await upload(2)
  await waitFor(() => slots()[1]!.querySelector('.row-errors table') !== null, '줄 오류 표가 없음')
  const slot = slots()[1]!
  const wrap = slot.querySelector<HTMLElement>('.row-errors .table-wrap')!
  const rows = [...wrap.querySelectorAll('tbody tr')]
  const reason = rows[0]!.querySelector('td:last-child')!
  out.count = text(slot.querySelector('.row-errors > p'))
  out.rows = rows.map((row) => [...row.querySelectorAll('td')].map(text))
  out.alerts = [...slot.querySelectorAll('.notice-warn')].map(text)
  out.csv = button(slot, '오류 줄 CSV 받기') !== undefined
  out.wrap = { scrollWidth: wrap.scrollWidth, clientWidth: wrap.clientWidth }
  out.reason = { ...rect(reason), lineHeight: parseFloat(getComputedStyle(reason).lineHeight), whiteSpace: getComputedStyle(reason).whiteSpace }
  out.wrapBox = rect(wrap)
  out.pageWidth = document.documentElement.scrollWidth
  out.state = text(slot.querySelector('.slot-state'))
  out.stateColor = getComputedStyle(slot.querySelector('.slot-state')!).color
}

async function runNotice(out: Record<string, unknown>, apply: boolean) {
  await upload(apply ? 2 : 1)
  if (apply) {
    await waitFor(() => button(document, '반영')?.disabled === false, '반영 단추가 켜지지 않음')
    button(document, '반영')!.click()
  }
  await waitFor(() => notice() !== '', '알림이 없음')
  out.notice = notice()
  out.preview = document.querySelector('.preview-card') !== null
  out.names = fileNames()
}

async function run() {
  const out: Record<string, unknown> = { width: innerWidth, mode }
  try {
    if (mode === 'wide') await runWide(out)
    else if (mode === 'kind') await runKind(out)
    else if (mode === 'conflict') await runConflict(out)
    else if (mode === 'stale') await runNotice(out, true)
    else await runNotice(out, false)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
