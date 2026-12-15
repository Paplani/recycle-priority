// 재점검 뒤 사용자 결정(2026-12-10) 가운데 화면 묶음 B(결과 반영 화면)의 화면 시험용 화면.
// tests/recheckB.test.ts가 vite로 묶어 헤드리스 Chrome의 iframe에서 하나씩 연다. 주소의 # 뒤 글자로 할 일을 고른다.
//   upIn:       올리기의 답을 못 받음 → 지금 상태 확인 → 들어감(Q-215)
//   upOut:      올리기의 답을 못 받음 → 지금 상태 확인 → 안 들어감, 통과한 파일이 없어 미리보기 패널 없음(재D1-3)
//   upFail:     올리기의 답을 못 받음 → 지금 상태 확인도 실패
//   applyIn:    반영의 답을 못 받음 → 지금 상태 확인 → 반영됨
//   applyOut:   반영의 답을 못 받음 → 지금 상태 확인 → 반영 안 됨
//   applyFail:  반영의 답을 못 받음 → 지금 상태 확인도 실패
//   dropLatest: 통과한 최신 상태 칸에 틀린 최신 상태 파일을 다시 올림(Q-228), 미리보기 패널 없음(재D1-3)
//   dropHourly: 통과한 시간대 칸에 틀린 시간대 파일을 다시 올림(Q-228)
//   rows:       시간대 파일의 HOUR_INVALID 두 갈래와 키 중복의 앞 행이 오류 표에 서버 글 그대로, 오류 줄 CSV 받기
//   conflict:   FILE_CONFLICT가 한 수거함의 다른 열마다 한 줄(재E5-17), 오류 줄 CSV 받기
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
type Kind = 'bin_latest' | 'bin_hourly'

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

type Answer = { status: number; body?: unknown; csv?: string } | 'cut'
/** 받은 요청(방법 주소) */
const sent: string[] = []
/** 받은 파일 이름(오류 줄 CSV) */
const downloads: string[] = []
let uploads = 0
let applies = 0
let gets = 0

function file(id: number, kind: Kind, status: 'CHECKED' | 'ERROR', extra: Record<string, unknown> = {}) {
  const row =
    kind === 'bin_latest'
      ? { period_start: PERIOD.start, period_end: PERIOD.end, zone_id: 'PZ001', zone_name: '운정1동', bin_id: 'B001', bin_name: '수거함 1', bin_type: '종이팩', measured_at: '2026-11-30 11:00:00', last_collected_at: null, fill_pct: '90.5', threshold_pct: '80', is_over_threshold: 1 }
      : { period_start: PERIOD.start, period_end: PERIOD.end, zone_id: 'PZ001', zone_name: '운정1동', bin_id: 'B001', bin_name: '수거함 1', hour_start: PERIOD.start, measurement_count: 4, over_count: 1, avg_fill_pct: '61.25' }
  return {
    file_id: id,
    kind,
    pin: kind,
    original_name: `${kind}.xlsx`,
    uploaded_at: U,
    status,
    row_count: status === 'CHECKED' ? 120 : null,
    preview: status === 'CHECKED' ? [row] : null,
    warnings: null,
    error_count: status === 'ERROR' ? 1 : 0,
    error_codes: [],
    ...extra,
  }
}

const BASE = { id: 7, period: PERIOD, period_applied: false }
const both = () => ({ ...BASE, status: 'READY', missing_kinds: [], files: [file(1, 'bin_latest', 'CHECKED'), file(2, 'bin_hourly', 'CHECKED')] })
const empty = () => ({ ...BASE, period: null, status: 'WAITING', missing_kinds: ['bin_latest', 'bin_hourly'], files: [] })

/** 버려졌다는 글을 볼 칸의 종류 */
const dropKind: Kind = mode === 'dropHourly' ? 'bin_hourly' : 'bin_latest'
const otherKind = (kind: Kind): Kind[] => (['bin_latest', 'bin_hourly'] as Kind[]).filter((one) => one !== kind)

