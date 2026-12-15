// 화면 QA 2차 고침 확인용 화면(tools/measure-qa2.mjs가 vite로 묶어 헤드리스 Chrome의 iframe 여러 개에서 연다). 시험 명령은 아님.
// 실제 Layout(위쪽 띠·왼쪽 메뉴·챗봇) 안에 실제 화면을 그리고, 고친 곳(M-11·17·19·20·23·27·28·29·33)의 자리와 크기를 잰다.
// 주소의 #장면 이름으로 무엇을 그릴지 고른다. 서버는 부르지 않는다(값은 미리 넣고, 그 밖의 조회는 연결 끊김으로 실패).
// 재는 함수는 window.__measure()다(measure-qa2.mjs가 부른다).
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Bundle, BundleFile, ResultRow } from '../src/api/results.ts'
import type { Me, MenuCode } from '../src/api/types.ts'
import { Layout } from '../src/auth/Layout.tsx'
import { Page } from '../src/components/Page.tsx'
import { EMPTY_SLOT, RESULT_COLUMNS } from '../src/lib/results.ts'
import { queryClient } from '../src/lib/queryClient.ts'
import { ComparePage } from '../src/pages/ComparePage.tsx'
import { DashboardPage } from '../src/pages/DashboardPage.tsx'
import { BinDetailPage } from '../src/pages/BinDetailPage.tsx'
import { ZoneDetailPage } from '../src/pages/ZoneDetailPage.tsx'
import { InspectionDetailPage } from '../src/pages/admin/InspectionDetailPage.tsx'
import { ResultsPage } from '../src/pages/admin/ResultsPage.tsx'
import { UploadTab } from '../src/pages/admin/results/UploadTab.tsx'
import type { ResultBundle } from '../src/pages/admin/results/useResultBundle.ts'

const scene = location.hash.slice(1)

const MENUS: [MenuCode, string, string | null, 'USER' | 'ADMIN', boolean][] = [
  ['DASHBOARD', '대시보드·기간 비교', '/dashboard', 'USER', true],
  ['BINS', '목록·상세', '/bins', 'USER', true],
  ['INSPECTIONS', '내 점검 요청', '/requests', 'USER', true],
  ['CHATBOT', '챗봇', null, 'USER', false],
  ['PRESETS', '조회 조건 저장', null, 'USER', false],
  ['MEMBERS', '회원 관리', '/admin/members', 'ADMIN', true],
  ['PERMISSIONS', '권한·메뉴 관리', '/admin/permissions', 'ADMIN', true],
  ['RESULTS', '전처리 결과 관리', '/admin/results', 'ADMIN', true],
  ['RAW', '별도 데이터 관리', '/admin/raw', 'ADMIN', true],
  ['ACTIONS', '조치 요청 관리', '/admin/inspections', 'ADMIN', true],
  ['QUEUE', '수거 작업 대기 목록', '/admin/queue', 'ADMIN', true],
]

function me(role: Me['user']['role'], name: string): Me {
  return {
    user: { id: 1, login_id: 'measure', display_name: name, role },
    menus: MENUS.filter(([, , , area]) => role !== 'USER' || area === 'USER').map(([code, menuName, path, area, inNav]) => ({
      code,
      name: menuName,
      path,
      area,
      in_nav: inNav,
      actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS'],
    })),
    first_path: '/dashboard',
  }
}

// 11/30 결과(docs/syncbox/2026-11-30). B003은 08시 평균 75, 기준 80(화면 QA M-27 캡처의 값)
const P = '2026-11-30 00:00:00'
const E = '2026-11-30 12:00:00'
const P0 = '2026-11-29 00:00:00'
const U = '2026-12-01 09:00:00'
const period = { start: P, end: E }

queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
})
window.fetch = (async () => {
  throw new TypeError('Failed to fetch')
}) as typeof fetch

