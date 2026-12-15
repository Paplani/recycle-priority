// 목록, 상세, 기간 비교의 규칙 (설계 4.3·5.2·5.3절). 숫자는 서버가 센 것을 그대로 쓴다.
import type { BinsExportQuery, BinsQuery, CompareSide, MyRequest, RequestResult, RequestStatus } from '../api/bins.ts'
import type { BinState } from '../api/dashboard.ts'
import { MESSAGES } from '../api/messages.ts'
import { rateText } from './dashboard.ts'
import { fixedPage } from './paging.ts'

/** 목록의 조건. 주소(`?period=...`)에 남긴다(설계 5.2절). 없는 것은 빈 글자다. */
export interface ListFilter {
  period: string
  q: string
  zone: string
  type: string
  state: string
  sort: string
  order: string
  page: string
}

const URL_NAMES: (keyof ListFilter)[] = ['period', 'q', 'zone', 'type', 'state', 'sort', 'order', 'page']

export function readListFilter(params: URLSearchParams): ListFilter {
  const read = (name: keyof ListFilter) => params.get(name) ?? ''
  return {
    period: read('period'),
    q: read('q'),
    zone: read('zone'),
    type: read('type'),
    state: read('state'),
    sort: read('sort'),
    order: read('order'),
    page: read('page'),
  }
}

/**
 * 주소의 쪽 번호·정렬·순서가 틀리면 1쪽·기본 정렬(수거 순서 오름차순)로 연다. 문구는 없다(2026-12-09 Q-206, 오류점검 R-34).
 * 순서(order)도 “정렬 수거 순서 오름차순”처럼 정렬의 한 부분이라 함께 본다.
 */
export function fixListFilter(filter: ListFilter): ListFilter {
  const sortOk = filter.sort === '' || SORT_OPTIONS.some((item) => item.value === filter.sort)
  const orderOk = filter.order === '' || ORDER_OPTIONS.some((item) => item.value === filter.order)
  const page = fixedPage(filter.page)
  return {
    ...filter,
    sort: sortOk ? filter.sort : '',
    order: orderOk ? filter.order : '',
    page: sortOk && orderOk ? page : '',
  }
}

/** 목록 화면의 주소. 빈 값과 처음 값(1쪽)은 적지 않는다. 대시보드의 binsPath와 같은 모양이다. */
export function listPath(filter: ListFilter): string {
  const params = new URLSearchParams()
  for (const name of URL_NAMES) {
    const value = filter[name]
    if (value === '' || (name === 'page' && value === '1')) continue
    params.set(name, value)
  }
  return `/bins?${params}`
}

/** 서버에 보낼 조건(설계 4.3절의 이름). 주소에 적힌 값을 고치지 않고 보낸다. 틀리면 서버가 400을 준다. */
export function listQuery(filter: ListFilter): BinsQuery {
  const query: BinsQuery = { period_start: filter.period }
  const pairs: [keyof BinsQuery, string][] = [
    ['q', filter.q],
    ['zone_id', filter.zone],
    ['bin_type', filter.type],
    ['state', filter.state],
    ['sort', filter.sort],
    ['page', filter.page],
  ]
  for (const [name, value] of pairs) if (value !== '') query[name] = value
  // 설계에 order의 처음 값이 없어 늘 보낸다. 화면의 처음 값은 오름차순이다.
  query.order = filter.order || 'asc'
  return query
}

/** CSV를 받을 조건(설계 5.2절 “CSV 받기 공통”): 목록에 보낸 조건에서 쪽만 빼고, 그 목록 응답의 result_version을 더한다(Q-249). */
export function listExportQuery(filter: ListFilter, resultVersion: string): BinsExportQuery {
  const { page: _page, ...query } = listQuery(filter)
  return { ...query, result_version: resultVersion }
}

/** 그 쪽의 주소. 다른 조건은 그대로 둔다. */
export function pagePath(filter: ListFilter, page: number): string {
  return listPath({ ...filter, page: String(page) })
}

/** 수거 순서의 기준(대시보드 수거 권장 목록과 목록에 같은 글, Q-195) */
export const PRIORITY_RULE = '초과가 잦은 구역 먼저, 그 안에서 기준을 많이 넘은 순'

