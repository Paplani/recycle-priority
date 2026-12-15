// 조회 조건 저장의 규칙 (설계 4.7·5.3절, FR-25, Q-104)
import { ApiError, toApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import type { Preset, PresetBody } from '../api/presets.ts'
import { listPath, ORDER_OPTIONS, SORT_OPTIONS, STATE_OPTIONS, type ListFilter } from './bins.ts'

/** 한 사람에 10개까지, 이름은 1~30자(Q-104). 넘으면 서버가 409·400으로 알린다. */
export const PRESET_MAX = 10
export const PRESET_NAME_MAX = 30

/** 저장하는 조건. 기간과 쪽은 저장하지 않는다(FR-25: 검색어·구역·유형·상태·정렬). */
const SAVED: [keyof PresetBody, keyof ListFilter][] = [
  ['q', 'q'],
  ['zone_id', 'zone'],
  ['bin_type', 'type'],
  ['state', 'state'],
  ['sort', 'sort'],
  ['order', 'order'],
]

/** 지금 목록의 조건(주소)을 이름 붙여 보낸다. 빈 조건은 보내지 않는다. 이름은 쓴 그대로 보낸다. */
export function presetBody(name: string, filter: ListFilter): PresetBody {
  const body: PresetBody = { name }
  for (const [field, key] of SAVED) if (filter[key] !== '') body[field] = filter[key]
  return body
}

/**
 * 불러오기: 저장한 조건으로 목록 주소를 바꾼다. 기간은 지금 보는 기간 그대로, 쪽은 처음부터.
 * 저장한 구역이 이 기간에 없으면 서버가 400을 주고 앞 결과를 둔다(요구사항 6절 INVALID_FILTER).
 */
export function presetPath(preset: Preset, period: string): string {
  const value = (text: string | null | undefined) => text ?? ''
  return listPath({
    period,
    q: value(preset.q),
    zone: value(preset.zone_id),
    type: value(preset.bin_type),
    state: value(preset.state),
    sort: value(preset.sort),
    order: value(preset.order),
    page: '',
  })
}

function labelOf(options: { value: string; label: string }[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

/** 저장한(또는 저장할) 조건을 한 줄로. 아무 조건도 없으면 “조건 없음(전체, 수거 순서)” */
export function presetConditionText(condition: {
  q?: string | null
  zone_id?: string | null
  bin_type?: string | null
  state?: string | null
  sort?: string | null
  order?: string | null
}): string {
  const parts: string[] = []
  if (condition.q) parts.push(`검색어 “${condition.q}”`)
  if (condition.zone_id) parts.push(`구역 ${condition.zone_id}`)
  if (condition.bin_type) parts.push(`유형 ${condition.bin_type}`)
  if (condition.state) parts.push(`상태 ${labelOf(STATE_OPTIONS, condition.state)}`)
  if (condition.sort || condition.order) {
    const sort = labelOf(SORT_OPTIONS, condition.sort || 'priority')
    const order = labelOf(ORDER_OPTIONS, condition.order || 'asc')
    parts.push(`정렬 ${sort} ${order}`)
  }
  return parts.length === 0 ? '조건 없음(전체, 수거 순서)' : parts.join(' · ')
}

/**
 * 저장한 것이 10개 이상인지(2026-12-10 Q-226). 그러면 “지금 조건 저장” 단추를 끈다. 하나를 지우면 다시 켜진다.
 * 목록을 아직 받지 못했으면(undefined) 끄지 않는다(넘으면 서버가 409 PRESET_LIMIT로 막음).
 */
export function presetFull(count: number | undefined): boolean {
  return count !== undefined && count >= PRESET_MAX
}

/**
 * 저장 오류를 보일 모양. 11개째 저장의 409 PRESET_LIMIT는 서버 문구 대신 화면이 고른 글
 * “10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.”(Q-226, 단추 옆 안내와 같은 글). 문의 번호는 그대로 둔다.
 * 그 밖의 오류는 그대로.
 */
export function presetSaveError(error: ApiError | null): ApiError | null {
  if (error === null || error.code !== 'PRESET_LIMIT') return error
  return new ApiError(error.status, error.code, { message: MESSAGES.PRESET_FULL, trace_id: error.traceId })
}

/**
 * “지금 조건 저장” 단추 옆의 “10개까지 저장할 수 있습니다. 하나를 지운 뒤 저장해 주세요.” 안내를 보일지(Q-226).
 * 저장한 것이 10개 이상일 때 보이되, 11개째 저장의 409 PRESET_LIMIT(같은 글)가 보이는 동안에는 숨긴다(Q-188, 화면 QA M-32).
 */
export function showsLimitHint(count: number | undefined, saveError: unknown): boolean {
  if (count === undefined || count < PRESET_MAX) return false
  return !(saveError && toApiError(saveError).code === 'PRESET_LIMIT')
}

/** 이름 칸 아래 글자 수 */
export function presetNameCount(name: string): string {
  return `${[...name].length} / ${PRESET_NAME_MAX}자`
}