const row = {
  rank: 7,
  bin_id: 'B003',
  bin_name: '금촌2동 행정복지센터 실습 3호',
  zone_id: 'PZ001',
  zone_name: '금촌2동 행정복지센터',
  bin_type: '종이팩',
  fill_pct: '75.00',
  threshold_pct: '80.00',
  over_by: null,
  measured_at: '2026-11-30 08:03:00',
  days_ago: 0,
  last_collected_at: '2026-11-29 15:00:00',
  state: 'NORMAL' as const,
}
const hours = Array.from({ length: 12 }, (_, at) => `2026-11-30 ${String(at).padStart(2, '0')}:00:00`)
queryClient.setQueryData(['dashboard', 'periods'], [{ ...period, uploaded_at: U }, { start: P0, end: '2026-11-29 12:00:00', uploaded_at: U }])
queryClient.setQueryData(['dashboard', 'zones', P], { result_state: 'OK', period, uploaded_at: U, zones: [{ zone_id: 'PZ001', zone_name: row.zone_name }] })
queryClient.setQueryData(['dashboard', 'main', P, ''], {
  result_state: 'OK',
  period,
  uploaded_at: U,
  kpi: { over_bins: 10, over_count: 21 },
  measurement_count: 105,
  over_rate: '20.00',
  states: { over: 10, normal: 3, unknown: 1, total: 14 },
  zones: [{ zone_id: 'PZ001', zone_name: row.zone_name, over_count: 21, measurement_count: 105, over_rate: '20.00' }],
  recommended: [{ ...row, state: 'OVER', fill_pct: '90.00', over_by: '10.00' }],
  bins: [],
  default_bin_id: null,
})
queryClient.setQueryData(['bins', 'detail', 'B003', P], {
  result_state: 'OK',
  period,
  uploaded_at: U,
  ...row,
  points: hours.map((hour) => ({
    hour_start: hour,
    measurement_count: hour.endsWith('08:00:00') ? 1 : 0,
    over_count: 0,
    avg_fill_pct: hour.endsWith('08:00:00') ? '75' : null,
  })),
  is_latest_period: true,
  my_request: null,
})
queryClient.setQueryData(['zones', 'detail', 'PZ001', P], {
  result_state: 'OK',
  period,
  uploaded_at: U,
  zone_id: 'PZ001',
  zone_name: row.zone_name,
  over_count: 21,
  measurement_count: 105,
  over_rate: '20.00',
  bins: [row, { ...row, bin_id: 'B001', bin_name: '금촌2동 행정복지센터 실습 1호', rank: 1, state: 'OVER', fill_pct: '95.00', over_by: '15.00' }],
})
// 기간 비교 결과(화면 QA 재확인 캡처 8-10의 값: 1건, 30건, 차이 -29건). measure-qa4.mjs가 쓴다.
queryClient.setQueryData(['dashboard', 'compare', P, P0, ''], {
  result_state: 'OK',
  period,
  uploaded_at: U,
  zone: null,
  base: { period, uploaded_at: U, has_data: true, over_count: 1, measurement_count: 105, over_rate: '0.95' },
  compare: { period: { start: P0, end: '2026-11-29 12:00:00' }, uploaded_at: U, has_data: true, over_count: 30, measurement_count: 105, over_rate: '28.57' },
  diff: { over_count: -29 },
})
queryClient.setQueryData(['chatbot', 'questions'], [
  { id: 'MEANING_OVER', kind: 'MEANING', text: '초과는 무슨 뜻인가요?' },
  { id: 'MEANING_OVER_COUNT', kind: 'MEANING', text: '초과 건수는 무슨 뜻인가요?' },
  { id: 'MEANING_OVER_RATE', kind: 'MEANING', text: '초과 비율은 무슨 뜻인가요?' },
  { id: 'MEANING_OVER_BINS', kind: 'MEANING', text: '현재 초과 수거함은 무슨 뜻인가요?' },
  { id: 'MEANING_UNKNOWN', kind: 'MEANING', text: '미확인은 무슨 뜻인가요?' },
  { id: 'FILTER_PERIOD', kind: 'FILTER', text: '기간은 어떻게 고르나요?' },
  { id: 'FILTER_CONDITIONS', kind: 'FILTER', text: '구역·유형·상태로 어떻게 거르나요?' },
  { id: 'FILTER_COMPARE', kind: 'FILTER', text: '두 기간은 어떻게 비교하나요?' },
  { id: 'NUMBER_OVER_BINS', kind: 'NUMBER', text: '현재 초과 수거함은 몇 개인가요?' },
  { id: 'NUMBER_OVER_COUNT', kind: 'NUMBER', text: '초과 건수는 몇 건인가요?' },
  { id: 'NUMBER_OVER_RATE', kind: 'NUMBER', text: '초과 비율은 몇 %인가요?' },
])