/**
 * 정렬이 수거 순서이고 순서가 처음 값(오름차순)인지. 그때만 목록 결과 위에 순서 기준 한 줄을 보인다(Q-195).
 * 내림차순이면 “초과가 잦은 구역 먼저”가 맞지 않아 보이지 않는다.
 */
export function sortsByPriority(filter: Pick<ListFilter, 'sort' | 'order'>): boolean {
  return (filter.sort === '' || filter.sort === 'priority') && (filter.order === '' || filter.order === 'asc')
}

/** 고르는 칸의 안쪽 여백(12px × 2), 테두리(2px), 화살표 자리(22px) */
const SELECT_CHROME_PX = 48

/**
 * 구역 칸의 최소 너비. 고른 “이름 ID”(예: “운정1동 행정복지센터 PZ005”)가 다 보이게 한다(사용자 입장 QA P-32).
 * 글자 폭은 넉넉히 어림한다: 한글·한자 1em, 빈칸 0.3em, 그 밖(숫자·영문) 0.62em. 칸이 놓인 줄보다 넓어지지는 않는다.
 * 고른 것이 없으면(“전체”) undefined로 두어 다른 칸과 같은 너비를 쓴다.
 */
export function zoneFieldMinWidth(label: string): string | undefined {
  if (label === '') return undefined
  let em = 0
  for (const char of label) {
    if (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3\u4e00-\u9fff]/.test(char)) em += 1
    else if (char === ' ') em += 0.3
    else em += 0.62
  }
  return `min(calc(${Math.round(em * 100) / 100}em + ${SELECT_CHROME_PX}px), 100%)`
}

/** 구역 칸에 보이는 글(고르는 목록과 같은 “이름 ID”). 목록에 없는 값은 받은 그대로 */
export function zoneLabel(zoneId: string, zones: { zone_id: string; zone_name: string }[]): string {
  if (zoneId === '') return ''
  const zone = zones.find((item) => item.zone_id === zoneId)
  return zone ? `${zone.zone_name} ${zone.zone_id}` : zoneId
}

const STATE_NAMES: Record<string, string> = { OVER: '초과', NORMAL: '정상', UNKNOWN: '미확인' }

/**
 * 목록 결과 위의 “지금 조건: …” 한 줄(설계 5.3절, Q-195). 조회해서 걸린 조건(주소의 값)이고 칸에 고쳐 쓰는 중인 값이 아니다.
 * 빈 조건은 “전체”, 검색어는 있을 때만. 구역은 이름을 알면 “이름 ID”. 고르는 목록에 없는 값은 받은 그대로 보인다.
 */
export function nowConditionText(filter: ListFilter, zoneName?: string): string {
  const parts = [`시작 시각 ${filter.period}`]
  if (filter.q.trim() !== '') parts.push(`검색 “${filter.q.trim()}”`)
  parts.push(`구역 ${filter.zone === '' ? '전체' : [zoneName, filter.zone].filter(Boolean).join(' ')}`)
  parts.push(`유형 ${filter.type === '' ? '전체' : filter.type}`)
  parts.push(`상태 ${filter.state === '' ? '전체' : (STATE_NAMES[filter.state] ?? filter.state)}`)
  const sort = SORT_OPTIONS.find((item) => item.value === (filter.sort || 'priority'))?.label ?? filter.sort
  const order = ORDER_OPTIONS.find((item) => item.value === (filter.order || 'asc'))?.label ?? filter.order
  parts.push(`정렬 ${sort} ${order}`)
  return `지금 조건: ${parts.join(' · ')}`
}

/** “수거 권장”·“미확인” 단추가 켜져 있는지: 걸린 상태 조건이 그것이면(Q-195) */
export function quickPressed(filter: Pick<ListFilter, 'state'>, state: BinState): boolean {
  return filter.state === state
}

/** “수거 권장”과 “미확인” 단추. 상태만 바꾸고 수거 순서로 처음 쪽부터 본다. 검색어·구역·유형은 둔다. */
export function quickFilter(filter: ListFilter, state: BinState): ListFilter {
  return { ...filter, state, sort: '', order: '', page: '' }
}

