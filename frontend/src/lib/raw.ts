// 별도 데이터 관리(원본 조회)의 규칙 (설계 4.6절, 5.1절. 요구사항 FR-20, Q-16, Q-163, Q-164, Q-165).
// 조건은 주소에 남긴다(설계 5.2절). 주소에 적힌 값을 고치지 않고 보낸다. 틀리면 서버가 400을 준다.
import { ApiError, toApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import type { RawKind, RawQuery, RawRow } from '../api/raw.ts'

export interface RawFieldSpec {
  /** 주소와 서버에 쓰는 이름(설계 4.6절) */
  name: string
  label: string
  placeholder?: string
  /** 숫자 칸. 글자로 받아 그대로 보낸다(0~100 밖이면 서버가 400, Q-164). */
  numeric?: boolean
}

export interface RawTabSpec {
  kind: RawKind
  /** 탭 이름 */
  name: string
  /** 원본 파일 이름(설계 2절, 안내 자료의 샘플 CSV) */
  file: string
  /** 날짜 조건이 무엇의 날짜인지. 수거함은 적재일(설계 4.6절) */
  dateLabel: string
  fields: RawFieldSpec[]
  /** 표의 칸. 원문 칸 이름 그대로 + 추적용 칸(설계 4.6절) */
  columns: string[]
}

const TRACE = ['file_id', 'row_no', 'loaded_at']

export const RAW_TABS: RawTabSpec[] = [
  {
    kind: 'bins',
    name: '수거함',
    file: 'master.csv',
    dateLabel: '적재일',
    fields: [
      { name: 'bin_id', label: '수거함 ID (똑같은 것)', placeholder: '예: B001' },
      { name: 'bin_name', label: '수거함 이름 (일부만 써도 됨)' },
      { name: 'zone_id', label: '구역 ID (똑같은 것)', placeholder: '예: PZ001' },
      { name: 'zone_name', label: '구역 이름 (일부만 써도 됨)' },
      { name: 'bin_type', label: '유형 (똑같은 것)', placeholder: '예: 종이팩' },
      { name: 'threshold_min', label: '경보 기준 최소(%, 이상)', placeholder: '0~100', numeric: true },
      { name: 'threshold_max', label: '경보 기준 최대(%, 이하)', placeholder: '0~100', numeric: true },
    ],
    columns: ['bin_id', 'bin_name', 'zone_id', 'zone_name', 'bin_type', 'threshold_pct', ...TRACE, 'first_loaded_at'],
  },
  {
    kind: 'measurements',
    name: '측정',
    file: 'measurements.csv',
    dateLabel: '측정일',
    fields: [
      { name: 'measurement_id', label: '측정 ID (똑같은 것)', placeholder: '예: ME000001' },
      { name: 'bin_id', label: '수거함 ID (똑같은 것)', placeholder: '예: B001' },
      { name: 'fill_min', label: '적재율 최소(%, 이상)', placeholder: '0~100', numeric: true },
      { name: 'fill_max', label: '적재율 최대(%, 이하)', placeholder: '0~100', numeric: true },
    ],
    columns: ['measurement_id', 'bin_id', 'measured_at', 'fill_pct', ...TRACE],
  },
  {
    kind: 'collections',
    name: '수거',
    file: 'collections.csv',
    dateLabel: '수거일',
    fields: [
      { name: 'collection_id', label: '수거 ID (똑같은 것)', placeholder: '예: CO000001' },
      { name: 'bin_id', label: '수거함 ID (똑같은 것)', placeholder: '예: B001' },
    ],
    columns: ['collection_id', 'bin_id', 'collected_at', ...TRACE],
  },
]

/** 주소의 `tab`. 모르는 값이면 첫 탭(수거함)이다. */
export function rawTab(params: URLSearchParams): RawTabSpec {
  return RAW_TABS.find((tab) => tab.kind === params.get('tab')) ?? RAW_TABS[0]!
}

/**
 * 한 탭의 조건. 날짜는 화면에서 고른 날(`YYYY-MM-DD`)이고 끝 날짜를 포함한다.
 * values의 이름은 설계 4.6절과 같다. 없는 것은 빈 글자다.
 */
export interface RawFilter {
  from: string
  to: string
  values: Record<string, string>
  page: string
}

export function readRawFilter(tab: RawTabSpec, params: URLSearchParams): RawFilter {
  const values: Record<string, string> = {}
  for (const field of tab.fields) values[field.name] = params.get(field.name) ?? ''
  return { from: params.get('from') ?? '', to: params.get('to') ?? '', values, page: params.get('page') ?? '' }
}

/** 이 탭의 주소. 빈 값과 처음 값(1쪽)은 적지 않는다. */
export function rawPath(tab: RawTabSpec, filter: RawFilter): string {
  const params = new URLSearchParams({ tab: tab.kind })
  if (filter.from !== '') params.set('from', filter.from)
  if (filter.to !== '') params.set('to', filter.to)
  for (const field of tab.fields) {
    const value = filter.values[field.name] ?? ''
    if (value !== '') params.set(field.name, value)
  }
  if (filter.page !== '' && filter.page !== '1') params.set('page', filter.page)
  return `/admin/raw?${params}`
}

/** 그 쪽의 주소. 다른 조건은 그대로 둔다. */
export function rawPagePath(tab: RawTabSpec, filter: RawFilter, page: number): string {
  return rawPath(tab, { ...filter, page: String(page) })
}

/** 조회 단추. 앞뒤 빈칸을 빼고 처음 쪽부터 본다. */
export function searchRawFilter(draft: RawFilter): RawFilter {
  const values: Record<string, string> = {}
  for (const [name, value] of Object.entries(draft.values)) values[name] = value.trim()
  return { from: draft.from.trim(), to: draft.to.trim(), values, page: '' }
}

/**
 * 다른 탭으로 옮길 때의 주소. 세 파일에 함께 있는 조건(날짜, 수거함 ID)만 남기고 쪽은 처음으로 돌린다.
 * 그 탭에 없는 조건은 버린다(보이지 않는 조건이 결과를 거르지 않게).
 */
export function rawTabPath(from: RawTabSpec, params: URLSearchParams, to: RawTabSpec): string {
  const now = readRawFilter(from, params)
  const values: Record<string, string> = {}
  for (const field of to.fields) values[field.name] = now.values[field.name] ?? ''
  return rawPath(to, { from: now.from, to: now.to, values, page: '' })
}

/** 달력에 있는 `YYYY-MM-DD`인지 */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const at = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === text
}