// 결과 관리: 지금 쓰는 파일, 최신 상태 줄
const current = {
  period,
  applied_at: U,
  latest: { original_name: 'bin_latest_1130.xlsx', uploaded_at: U },
  hourly: { original_name: 'bin_hourly_1130.xlsx', uploaded_at: U },
}
queryClient.setQueryData(['results', 'current'], { items: [current] })
function resultRows(kind: 'bin_latest' | 'bin_hourly', count: number): ResultRow[] {
  return Array.from({ length: count }, (_, at) => {
    const values: ResultRow = {
      period_start: P,
      period_end: E,
      zone_id: 'PZ001',
      zone_name: row.zone_name,
      bin_id: `B${String(at + 1).padStart(3, '0')}`,
      bin_name: `금촌2동 행정복지센터 실습 ${at + 1}호`,
      bin_type: '종이팩',
      measured_at: '2026-11-30 08:03:00',
      last_collected_at: '2026-11-29 15:00:00',
      fill_pct: '75',
      threshold_pct: '80',
      is_over_threshold: 0,
      hour_start: hours[at % 12]!,
      measurement_count: 1,
      over_count: 0,
      avg_fill_pct: '75',
    }
    return Object.fromEntries(RESULT_COLUMNS[kind].map((column) => [column, values[column] ?? null]))
  })
}
queryClient.setQueryData(['results', 'rows', 'bin_latest', { period_start: '', zone_id: '', bin_id: '', page: '1' }], {
  items: resultRows('bin_latest', 5),
  total: 5,
  page: 1,
  size: 20,
})

// 조치 요청 상세: 처리 기록 세 줄, 셋째 줄 사유가 김(화면 QA M-28 캡처 6-31과 같은 모양)
const person = (id: number, name: string) => ({ id, login_id: `user${id}`, display_name: name })
const snap = { period, state: 'NORMAL' as const, measured_at: '2026-11-30 08:03:00', fill_pct: '75.00', threshold_pct: '80.00' }
const longReason = '현장에 나가 확인한 뒤 수거 순서를 앞으로 당겼습니다. 주변에 쌓인 것도 함께 치웠습니다.'
queryClient.setQueryData(['inspections', 'admin', 'detail', '1001'], {
  id: 1001,
  bin_id: row.bin_id,
  bin_name: row.bin_name,
  zone_id: row.zone_id,
  zone_name: row.zone_name,
  period_start: P,
  reason: '오후에 보니 뚜껑이 닫히지 않을 만큼 찼습니다.',
  status: 'DONE',
  result: 'NEED_COLLECT',
  handle_reason: longReason,
  created_at: '2026-12-04 10:15:30',
  handled_at: '2026-12-04 15:42:08',
  version: 3,
  requested: snap,
  current: snap,
  requester: person(5, '홍길동'),
  handler: person(1, '최고관리자'),
  logs: [
    { from_status: null, to_status: 'RECEIVED', result: null, reason: null, actor: person(5, '홍길동'), created_at: '2026-12-04 10:15:30' },
    { from_status: 'RECEIVED', to_status: 'REVIEWING', result: null, reason: '검토를 시작합니다', actor: person(1, '최고관리자'), created_at: '2026-12-04 13:02:11' },
    { from_status: 'REVIEWING', to_status: 'DONE', result: 'NEED_COLLECT', reason: longReason, actor: person(1, '최고관리자'), created_at: '2026-12-04 15:42:08' },
  ],
})