/** 조회 단추. 조건이 바뀌면 처음 쪽부터 본다. */
export function searchFilter(draft: ListFilter): ListFilter {
  return { ...draft, page: '' }
}

export const STATE_OPTIONS: { value: BinState; label: string }[] = [
  { value: 'OVER', label: '▲ 초과' },
  { value: 'NORMAL', label: '● 정상' },
  { value: 'UNKNOWN', label: '? 미확인' },
]

/** 수거함 유형. 원본(master.csv)에 있는 두 가지다. */
export const BIN_TYPES = ['종이팩', '투명페트병']

/** 설계 4.3절의 `sort`. 처음 값은 수거 순서(priority) */
export const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: 'priority', label: '수거 순서' },
  { value: 'bin_id', label: '수거함 ID' },
  { value: 'bin_name', label: '수거함 이름' },
  { value: 'zone', label: '구역' },
  { value: 'fill_pct', label: '적재율' },
  { value: 'over_by', label: '넘은 폭' },
  { value: 'measured_at', label: '측정 시각' },
  { value: 'last_collected_at', label: '최근 수거 시각' },
]

export const ORDER_OPTIONS: { value: string; label: string }[] = [
  { value: 'asc', label: '오름차순' },
  { value: 'desc', label: '내림차순' },
]

/** 기간 비교의 조건 */
export interface CompareFilter {
  period: string
  compare: string
  zone: string
}

export function readCompareFilter(params: URLSearchParams): CompareFilter {
  return { period: params.get('period') ?? '', compare: params.get('compare') ?? '', zone: params.get('zone') ?? '' }
}

export function comparePath(filter: CompareFilter): string {
  const params = new URLSearchParams(Object.entries(filter).filter(([, value]) => value !== ''))
  return `/compare?${params}`
}

/**
 * 비교 기간을 고르지 않았을 때 처음에 넣을 것. 고른 기간 바로 앞의 기간이고, 없으면 바로 뒤의 기간이다.
 * starts: 반영된 기간의 시작(최근 것부터). 고를 것이 없으면 빈 글자.
 */
export function defaultCompare(starts: string[], period: string): string {
  const at = starts.indexOf(period)
  if (at === -1) return starts.find((start) => start !== period) ?? ''
  return starts[at + 1] ?? starts[at - 1] ?? ''
}

/**
 * 차이(고른 기간 − 비교 기간, Q-12). 서버가 차이를 주지 않으면(둘 중 하나라도 데이터 없음) 비운다.
 * 기간 비교와 대시보드가 함께 쓴다. 단위는 초과 건수 “건”, 대시보드의 초과 수거함 수 “개”(Q-265).
 */
export function diffText(diff: number | null, unit: '건' | '개' = '건'): string {
  if (diff === null) return ''
  return diff > 0 ? `+${diff}${unit}` : `${diff}${unit}`
}

/**
 * 기간 비교의 기간 칸 아래 글(설계 5.3절, 원문 432행). 기간과 그 결과를 올린 시각.
 * 데이터 없음(`has_data` false)이어도 그 기간 결과가 있으면 기간과 올린 시각을 보인다(Q-186).
 * 비교 기간 결과가 아예 없으면(`compare` null) 고른 시작 시각만 보이고 올린 시각은 없다.
 */
export function compareSideText(side: CompareSide | null, start: string): { period: string; uploaded: string | null } {
  if (side === null) return { period: start, uploaded: null }
  return { period: `${side.period.start} ~ ${side.period.end}`, uploaded: `결과를 올린 시각 ${side.uploaded_at}` }
}

/**
 * 기간 비교의 값 칸(설계 5.3절, 요구사항 6절). 결과가 있고 `has_data`면 `초과 n건`이다.
 * 고른 기간은 “고른 기간 데이터 없음”(Q-185), 비교 기간은 결과가 없거나 데이터 없음이면 “비교 기간 데이터 없음”(Q-152).
 */
export function compareValueText(side: CompareSide | null, which: 'base' | 'compare'): string {
  if (side !== null && side.has_data && side.over_count !== null) return `초과 ${side.over_count}건`
  return which === 'base' ? MESSAGES.NO_BASE : MESSAGES.NO_COMPARE
}