/** 다음 날 `YYYY-MM-DD`. 한국시간의 날짜 글자를 날짜로만 다룬다(브라우저 시간대와 상관없음). */
export function nextDay(date: string): string {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + 1)
  return at.toISOString().slice(0, 10)
}

/**
 * 서버에 보낼 조건(설계 4.6절의 이름).
 * 시작 날짜는 그날 00:00, 끝 날짜는 다음 날 00:00을 보낸다(`date_to`는 미만, Q-16).
 * 날짜가 아닌 글자는 고치지 않고 보낸다. 서버가 400 `INVALID_DATETIME`을 준다.
 */
export function rawQuery(tab: RawTabSpec, filter: RawFilter): RawQuery {
  const query: RawQuery = {}
  if (filter.from !== '') query.date_from = isDate(filter.from) ? `${filter.from} 00:00:00` : filter.from
  if (filter.to !== '') query.date_to = isDate(filter.to) ? `${nextDay(filter.to)} 00:00:00` : filter.to
  for (const field of tab.fields) {
    const value = filter.values[field.name] ?? ''
    if (value !== '') query[field.name] = value
  }
  if (filter.page !== '') query.page = filter.page
  return query
}

/**
 * 조건이 하나라도 있는지. 쪽(`page`)은 조건이 아니다(Q-165).
 * values에는 이 탭의 칸만 있으므로(`readRawFilter`) 다른 탭의 조건은 세지 않는다.
 * 빈칸뿐인 값은 서버가 거르지 않으므로(설계 4.6절, Q-166) 조건으로 세지 않는다.
 */