// 올리기 탭: 두 파일을 올려 검사를 통과한 묶음(반영 전). 묶음 훅 대신 같은 모양의 값을 준다.
function bundleFile(id: number, kind: 'bin_latest' | 'bin_hourly', name: string, total: number, warnings: BundleFile['warnings']): BundleFile {
  return {
    file_id: id,
    kind,
    pin: '1234',
    original_name: name,
    uploaded_at: U,
    status: 'CHECKED',
    row_count: total,
    preview: resultRows(kind, 10),
    warnings,
    error_count: 0,
    error_codes: [],
  }
}
const bundle: Bundle = {
  id: 7,
  status: 'READY',
  period,
  files: [
    bundleFile(11, 'bin_latest', 'bin_latest_1130.xlsx', 120, { missing_bins: ['B118', 'B119'] }),
    bundleFile(12, 'bin_hourly', 'bin_hourly_1130.xlsx', 1440, { missing_hour_rows: 3 }),
  ],
  missing_kinds: [],
}
const noop = () => {}
const fakeWork = {
  slots: [EMPTY_SLOT, { ...EMPTY_SLOT, inputKey: 1 }],
  patchSlot: noop,
  bundle,
  fileCodes: {},
  dirty: true,
  busy: null,
  notice: null,
  openError: null,
  checkError: null,
  applyError: null,
  cancelError: null,
  open: noop,
  upload: noop,
  apply: noop,
  cancel: noop,
  check: noop,
  discardNow: async () => {},
  forget: noop,
} as unknown as ResultBundle

function UploadScene() {
  return (
    <Page title="전처리 결과 관리">
      <nav className="tabs" aria-label="전처리 결과 관리">
        <a href="#upload" aria-current="page">
          올리기
        </a>
        <a href="#rows">최신 상태</a>
        <a href="#rows">시간대</a>
      </nav>
      <UploadTab bundle={fakeWork} can={() => true} />
    </Page>
  )
}

const who = { admin: me('SUPER', '시험 최고관리자'), user: me('USER', '홍길동') }

function shell(user: Me, pattern: string, entry: string, menu: MenuCode | undefined, area: 'ADMIN' | undefined, child: React.ReactNode) {
  queryClient.setQueryData(['me'], user)
  const router = createMemoryRouter([{ element: <Layout />, children: [{ path: pattern, handle: { menu, area }, element: child }] }], {
    initialEntries: [entry],
  })
  return <RouterProvider router={router} />
}

const q = (value: string) => encodeURIComponent(value)
const scenes: Record<string, () => React.ReactNode> = {
  zone: () => shell(who.user, '/zones/:id', `/zones/PZ001?period=${q(P)}`, 'BINS', undefined, <ZoneDetailPage />),
  bin: () => shell(who.user, '/bins/:id', `/bins/B003?period=${q(P)}`, 'BINS', undefined, <BinDetailPage />),
  upload: () => shell(who.admin, '/admin/results', '/admin/results', 'RESULTS', 'ADMIN', <UploadScene />),
  rows: () => shell(who.admin, '/admin/results', '/admin/results?tab=latest', 'RESULTS', 'ADMIN', <ResultsPage />),
  dash: () => shell(who.user, '/dashboard', `/dashboard?period=${q(P)}`, 'DASHBOARD', undefined, <DashboardPage />),
  compare: () => shell(who.user, '/compare', `/compare?period=${q(P)}&compare=${q(P0)}`, 'DASHBOARD', undefined, <ComparePage />),
  // 관리자 메뉴 띠의 뒤쪽 메뉴(measure-qa4.mjs: 390으로 바로 열 때 현재 메뉴가 보이게 밀리는지)
  queue: () => shell(who.admin, '/admin/queue', '/admin/queue', 'QUEUE', 'ADMIN', <Page title="수거 작업 대기 목록">{null}</Page>),
  actions: () => shell(who.admin, '/admin/inspections', '/admin/inspections', 'ACTIONS', 'ADMIN', <Page title="조치 요청 관리">{null}</Page>),
  action: () => shell(who.admin, '/admin/inspections/:id', '/admin/inspections/1001', 'ACTIONS', 'ADMIN', <InspectionDetailPage />),
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>{(scenes[scene] ?? scenes.dash)()}</QueryClientProvider>,
)