function bundleAnswer(): Answer {
  gets += 1
  if (mode === 'upIn') return { status: 200, body: { ...BASE, status: 'WAITING', missing_kinds: ['bin_hourly'], files: [file(1, 'bin_latest', 'CHECKED')] } }
  if (mode === 'upOut') return { status: 200, body: empty() }
  if (mode === 'upFail') return 'cut'
  if (mode === 'applyIn') return { status: 200, body: applies > 0 ? { ...both(), status: 'APPLIED' } : both() }
  if (mode === 'applyOut') return { status: 200, body: both() }
  if (mode === 'applyFail') return applies > 0 ? 'cut' : { status: 200, body: both() }
  if (mode === 'dropLatest' || mode === 'dropHourly') {
    if (uploads === 1) return { status: 200, body: { ...BASE, status: 'WAITING', missing_kinds: otherKind(dropKind), files: [file(1, dropKind, 'CHECKED')] } }
    const bad = file(11, dropKind, 'ERROR', { error_codes: ['ROW_INVALID'] })
    return { status: 200, body: { ...BASE, period: null, status: 'ERROR', missing_kinds: otherKind(dropKind), files: [bad] } }
  }
  if (mode === 'rows') {
    const bad = file(21, 'bin_hourly', 'ERROR', { error_codes: ['HOUR_INVALID', 'ROW_INVALID'], error_count: 3 })
    return { status: 200, body: { ...BASE, period: null, status: 'ERROR', missing_kinds: ['bin_latest'], files: [bad] } }
  }
  if (mode === 'conflict') {
    const files = [file(8, 'bin_latest', 'CHECKED'), file(9, 'bin_hourly', 'ERROR', { error_codes: ['FILE_CONFLICT'], error_count: 4 })]
    return { status: 200, body: { ...BASE, status: 'ERROR', missing_kinds: [], files } }
  }
  return { status: 200, body: both() }
}

export const ROW_LINES = [
  { row: 3, field: 'hour_start', message: '시간대가 기간 밖입니다' },
  { row: 4, field: 'hour_start', message: '시간대는 정시여야 합니다' },
  { row: 5, field: 'hour_start', message: '결과 키가 겹칩니다(2행과 같음)' },
]
const conflictLine = (bin: string, field: string, latest: string, hourly: string) => ({
  field,
  message: `두 파일의 내용이 다릅니다: ${bin}, ${field} (최신 상태 ${latest} / 시간대 ${hourly})`,
  bin_id: bin,
  latest_value: latest,
  hourly_value: hourly,
})
export const CONFLICT_LINES = [
  conflictLine('B001', 'zone_id', 'PZ001', 'PZ002'),
  conflictLine('B001', 'zone_name', '운정1동', '운정2동'),
  conflictLine('B001', 'bin_name', '수거함 1', '수거함 9'),
  conflictLine('B002', 'bin_name', '수거함 2', '수거함 8'),
]

function uploadAnswer(): Answer {
  uploads += 1
  if (mode === 'upIn' || mode === 'upOut' || mode === 'upFail') return 'cut'
  if ((mode === 'dropLatest' || mode === 'dropHourly') && uploads === 2) {
    const line = { row: 2, field: 'fill_pct', message: '적재율은 0~100이어야 합니다' }
    return { status: 400, body: { code: 'ROW_INVALID', message: '2행 fill_pct: 적재율은 0~100이어야 합니다', field: 'fill_pct', row: 2, errors: [line], error_count: 1, file_id: 11 } }
  }
  if (mode === 'rows') {
    return { status: 400, body: { code: 'HOUR_INVALID', message: '3행: 시간대가 기간 밖입니다', field: 'hour_start', row: 3, errors: ROW_LINES, error_count: 3, file_id: 21 } }
  }
  if (mode === 'conflict' && uploads === 2) {
    const first = CONFLICT_LINES[0]!
    return { status: 400, body: { code: 'FILE_CONFLICT', message: first.message, field: first.field, errors: CONFLICT_LINES, error_count: 4, file_id: 9 } }
  }
  return { status: 201, body: {} }
}

function applyAnswer(): Answer {
  applies += 1
  return 'cut'
}

