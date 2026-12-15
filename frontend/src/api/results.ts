// 전처리 결과 (설계 4.6절)
import { download, request } from './client.ts'

const PATH = '/api/admin/results'

export type ResultKind = 'bin_latest' | 'bin_hourly'
export const RESULT_KINDS: ResultKind[] = ['bin_latest', 'bin_hourly']

export interface Period {
  start: string
  end: string
}

/** 결과 한 줄. 칸 이름은 원문과 같다. 소수는 글자로 온다. */
export type ResultRow = Record<string, string | number | null>

export interface ResultWarnings {
  missing_bins?: string[] | null
  missing_hour_rows?: number | null
}

/** REPLACED: 같은 계정이 다른 창에서 결과 화면을 열어 서버가 버린 묶음(2026-12-09 Q-207). 로그아웃·취소·나가기·24시간 지남은 CANCELLED */
export type BundleStatus = 'WAITING' | 'READY' | 'ERROR' | 'CANCELLED' | 'APPLIED' | 'STALE' | 'REPLACED'

export interface BundleFile {
  file_id: number
  kind: ResultKind
  pin: string
  original_name: string
  uploaded_at: string
  status: 'CHECKED' | 'ERROR' | 'APPLIED' | 'REPLACED' | 'DISCARDED'
  row_count: number | null
  preview: ResultRow[] | null
  warnings: ResultWarnings | null
  error_count: number | null
  /** 그 파일 오류의 코드(겹치지 않게 정렬, 없으면 []). 설계 4.6절(Q-149). 옛 서버는 주지 않는다. */
  error_codes?: string[]
}

export interface Bundle {
  id: number
  status: BundleStatus
  period: Period | null
  files: BundleFile[]
  missing_kinds: ResultKind[]
  /**
   * 묶음의 기간이 이미 반영된 기간이면 true(Q-192). 기간이 아직 없으면 false. 옛 서버는 주지 않는다.
   * 반영한 뒤 다시 받으면 true가 되므로 화면은 열린 묶음(반영 전)에만 쓴다.
   */
  period_applied?: boolean
}

/** 빈 묶음을 만든다. 앞에 열어 둔 내 묶음은 서버가 버린다. 사람이 쓴 것이 없어 저장으로 보지 않는다. */
export function createBundle(): Promise<{ id: number; status: BundleStatus }> {
  return request(`${PATH}/bundles`, { method: 'POST', saves: false })
}

export function fetchBundle(id: number): Promise<Bundle> {
  return request(`${PATH}/bundles/${id}`)
}

export function uploadFile(id: number, kind: ResultKind, pin: string, file: File): Promise<unknown> {
  const body = new FormData()
  body.set('kind', kind)
  body.set('pin', pin)
  body.set('file', file)
  return request(`${PATH}/bundles/${id}/files`, { method: 'POST', body })
}

export function cancelBundle(id: number): Promise<void> {
  return request(`${PATH}/bundles/${id}`, { method: 'DELETE' })
}

/** 화면을 떠날 때 버린다. 답은 보지 않는다. 못 버린 것은 서버가 나중에 버린다(설계 3.3절). */
export async function discardBundle(id: number): Promise<void> {
  try {
    await request(`${PATH}/bundles/${id}`, { method: 'DELETE', keepalive: true, keepOn401: true })
  } catch {
    // 떠나는 화면이라 알릴 곳이 없다.
  }
}

export interface ApplyResult {
  already_applied: boolean
  period: Period
}

export function applyBundle(id: number): Promise<ApplyResult> {
  return request(`${PATH}/bundles/${id}/apply`, { method: 'POST' })
}

interface CurrentFile {
  original_name: string
  uploaded_at: string
}

export interface CurrentResult {
  period: Period
  applied_at: string
  latest: CurrentFile
  hourly: CurrentFile
}

export function fetchCurrent(signal?: AbortSignal): Promise<{ items: CurrentResult[] }> {
  return request(`${PATH}/current`, { signal })
}

export interface RowFilters {
  period_start: string
  zone_id: string
  bin_id: string
  page: string
}

export interface RowPage {
  items: ResultRow[]
  total: number
  page: number
  size: number
}

export function fetchRows(kind: ResultKind, filters: RowFilters, signal?: AbortSignal): Promise<RowPage> {
  const path = kind === 'bin_latest' ? 'latest' : 'hourly'
  return request(`${PATH}/rows/${path}`, { query: { ...filters }, signal })
}

export async function downloadErrors(fileId: number): Promise<Blob> {
  return (await download(`${PATH}/files/${fileId}/errors.csv`)).blob
}
