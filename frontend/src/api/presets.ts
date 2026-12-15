// 조회 조건 저장 (설계 4.7절). 서버가 아직 없어 칸 이름은 설계 3.5절 `list_presets`를 따른다(서버와 맞출 것).
import { request } from './client.ts'

/** 저장한 조회 조건 하나. 저장하지 않은 조건은 null(또는 빈 글자)로 온다. */
export interface Preset {
  id: number
  name: string
  q: string | null
  zone_id: string | null
  bin_type: string | null
  state: string | null
  sort: string | null
  order: string | null
  created_at: string
}

/** 저장할 때 보내는 것. 빈 조건은 보내지 않는다. */
export interface PresetBody {
  name: string
  q?: string
  zone_id?: string
  bin_type?: string
  state?: string
  sort?: string
  order?: string
}

interface Options {
  signal?: AbortSignal
}

const PATH = '/api/presets'

/** 목록이 그대로 오든 `{items}`로 오든 읽는다(서버와 맞출 것). 최대 10개라 쪽은 없다. */
export function presetItems(answer: unknown): Preset[] {
  if (Array.isArray(answer)) return answer as Preset[]
  const items = (answer as { items?: unknown } | null)?.items
  return Array.isArray(items) ? (items as Preset[]) : []
}

export async function fetchPresets(options: Options = {}): Promise<Preset[]> {
  return presetItems(await request<unknown>(PATH, options))
}

export function createPreset(body: PresetBody): Promise<Preset> {
  return request(PATH, { method: 'POST', body })
}

/** 지우기. 남의 것은 403, 이미 지운 것은 404 */
export function deletePreset(id: number): Promise<void> {
  return request(`${PATH}/${id}`, { method: 'DELETE' })
}