function answerFor(method: string, path: string): Answer {
  if (path === '/api/auth/me') return { status: 200, body: ME }
  if (path === '/api/admin/results/current') return { status: 200, body: { items: [] } }
  if (method === 'POST' && path === '/api/admin/results/bundles') return { status: 201, body: { id: 7, status: 'WAITING' } }
  if (method === 'POST' && path === '/api/admin/results/bundles/7/files') return uploadAnswer()
  if (method === 'POST' && path === '/api/admin/results/bundles/7/apply') return applyAnswer()
  if (method === 'GET' && path === '/api/admin/results/bundles/7') return bundleAnswer()
  if (method === 'GET' && /^\/api\/admin\/results\/files\/\d+\/errors\.csv$/.test(path)) return { status: 200, csv: '행,열,이유\n' }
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
  sent.push(`${method} ${url.pathname}`)
  const answer = answerFor(method, url.pathname)
  if (answer === 'cut') throw new TypeError('Failed to fetch')
  if (answer.csv !== undefined) {
    const csv = answer.csv
    const headers = new Headers({ 'Content-Type': 'text/csv; charset=utf-8' })
    return { status: answer.status, headers, blob: async () => new Blob([csv], { type: 'text/csv' }) } as unknown as Response
  }
  const text = answer.body === undefined ? '' : JSON.stringify(answer.body)
  const headers = new Headers(answer.body === undefined ? {} : { 'Content-Type': 'application/json' })
  return { status: answer.status, headers, blob: async () => ({ text: async () => text }) } as unknown as Response
}) as typeof fetch
// 오류 줄 CSV는 받은 이름만 적는다(창에 내려받지 않음).
HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
  if (this.download) downloads.push(this.download)
}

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
const top = (element: Element | null) => Math.round(element!.getBoundingClientRect().top)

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
async function fill(index: number, kind: Kind, name = `${kind}.xlsx`) {
  const slot = slots()[index]!
  const [kindSelect, pinSelect] = [...slot.querySelectorAll('select')]
  if (kindSelect!.value !== kind) {
    choose(kindSelect!, kind)
    await waitFor(() => kindSelect!.value === kind, '종류를 고르지 못함')
  }
  choose(pinSelect!, kind)
  await waitFor(() => pinSelect!.value === kind, 'Pin을 고르지 못함')
  pick(slot.querySelector<HTMLInputElement>('input[type=file]')!, name)
  await waitFor(() => text(slot.querySelector('.file-name')) === name, '고른 파일 이름이 보이지 않음')
}
const fileNames = () => slots().map((slot) => text(slot.querySelector('.file-name')))
const topNotice = () => text(document.querySelector('main > p.notice'))
const bar = () => document.querySelector('.apply-bar')
const idle = () => waitUntil(() => document.querySelector('[role=status]')?.textContent?.includes('중') !== true, 3_000)

async function startUpload(kinds: Kind[]) {
  await waitFor(() => sent.includes('POST /api/admin/results/bundles'), '묶음을 만들지 않음')
  for (const [index, kind] of kinds.entries()) await fill(index, kind)
  await waitFor(() => button(document, '올리기')?.disabled === false, '올리기 단추가 켜지지 않음')
  button(document, '올리기')!.click()
}

/** 화면 전체의 경고와 알림 */
function alerts() {
  return [...document.querySelectorAll('.notice-warn, [role=alert]')].map(text)
}

async function runUpload(out: Record<string, unknown>) {
  await startUpload(['bin_latest'])
  const slot = slots()[0]!
  await waitFor(() => button(slot, '지금 상태 확인') !== undefined, '지금 상태 확인 단추가 없음')
  await idle()
  out.before = { alerts: alerts(), names: fileNames() }
  button(slot, '지금 상태 확인')!.click()
  if (mode === 'upFail') {
    await waitFor(() => slot.querySelector('.check-failed') !== null, '확인 실패 줄이 없음')
  } else {
    await waitFor(() => slot.querySelector('.slot-checked') !== null, '확인 결론이 없음')
  }
  await idle()
  out.after = {
    checked: text(slot.querySelector('.slot-checked')),
    checkedRole: slot.querySelector('.slot-checked')?.getAttribute('role') ?? null,
    checkedWarn: slot.querySelector('.slot-checked')?.classList.contains('notice-warn') ?? null,
    alerts: alerts(),
    warnBoxes: document.querySelectorAll('.notice-warn').length,
    checkButton: button(slot, '지금 상태 확인') !== undefined,
    checkFailed: text(slot.querySelector('.check-failed')),
    names: fileNames(),
    preview: document.querySelector('.preview-card') !== null,
    previewRows: document.querySelectorAll('.preview-card .preview').length,
    uploadEnabled: button(document, '올리기')?.disabled === false,
  }
  out.sent = [...sent]
}

