// 점검 요청과 조치 요청 (설계 4.4절). 응답의 칸 이름은 서버의 `backend/app/schemas/inspection.py`와 같다.
import type { RequestResult, RequestStatus } from './bins.ts'
import { request } from './client.ts'
import type { BinState } from './dashboard.ts'

export type { RequestResult, RequestStatus }

/** 수거함 하나의 최신 상태 값. 요청할 때 값과 지금 값이 같은 모양이다. 미확인이면 적재율·측정 시각이 null */
export interface BinSnapshot {
  period: { start: string; end: string }
  state: BinState
  measured_at: string | null
  fill_pct: string | null
  threshold_pct: string
}

export interface Person {
  id: number
  login_id: string
  display_name: string
}

/** 요청 한 줄. 내 점검 요청의 한 줄과 상세(설계 3.5절 `inspection_requests`) */
export interface Inspection {
  id: number
  bin_id: string
  bin_name: string
  zone_id: string
  zone_name: string
  /** 요청한 기간의 시작 */
  period_start: string
  /** 요청 사유 */
  reason: string
  status: RequestStatus
  /** 처리 결과. 완료나 보류 전이면 null */
  result: RequestResult | null
  /** 처리 이유. 완료나 보류 전이면 null */
  handle_reason: string | null
  created_at: string
  handled_at: string | null
  /** 바꿀 때 함께 보낸다. 다르면 409 VERSION_CONFLICT */
  version: number
  /** 요청할 때 값. 서버가 그 기간의 결과에서 읽어 저장한 것 */
  requested: BinSnapshot
}

/** 관리자가 보는 한 줄. 누가 요청했고 누가 처리했는지를 더한다. */
export interface AdminInspection extends Inspection {
  requester: Person
  /** 완료·보류한 관리자. 그 전이면 null */
  handler: Person | null
}

/** 처리 기록 한 줄(설계 3.5절 `inspection_logs`). 오래된 것부터 온다. */
export interface InspectionLog {
  /** 처음 접수한 줄은 null */
  from_status: RequestStatus | null
  to_status: RequestStatus
  result: RequestResult | null
  reason: string | null
  actor: Person
  created_at: string
}

/** 조치 요청 상세: 요청할 때 값(requested), 지금 값(current, 가장 최근 기간), 처리 기록(설계 4.4절) */
export interface AdminInspectionDetail extends AdminInspection {
  /** 가장 최근 기간의 값. 결과가 없거나 그 기간에 이 수거함이 없으면 null. 409의 current와 다른 것이다. */
  current: BinSnapshot | null
  logs: InspectionLog[]
}

/** 목록 (설계 4.1절: `{items, total, page, size}`) */
export interface ListAnswer<T> {
  items: T[]
  total: number
  page: number
  size: number
}

export interface RequestsQuery {
  status?: string
  page?: string
}

export interface ActionsQuery extends RequestsQuery {
  q?: string
}

/** 관리자가 상태를 바꿀 때 보내는 것. 검토 시작은 상태만, 완료·보류는 결과와 사유를 함께 */
export interface HandleBody {
  version: number
  status: RequestStatus
  result?: string
  reason?: string
}

interface Options {
  signal?: AbortSignal
}

const MINE = '/api/inspections'
const ADMIN = '/api/admin/inspections'

/** 점검 요청. 요청할 때 값은 서버가 그 기간의 결과에서 읽어 저장한다. */
export function createInspection(binId: string, periodStart: string, reason: string): Promise<Inspection> {
  return request(MINE, { method: 'POST', body: { bin_id: binId, period_start: periodStart, reason } })
}

export function fetchMyInspections(query: RequestsQuery, options: Options = {}): Promise<ListAnswer<Inspection>> {
  return request(MINE, { ...options, query: { ...query } })
}

export function fetchMyInspection(id: number | string, options: Options = {}): Promise<Inspection> {
  return request(`${MINE}/${encodeURIComponent(String(id))}`, options)
}

/** 취소. 접수일 때만 된다(Q-83). 이유는 받지 않는다. */
export function cancelInspection(id: number, version: number): Promise<Inspection> {
  return request(`${MINE}/${id}/cancel`, { method: 'POST', body: { version } })
}

export function fetchActions(query: ActionsQuery, options: Options = {}): Promise<ListAnswer<AdminInspection>> {
  return request(ADMIN, { ...options, query: { ...query } })
}

export function fetchAction(id: string, options: Options = {}): Promise<AdminInspectionDetail> {
  return request(`${ADMIN}/${encodeURIComponent(id)}`, options)
}

export function handleAction(id: number, body: HandleBody): Promise<AdminInspectionDetail> {
  return request(`${ADMIN}/${id}`, { method: 'PATCH', body })
}

/** 할 일 수: 접수 상태인 요청 수(설계 4.9절, FR-34). 사람이 한 동작에 딸린 조회라 auto=1을 붙이지 않는다. */
export function fetchReceivedCount(): Promise<{ received: number }> {
  return request(`${ADMIN}/count`)
}