export function hasRawCondition(filter: RawFilter): boolean {
  return [filter.from, filter.to, ...Object.values(filter.values)].some((value) => value.trim() !== '')
}

/**
 * 0건일 때의 문구. 조건 없이 0건이면 원본을 아직 넣지 않은 것이고(Q-165),
 * 조건을 건 0건이면 조건에 맞는 원본이 없는 것이다(Q-163).
 */
export function rawEmptyMessage(filter: RawFilter): string {
  return hasRawCondition(filter) ? MESSAGES.NO_RAW : MESSAGES.NO_RAW_LOADED
}

/** 화면에 있는 칸의 이름. 서버가 이 칸의 오류를 주면 칸 아래에 보이고, 나머지(쪽 번호 등)는 위에 따로 보인다. */
export function rawFieldNames(tab: RawTabSpec): string[] {
  return ['date_from', 'date_to', ...tab.fields.map((field) => field.name)]
}

const DATE_FIELDS = new Set(['date_from', 'date_to'])

/**
 * 날짜 칸(date_from·date_to)의 형식 오류(400 `INVALID_DATETIME`)는 “날짜를 다시 골라 주세요”(요구사항 6절, Q-209, 오류점검 R-17).
 * 한 칸만 틀리면 code가 INVALID_DATETIME이고 field가 그 칸이다. 여러 칸이 틀리면 code는 VALIDATION_ERROR이고
 * errors의 줄마다 코드가 없으므로, 날짜 칸 줄은 모두 이 문구로 바꾼다(날짜 칸이 비면 조건을 보내지 않아 날짜 칸의 입력 오류는 형식 오류뿐이다).
 * 다른 칸의 문구와 시작·끝 순서 오류(INVALID_PERIOD)는 그대로 둔다.
 */
function withDateAgain(error: ApiError): ApiError {
  if (error.status !== 400) return error
  const isDate = (field: string | undefined) => field !== undefined && DATE_FIELDS.has(field)
  const single = error.code === 'INVALID_DATETIME' && isDate(error.field)
  const many = error.code === 'VALIDATION_ERROR' && (error.errors ?? []).some((item) => isDate(item.field))
  if (!single && !many) return error
  const errors = error.errors?.map((item) =>
    item.row === undefined && isDate(item.field) ? { ...item, message: MESSAGES.DATE_AGAIN } : item,
  )
  const firstIsDate = isDate(error.field)
  return new ApiError(error.status, error.code, {
    message: firstIsDate ? MESSAGES.DATE_AGAIN : error.message,
    field: error.field,
    errors,
    trace_id: error.traceId,
  })
}

/**
 * 시작이 끝과 같거나 늦음(400 `INVALID_PERIOD`)에 칸이 없으면 끝 날짜 칸에 보인다(요구사항 6절 “칸에 표시”).
 * 칸이 있으면 서버가 준 대로 둔다. 날짜 칸의 형식 오류는 withDateAgain.
 */
export function placeRawError(raw: unknown): ApiError | null {
  if (!raw) return null
  const error = withDateAgain(toApiError(raw))
  if (error.code !== 'INVALID_PERIOD' || error.field !== undefined || (error.errors?.length ?? 0) > 0) return error
  return new ApiError(error.status, error.code, { message: error.message, field: 'date_to', trace_id: error.traceId })
}

/** 표의 한 칸. 원본이므로 서버가 준 글자를 그대로 보인다(반올림하지 않음). 빈 값은 “–”. */
export function rawCell(value: RawRow[string] | undefined): string {
  if (value === null || value === undefined || value === '') return '–'
  return String(value)
}
