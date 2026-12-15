import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import type { AppliedPeriod } from '../../api/dashboard.ts'
import { Page } from '../../components/Page.tsx'
import { PeriodFallbackProvider } from '../../components/PeriodNotice.tsx'
import { LoadError, Loading, NoResult, NoResultYet, QueryView } from '../../components/states.tsx'
import type { TitleFollowState } from '../../components/TitleFocus.tsx'
import { keptRoute, periodRoute, withLatestPeriod, type PeriodFallbackState } from '../../lib/periodGate.ts'
import { useEveryMinute } from '../../lib/useEveryMinute.ts'
import { periodsQuery, useAutoFlag, type AutoState } from './queries.ts'

interface PeriodGateProps {
  /** 기간을 정하기 전의 화면 이름 */
  title: string
  tabs?: ReactNode
  /** 반영된 결과가 하나도 없을 때 “관리자가 결과를 반영하면 볼 수 있습니다.”를 붙일지(대시보드·목록, Q-206) */
  waitHint?: boolean
  /** 반영된 기간으로 정해진 뒤 그릴 화면. 그 화면이 제목 줄까지 그린다. */
  children: (period: string) => ReactNode
}

/**
 * 주소의 기간을 정한다(대시보드·목록·수거함 상세·구역 상세).
 * 기간을 고르지 않았으면 가장 최근 기간으로 보낸다(Q-08). 반영되지 않은 기간이면 가장 새 반영 기간으로 열고
 * “그 기간의 결과가 없어 가장 최근 기간을 보여 줍니다.”를 알린다(2026-12-09 Q-205). 반영된 것이 없으면 생길 때까지 기다린다.
 */
export function PeriodGate({ title, tabs, waitHint = false, children }: PeriodGateProps) {
  const [params] = useSearchParams()
  const period = params.get('period') ?? ''
  const auto = useAutoFlag()
  // 대시보드·목록의 기간 목록과 같은 것을 함께 쓴다. 앞에서 받아 둔 목록이 이 기간을 갖고 있으면 기다리지 않는다.
  const periods = useQuery({ ...periodsQuery(auto), staleTime: 10_000 })
  // 이미 그린 기간의 화면은 기간 목록을 다시 받는 동안 지우지 않는다(keptRoute)
  const [viewed, setViewed] = useState<string | null>(null)
  const route = keptRoute(
    periodRoute(period, {
      data: periods.data,
      error: periods.error,
      isFetching: periods.isFetching,
      fresh: periods.isFetchedAfterMount || !periods.isStale,
    }),
    viewed,
    period,
  )
  const nextViewed = route === 'view' ? period : route === 'first' ? null : viewed
  if (nextViewed !== viewed) setViewed(nextViewed)
  if (route === 'view') return <PeriodFallbackProvider period={period}>{children(period)}</PeriodFallbackProvider>
  return (
    <Page title={title} tabs={tabs}>
      {route === 'wait' ? <Loading /> : <FirstPeriod periods={periods} asked={period} waitHint={waitHint} />}
    </Page>
  )
}

interface FirstPeriodProps {
  periods: UseQueryResult<AppliedPeriod[]>
  /** 주소에 있던 반영되지 않은 기간. 없으면 빈 글자 */
  asked: string
  waitHint: boolean
}

/** 가장 최근 기간으로 보낸다. 반영된 것이 없으면 1분마다 다시 물어 생길 때까지 기다린다. */
function FirstPeriod({ periods, asked, waitHint }: FirstPeriodProps) {
  const [params] = useSearchParams()
  const auto = useAutoFlag()

  function refresh(byItself: boolean) {
    auto.current = byItself
    void periods.refetch({ cancelRefetch: !byItself })
  }
  useEveryMinute(() => refresh(true))

  const latest = periods.data?.[0]?.start
  if (latest) {
    // 앞에서 받아 둔 목록은 옛것일 수 있다. 새로 받은 것만 쓴다.
    // 열기 바로 전(10초 안)에 받은 것은 새로 받은 것으로 본다(대시보드의 periodsQuery와 같은 staleTime).
    if (!periods.isFetchedAfterMount && periods.isStale) return <Loading />
    if (periods.error) return <LoadError error={periods.error} onRetry={() => refresh(false)} />
    // 화면을 옮겨 온 바로 뒤라면 새로 그려지는 화면 이름으로 포커스를 잇는다(Q-197, TitleFocus).
    // 반영되지 않은 기간에서 왔으면 옮긴 화면이 알린다(Q-205).
    const state: AutoState & TitleFollowState & PeriodFallbackState = { auto: auto.current, titleFollows: true }
    if (asked !== '') state.periodFallback = true
    return <Navigate to={`?${withLatestPeriod(params, latest)}`} replace state={state} />
  }
  return (
    <QueryView query={periods}>
      {() =>
        waitHint ? (
          <NoResultYet onRefresh={() => refresh(false)} />
        ) : (
          <>
            <NoResult />
            <button type="button" className="btn" onClick={() => refresh(false)}>
              새로고침
            </button>
          </>
        )
      }
    </QueryView>
  )
}
