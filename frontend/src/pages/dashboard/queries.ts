import { useEffect, useRef, type RefObject } from 'react'
import { useLocation } from 'react-router'
import { fetchDashboard, fetchPeriods, fetchTrend, fetchZones } from '../../api/dashboard.ts'

/** 주소를 화면이 저절로 바꿨을 때만 붙인다. */
export interface AutoState {
  auto: boolean
}

/**
 * 지금 보내는 요청이 저절로 하는 새로고침 때문인지. 그렇다면 auto=1을 붙인다.
 * 사람이 주소(조건)를 바꾸면 다시 사람의 요청이 된다. 요청을 보내는 useQuery보다 먼저 부른다.
 */
export function useAutoFlag(): RefObject<boolean> {
  const location = useLocation()
  const auto = useRef(false)
  useEffect(() => {
    auto.current = (location.state as AutoState | null)?.auto === true
  }, [location.key, location.state])
  return auto
}

type Flag = RefObject<boolean>

export function periodsQuery(flag: Flag) {
  return {
    queryKey: ['dashboard', 'periods'],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchPeriods({ signal, auto: flag.current }),
  }
}

/** 구역 목록은 기간이 정해진 뒤에만 부른다. 기간 없이 부르면 400이다(기간 비교를 처음 열 때). */
export function zonesQuery(flag: Flag, period: string) {
  return {
    queryKey: ['dashboard', 'zones', period],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchZones(period, { signal, auto: flag.current }),
    enabled: period !== '',
  }
}

export function mainQuery(flag: Flag, period: string, zone: string) {
  return {
    queryKey: ['dashboard', 'main', period, zone],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchDashboard(period, zone, { signal, auto: flag.current }),
  }
}

export function trendQuery(flag: Flag, period: string, bin: string) {
  return {
    queryKey: ['dashboard', 'trend', period, bin],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchTrend(period, bin, { signal, auto: flag.current }),
    enabled: bin !== '',
  }
}