// ---------------- 재기 ----------------
const r = (v: number) => Math.round(v * 10) / 10
const box = (el: Element | null | undefined) => (el ? el.getBoundingClientRect() : null)
const css = (el: Element | null | undefined, name: string) => (el ? getComputedStyle(el).getPropertyValue(name) : null)
const $ = (selector: string) => document.querySelector(selector)

/** 제목 줄(M-20): 기간 글이 제목 줄 안에 있는지, 본문 첫 줄에 무엇이 남았는지 */
function titleLine() {
  const top = $('.main .page-top')
  const caption = top?.querySelector('.page-meta .caption')
  const tools = $('.main .page-tools')
  return {
    captionInTitleLine: caption ? caption.textContent : null,
    captionInsideTitleBox: caption && top ? box(caption)!.bottom <= box(top)!.bottom + 0.5 && box(caption)!.top >= box(top)!.top - 0.5 : false,
    bodyFirstLine: tools?.textContent ?? null,
    bodyFirstLineHasCaption: tools ? tools.querySelector('.caption') !== null : null,
  }
}

function measure(): Record<string, unknown> {
  const out: Record<string, unknown> = { scene }
  const main = $('.main')
  out.mainWidth = main ? r(box(main)!.width) : null
  if (scene === 'zone') {
    const three = $('.facts-three')
    const cells = [...(three?.children ?? [])]
    const bs = cells.map((cell) => box(cell)!)
    out.m11 = {
      columns: css(three, 'grid-template-columns'),
      cells: cells.map((cell, at) => `${cell.querySelector('dt')?.textContent}=${cell.querySelector('dd')?.textContent} [x${r(bs[at]!.left)} y${r(bs[at]!.top)} w${r(bs[at]!.width)}]`),
      rows: new Set(bs.map((b) => r(b.top))).size,
      cellHeights: bs.map((b) => r(b.height)),
      valueFont: `${css(cells[0]?.querySelector('dd'), 'font-size')} ${css(cells[0]?.querySelector('dd'), 'font-weight')}`,
      dividers: cells.map((cell) => `L:${css(cell, 'border-left-style')} T:${css(cell, 'border-top-style')}`),
    }
    out.m20 = titleLine()
  }
  if (scene === 'bin') {
    out.m20 = titleLine()
    const label = [...document.querySelectorAll('text.chart-value')].find((el) => el.textContent === '75.00')
    const line = $('.recharts-reference-line line') ?? $('.recharts-reference-line-line')
    const dot = $('.chart circle.dot')
    if (label && line) {
      const lb = box(label)!
      const ly = (box(line)!.top + box(line)!.bottom) / 2
      out.m27 = {
        labelTop: r(lb.top),
        labelBottom: r(lb.bottom),
        lineY: r(ly),
        dotY: dot ? r((box(dot)!.top + box(dot)!.bottom) / 2) : null,
        labelSide: dot ? (lb.top > (box(dot)!.top + box(dot)!.bottom) / 2 ? '점 아래' : '점 위') : null,
        overlaps: ly >= lb.top && ly <= lb.bottom,
        gap: r(ly < lb.top ? lb.top - ly : ly > lb.bottom ? ly - lb.bottom : 0),
      }
    } else out.m27 = { label: label ? 'ok' : '없음', line: line ? 'ok' : '없음' }
  }
  if (scene === 'upload') {
    const split = $('.upload-split')
    const [left, right] = [...(split?.children ?? [])]
    const bar = $('.apply-bar')
    const summary = $('.check-summary')
    const sb = box(split)!
    const bb = box(bar)!
    out.m17 = {
      split: `x${r(sb.left)} w${r(sb.width)} bottom${r(sb.bottom)} cols ${css(split, 'grid-template-columns')}`,
      leftCol: `x${r(box(left)!.left)} w${r(box(left)!.width)}`,
      rightCol: `x${r(box(right)!.left)} w${r(box(right)!.width)}`,
      applyBar: `x${r(bb.left)} w${r(bb.width)} top${r(bb.top)}`,
      barFullWidth: Math.abs(bb.left - sb.left) < 0.6 && Math.abs(bb.width - sb.width) < 0.6,
      barBelowBoth: bb.top >= sb.bottom - 0.5,
      barButtons: [...(bar?.querySelectorAll('.buttons > *') ?? [])].map((el) => el.textContent),
      summaryInLeft: summary ? left!.contains(summary) : null,
      summaryBox: summary ? `x${r(box(summary)!.left)} y${r(box(summary)!.top)} w${r(box(summary)!.width)}` : null,
      summaryText: summary?.textContent,
      rightHasLineCount: right ? (right.textContent ?? '').includes('가운데 앞') : null,
    }
    const cur = $('section[aria-labelledby="current-title"]')
    const h2 = $('#current-title')
    out.m23 = cur
      ? {
          className: cur.className,
          bg: css(cur, 'background-color'),
          border: `${css(cur, 'border-top-width')} ${css(cur, 'border-top-style')} ${css(cur, 'border-top-color')}`,
          titleInsidePanel: box(h2)!.top >= box(cur)!.top && box(h2)!.bottom <= box(cur)!.bottom,
          tableInsidePanel: (() => {
            const t = cur.querySelector('table')
            return t ? box(t)!.top >= box(cur)!.top && box(t)!.bottom <= box(cur)!.bottom + 0.5 : '표 없음'
          })(),
          radius: css(cur, 'border-top-left-radius'),
          shadow: css(cur, 'box-shadow'),
        }
      : null
  }
  if (scene === 'rows') {
    const form = $('form.rows-form')
    const fields = [...(form?.querySelectorAll('.list-fields > *') ?? [])]
    const btn = form?.querySelector('.buttons .btn')
    const lastFieldBottom = Math.max(...fields.map((f) => box(f)!.bottom))
    out.m29 = form
      ? {
          bg: css(form, 'background-color'),
          border: `${css(form, 'border-top-width')} ${css(form, 'border-top-style')} ${css(form, 'border-top-color')}`,
          radius: css(form, 'border-top-left-radius'),
          shadow: css(form, 'box-shadow'),
          fields: fields.map((f) => `${f.querySelector('label')?.textContent} x${r(box(f)!.left)} y${r(box(f)!.top)} w${r(box(f)!.width)}`),
          button: `${btn?.textContent} x${r(box(btn)!.left)} y${r(box(btn)!.top)} w${r(box(btn)!.width)}`,
          buttonOnNextLine: box(btn)!.top >= lastFieldBottom - 0.5,
        }
      : { form: '없음' }
  }
  if (scene === 'dash' || scene === 'compare') {
    const tabs = $('.main nav.tabs')
    const top = $('.main .page-top')
    const mainTop = main ? box(main)!.top + parseFloat(css(main, 'padding-top') ?? '0') : 0
    out.m19 = {
      tabsY: tabs ? r(box(tabs)!.top) : null,
      tabsFromMainTop: tabs ? r(box(tabs)!.top - mainTop) : null,
      tabsBottom: tabs ? r(box(tabs)!.bottom) : null,
      titleTop: top ? r(box(top)!.top) : null,
      tabsAboveTitle: tabs && top ? box(tabs)!.bottom <= box(top)!.top + 0.5 : null,
      firstInMain: tabs ? main?.firstElementChild === tabs || main?.querySelector(':scope > *') === tabs : null,
    }
    const chat = $('.chatbot-window')
    if (chat) {
      const intro = chat.querySelector(':scope > p.sub')
      const lines = chat.querySelector('.chatbot-lines')
      const qs = chat.querySelector('.chatbot-questions') as HTMLDetailsElement | null
      const form = chat.querySelector('.chatbot-form')
      const cb = box(chat)!
      const items = [...(qs?.querySelectorAll('li') ?? [])]
      out.m33 = {
        window: `y${r(cb.top)} h${r(cb.height)} (innerHeight ${innerHeight})`,
        linesHeight: r(box(lines)!.height),
        gapIntroToQuestions: r(box(qs)!.top - box(intro)!.bottom),
        questions: `y${r(box(qs)!.top)} h${r(box(qs)!.height)} open ${qs?.open} scrollH ${qs?.scrollHeight} clientH ${qs?.clientHeight}`,
        questionsCut: qs ? qs.scrollHeight > qs.clientHeight + 1 : null,
        questionItems: items.length,
        lastItemVisible: items.length ? box(items.at(-1))!.bottom <= box(qs)!.bottom + 0.5 && box(items.at(-1))!.bottom <= cb.bottom : null,
        gapQuestionsToForm: r(box(form)!.top - box(qs)!.bottom),
        formBottomToWindowBottom: r(cb.bottom - box(form)!.bottom),
      }
    }
  }
  if (scene === 'action') {
    const logs = [...document.querySelectorAll('section.card')].find((s) => s.querySelector('h2')?.textContent === '처리 기록')
    const trs = [...(logs?.querySelectorAll('tbody tr') ?? [])]
    const pre = logs?.querySelectorAll('.pre')
    out.m28 = {
      rowHeights: trs.map((tr) => r(box(tr)!.height)),
      reasonCellWidth: pre ? [...pre].map((p) => r(box(p)!.width)) : null,
      wrapScroll: (() => {
        const w = logs?.querySelector('.table-wrap')
        return w ? `${w.scrollWidth}/${w.clientWidth}` : null
      })(),
    }
  }
  out.pageScroll = `${document.documentElement.scrollWidth}/${document.documentElement.clientWidth}`
  return out
}