/**
 * 값 칸 옆의 유효 관측 건수(Q-196). “초과 9건 · 유효 관측 343건”처럼 읽힌다.
 * 데이터 없음이거나 서버가 건수를 주지 않으면 null(보이지 않음).
 */
export function compareCountText(side: CompareSide | null): string | null {
  if (side === null || !side.has_data || side.measurement_count === null) return null
  return `유효 관측 ${side.measurement_count}건`
}

/**
 * 차이 칸에 차이 대신 보일 글(2026-12-10 Q-222). 한쪽이나 두 쪽의 유효 관측이 0이면 “비교할 수 없습니다(…)”.
 * 한쪽이라도 데이터 없음(결과가 없거나 `has_data` false, Q-152·185)이면 그것이 앞서 차이를 비우므로 null.
 * 건수를 모르면(null) 0으로 보지 않는다. 막을 것이 없으면 null(차이를 그대로 보임).
 */
export function diffBlockedText(base: CompareSide | null, compare: CompareSide | null): string | null {
  if (base === null || compare === null || !base.has_data || !compare.has_data) return null
  const baseZero = base.measurement_count === 0
  const compareZero = compare.measurement_count === 0
  if (baseZero && compareZero) return MESSAGES.NO_DIFF_BOTH
  if (baseZero) return MESSAGES.NO_DIFF_BASE
  if (compareZero) return MESSAGES.NO_DIFF_COMPARE
  return null
}

/** 차이 옆 글(Q-196): +는 “늘어남”, −는 “줄어듦”, 0은 “같음”. 차이를 비우면 빈 글자. 색은 바꾸지 않는다. */
export function diffWord(diff: number | null): string {
  if (diff === null) return ''
  if (diff > 0) return '늘어남'
  if (diff < 0) return '줄어듦'
  return '같음'
}

/**
 * 기간 비교에서 400을 받았을 때 앞에서 본 결과를 남길지.
 * 조회 조건이 틀리면(INVALID_FILTER) 남기고(요구사항 6절), 같은 기간(SAME_PERIOD)이면 지운다(Q-156).
 */
export function keepsCompareResult(error: { code: string } | null): boolean {
  return error !== null && error.code !== 'SAME_PERIOD'
}

/** 초과 비율과 나눈 두 수(설계 5.3절 구역 상세) */
export function rateWithParts(over: number, all: number, rate: string | null): string {
  return `${rateText(rate)} (초과 ${over}건 ÷ 유효 관측 ${all}건)`
}

/** 구역 상세의 이름. `all`이면 전체 구역 */
export function zoneTitle(zoneId: string, zoneName: string | null | undefined): string {
  if (zoneId === 'all') return '전체 구역'
  return [zoneName, zoneId].filter(Boolean).join(' ')
}

// 점검 요청의 상태와 처리 결과 (설계 3.5절)
export const REQUEST_STATUS_NAMES: Record<RequestStatus, string> = {
  RECEIVED: '접수',
  REVIEWING: '검토 중',
  DONE: '완료',
  HELD: '보류',
  CANCELLED: '취소',
}

export const REQUEST_RESULT_NAMES: Record<RequestResult, string> = {
  NEED_COLLECT: '수거 필요',
  NEED_CHECK: '현장 확인 필요',
  ON_HOLD: '보류 중',
}

/**
 * 수거함 상세의 자기 점검 요청 칸(설계 5.3절, Q-154).
 * 처리 상태·처리 결과와 함께 요청 사유와 처리 이유를 나눠 보인다. 처리 전이면 처리 결과와 처리 이유는 “–”.
 */
export function myRequestFacts(request: MyRequest): [label: string, value: string][] {
  return [
    ['처리 상태', REQUEST_STATUS_NAMES[request.status] ?? request.status],
    ['처리 결과', request.result === null ? '–' : (REQUEST_RESULT_NAMES[request.result] ?? request.result)],
    ['요청 사유', request.reason],
    ['처리 이유', request.handle_reason ?? '–'],
  ]
}
