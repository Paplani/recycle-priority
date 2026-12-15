// 수거 작업 대기 목록 (설계 4.7절, FR-27). 칸 이름은 설계 3.5절 `queue_items`를 따른다(서버와 맞출 것).
import { download, request, type Download } from './client.ts'
import type { ListAnswer, Person } from './inspections.ts'

export type QueueStatus = 'WAITING' | 'DONE'

export interface QueueItem {
  id: number
  bin_id: string
  bin_name: string
  zone_id: string
  zone_name: string
  /** 담은 목록의 기간 시작 */
  period_start: string
  assignee: string
  /** 날짜만 뜻하는 값이라 `YYYY-MM-DD 00:00:00`(설계 4.1절) */
  due_date: string
  status: QueueStatus
  /** 예정일이 지난 대기. 보이기만 한다(Q-103). */
  overdue: boolean
  created_at: string
  created_by?: Person | null
  updated_at?: string | null
  done_at?: string | null
  done_by?: Person | null
}

export interface QueueQuery {
  status?: string
  page?: string
}

/** 담기. 가장 최근 기간의 수거 권장 목록에서만(FR-27) */
export interface QueueAddBody {
  bin_id: string
  period_start: string
  assignee: string
  due_date: string
}

/** 고치기. 대기일 때만(Q-103) */
export interface QueueEditBody {
  assignee: string
  due_date: string
}

interface Options {
  signal?: AbortSignal
}

const PATH = '/api/admin/queue'

export function fetchQueue(query: QueueQuery, options: Options = {}): Promise<ListAnswer<QueueItem>> {
  return request(PATH, { ...options, query: { ...query } })
}

/** 대기 목록 CSV(설계 4.9절). 지금 상태 거르기 그대로, 쪽은 없다. */
export function downloadQueue(query: Omit<QueueQuery, 'page'>): Promise<Download> {
  return download(`${PATH}/export`, { ...query })
}

export function addToQueue(body: QueueAddBody): Promise<QueueItem> {
  return request(PATH, { method: 'POST', body })
}

export function editQueueItem(id: number, body: QueueEditBody): Promise<QueueItem> {
  return request(`${PATH}/${id}`, { method: 'PATCH', body })
}

/** 완료. 되돌릴 수 없다(FR-27). */
export function finishQueueItem(id: number): Promise<QueueItem> {
  return request(`${PATH}/${id}/done`, { method: 'POST' })
}

export function deleteQueueItem(id: number): Promise<void> {
  return request(`${PATH}/${id}`, { method: 'DELETE' })
}

/** 할 일 수: 예정일이 지난 대기 수(설계 4.9절, FR-34). 사람이 한 동작에 딸린 조회라 auto=1을 붙이지 않는다. */
export function fetchOverdueCount(): Promise<{ overdue: number }> {
  return request(`${PATH}/count`)
}
