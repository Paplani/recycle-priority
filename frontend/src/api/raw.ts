// 원본 조회 (설계 4.6절 마지막 세 줄). 소수는 글자로 온다.
import { request } from './client.ts'

const PATH = '/api/admin/raw'

/** 원본 파일의 종류. 주소의 끝과 같다. */
export type RawKind = 'bins' | 'measurements' | 'collections'
export const RAW_KINDS: RawKind[] = ['bins', 'measurements', 'collections']

/** 원본 한 줄. 원문의 칸 이름 그대로 + `file_id`, `row_no`, `loaded_at`(수거함은 `first_loaded_at`도). */
export type RawRow = Record<string, string | number | null>

/** 4.1절의 목록 모양 */
export interface RawPage {
  items: RawRow[]
  total: number
  page: number
  size: number
}

/** 서버에 보낼 조건(설계 4.6절의 이름). 빈 값은 보내지 않는다(client.ts). */
export type RawQuery = Record<string, string>

export function fetchRaw(kind: RawKind, query: RawQuery, signal?: AbortSignal): Promise<RawPage> {
  return request(`${PATH}/${kind}`, { query, signal })
}