;(window as unknown as { __measure: typeof measure }).__measure = measure

/**
 * 화면 QA 재확인 고침(화면-1·2·3) 재기(measure-qa4.mjs가 부른다).
 * numbers: 큰 숫자(KPI·기간 비교·구역 세 칸·챗봇 답)의 글자와 줄 수. menu: 메뉴 띠에서 현재 메뉴가 보이는지. chat: 챗봇 칸과 포커스.
 */
function measure4(): Record<string, unknown> {
  const lines = (el: Element) => {
    // 글자 크기가 다른 조각(작은 단위 글자)도 같은 줄로 세도록, 세로로 겹치는 글 조각을 한 줄로 묶는다(요소 상자는 빼고 글만).
    const rects: DOMRect[] = []
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(node)
      rects.push(...[...range.getClientRects()].filter((x) => x.width > 0))
    }
    rects.sort((a, b) => a.top - b.top)
    let count = 0
    let bottom = -Infinity
    for (const rect of rects) {
      if (rect.top >= bottom - 1) count += 1
      bottom = Math.max(bottom, rect.bottom)
    }
    return count
  }
  const numbers = [...document.querySelectorAll('.big, .compare-value, .facts-three dd, .chat-value')].map(
    (el) => `${el.textContent?.trim()} ${lines(el)}줄 w${r(box(el)!.width)}`,
  )
  const nav = $('.rail-nav')
  const link = nav?.querySelector('[aria-current="page"]')
  const menu =
    nav && link
      ? {
          current: link.textContent,
          scrollLeft: r(nav.scrollLeft),
          scrollable: nav.scrollWidth > nav.clientWidth,
          visible: box(link)!.left >= box(nav)!.left - 0.5 && box(link)!.right <= box(nav)!.right + 0.5,
          link: `x${r(box(link)!.left)}~${r(box(link)!.right)}`,
          nav: `x${r(box(nav)!.left)}~${r(box(nav)!.right)}`,
        }
      : null
  const chat = $('.chatbot-window')
  const active = document.activeElement
  return {
    scene,
    width: innerWidth,
    mainWidth: r(box($('.main'))?.width ?? 0),
    numbers,
    menu,
    chat: chat
      ? {
          window: `y${r(box(chat)!.top)} h${r(box(chat)!.height)} w${r(box(chat)!.width)}`,
          focus: `${active?.tagName}${active?.id ? '#' + active.id : ''} ${active?.textContent?.trim().slice(0, 10)}`,
          focusInView: active ? box(active)!.top >= 0 && box(active)!.bottom <= innerHeight : false,
          focusY: active ? r(box(active)!.top) : null,
          scrollY: r(scrollY),
        }
      : null,
    pageScroll: `${document.documentElement.scrollWidth}/${document.documentElement.clientWidth}`,
  }
}
;(window as unknown as { __measure4: typeof measure4 }).__measure4 = measure4