async function runApply(out: Record<string, unknown>) {
  await startUpload(['bin_latest', 'bin_hourly'])
  await waitFor(() => button(document, '반영')?.disabled === false, '반영 단추가 켜지지 않음')
  button(document, '반영')!.click()
  await waitFor(() => bar() !== null && button(bar()!, '지금 상태 확인') !== undefined, '지금 상태 확인 단추가 없음')
  await idle()
  out.before = { alerts: alerts(), applyEnabled: button(document, '반영')?.disabled === false }
  button(bar()!, '지금 상태 확인')!.click()
  if (mode === 'applyIn') await waitFor(() => topNotice() !== '', '알림이 없음')
  else if (mode === 'applyFail') await waitFor(() => bar()!.querySelector('.check-failed') !== null, '확인 실패 줄이 없음')
  else await waitFor(() => bar()!.querySelector('.apply-checked') !== null, '확인 결론이 없음')
  await idle()
  out.after = {
    notice: topNotice(),
    checked: text(bar()?.querySelector('.apply-checked')),
    alerts: alerts(),
    warnBoxes: document.querySelectorAll('.notice-warn').length,
    checkButton: bar() !== null && button(bar()!, '지금 상태 확인') !== undefined,
    checkFailed: text(bar()?.querySelector('.check-failed')),
    applyEnabled: button(document, '반영')?.disabled === false,
    cancelEnabled: button(document, '취소')?.disabled === false,
    bar: bar() !== null,
  }
  out.sent = [...sent]
}

async function runDrop(out: Record<string, unknown>) {
  await startUpload([dropKind])
  await waitFor(() => document.querySelector('.preview-card .preview') !== null, '미리보기가 없음')
  await idle()
  const slot = slots()[0]!
  out.first = { state: text(slot.querySelector('.slot-state')), preview: document.querySelector('.preview-card') !== null }
  await fill(0, dropKind, `${dropKind}_2.xlsx`)
  await waitFor(() => button(document, '올리기')?.disabled === false, '올리기 단추가 켜지지 않음')
  button(document, '올리기')!.click()
  await waitFor(() => slot.querySelector('.slot-dropped') !== null, '버렸다는 글이 없음')
  await waitFor(() => text(slot.querySelector('.slot-state')).startsWith('오류가 있는 파일'), '오류 파일 줄이 없음')
  await idle()
  const dropped = slot.querySelector('.slot-dropped')!
  const errors = [...slot.querySelectorAll('.field-error, .notice-warn:not(.slot-dropped), .row-errors')]
  out.second = {
    dropped: text(dropped),
    droppedWarn: dropped.classList.contains('notice-warn'),
    errorTexts: errors.map(text),
    aboveAll: errors.length > 0 && errors.every((one) => top(one) >= top(dropped) + dropped.getBoundingClientRect().height - 1),
    preview: document.querySelector('.preview-card') !== null,
    summary: document.querySelector('.check-summary') !== null,
    state: text(slot.querySelector('.slot-state')),
    applyHint: text(bar()?.querySelector('.field-hint')),
  }
  // 칸을 바꾸면 오류와 함께 사라진다.
  pick(slot.querySelector<HTMLInputElement>('input[type=file]')!, `${dropKind}_3.xlsx`)
  await waitFor(() => slot.querySelector('.slot-dropped') === null, '버렸다는 글이 남음')
  out.afterEdit = { dropped: slot.querySelector('.slot-dropped') !== null }
}

async function runRows(out: Record<string, unknown>) {
  await startUpload(mode === 'conflict' ? ['bin_latest', 'bin_hourly'] : ['bin_hourly'])
  const at = mode === 'conflict' ? 1 : 0
  await waitFor(() => slots()[at]!.querySelector('.row-errors table') !== null, '줄 오류 표가 없음')
  await waitFor(() => text(slots()[at]!.querySelector('.slot-state')).startsWith('오류가 있는 파일'), '오류 파일 줄이 없음')
  await idle()
  const slot = slots()[at]!
  out.count = text(slot.querySelector('.row-errors > p'))
  out.rows = [...slot.querySelectorAll('.row-errors tbody tr')].map((row) => [...row.querySelectorAll('td')].map(text))
  out.dropped = slot.querySelector('.slot-dropped') !== null
  out.preview = document.querySelector('.preview-card') !== null
  const csv = button(slot, '오류 줄 CSV 받기')
  out.csv = csv !== undefined && !csv.disabled
  csv?.click()
  await waitFor(() => downloads.length > 0, 'CSV를 받지 않음')
  out.downloads = [...downloads]
  out.csvSent = sent.filter((one) => one.endsWith('.csv'))
}

async function run() {
  const out: Record<string, unknown> = { width: innerWidth, mode }
  try {
    if (mode.startsWith('up')) await runUpload(out)
    else if (mode.startsWith('apply')) await runApply(out)
    else if (mode.startsWith('drop')) await runDrop(out)
    else await runRows(out)
  } catch (error) {
    out.error = String(error)
  }
  document.body.setAttribute('data-out', JSON.stringify(out))
}
void run()
