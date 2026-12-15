import type { UseQueryResult } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { fetchBin, fetchBins, fetchCompare, fetchZone } from '../../api/bins.ts'
import { toApiError, type ApiError } from '../../api/errors.ts'
import { listQuery, type CompareFilter, type ListFilter } from '../../lib/bins.ts'

// 상세에 다녀오는 동안 값을 버리지 않는다. 돌아오면 바로 그려 보던 높이를 찾는다(설계 5.2절).
const KEEP = 30 * 60_000

export function listQueryOptions(filter: ListFilter) {
  const query = listQuery(filter)
  return {
    queryKey: ['bins', 'list', query],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchBins(query, { signal }),
    gcTime: KEEP,
  }
}

export function binQueryOptions(id: string, period: string) {
  return {
    queryKey: ['bins', 'detail', id, period],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchBin(id, period, { signal }),
  }
}

export function zoneQueryOptions(id: string, period: string) {
  return {
    queryKey: ['zones', 'detail', id, period],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchZone(id, period, { signal }),
    gcTime: KEEP,
  }
}

export function compareQueryOptions(filter: CompareFilter) {
  return {
    queryKey: ['dashboard', 'compare', filter.period, filter.compare, filter.zone],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchCompare(filter.period, filter.compare, filter.zone, { signal }),
    enabled: filter.period !== '' && filter.compare !== '',
  }
}

/** 보이는 값과 그 값을 부른 조건 */
export interface Shown<T, F> {
  data: T
  filter: F
  /** 그 값을 받은 시각(목록 제목 줄의 “(마지막 HH:mm:ss)”, Q-206) */
  at: number
}

/**
 * 조회 조건이 틀리면(400) 앞에서 본 결과를 그대로 둔다(요구사항 6절 INVALID_FILTER).
 * badFilter는 칸에 보일 오류다.
 */
export function useKeptOnBadFilter<T, F>(query: UseQueryResult<T>, filter: F) {
  const error = query.error ? toApiError(query.error) : null
  const badFilter: ApiError | null = error?.status === 400 ? error : null
  const [seen, setSeen] = useState<Shown<T, F>>()
  const { data, dataUpdatedAt: at } = query
  const key = JSON.stringify(filter)
  useEffect(() => {
    if (data !== undefined) setSeen({ data, filter: JSON.parse(key) as F, at })
  }, [data, key, at])
  return { badFilter, seen: badFilter ? seen : undefined }
}
