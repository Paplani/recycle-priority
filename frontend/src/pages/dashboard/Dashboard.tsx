import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { DashboardData } from '../../api/dashboard.ts'
import { isServerTrouble, toApiError } from '../../api/errors.ts'
import { MESSAGES } from '../../api/messages.ts'
import { useCan, useMenuName } from '../../auth/session.ts'
import { DashboardTabs } from '../../components/DashboardTabs.tsx'
import { SaveError } from '../../components/form.tsx'
import { Page } from '../../components/Page.tsx'
import { useDismissPeriodFallback } from '../../components/PeriodNotice.tsx'
import { hasNoResult, LoadError, Loading, NoResult, NoRows, RefreshFailed, ShortLoadError } from '../../components/states.tsx'
import { goneAfterPeriodChange, hasNoRows, newerPeriod, pickBin, rejectsField, type Choice } from '../../lib/dashboard.ts'
import { placeErrors } from '../../lib/dashboardErrors.ts'
import { formatKst } from '../../lib/format.ts'
import { refreshFailedAt } from '../../lib/refresh.ts'
import { useEveryMinute } from '../../lib/useEveryMinute.ts'
import { FilterBar } from './FilterBar.tsx'
import { Kpis } from './Kpis.tsx'
import { mainQuery, periodsQuery, trendQuery, useAutoFlag, zonesQuery } from './queries.ts'
import { Recommended } from './Recommended.tsx'
import { TrendCard } from './TrendCard.tsx'
import { ZoneCard } from './ZoneCard.tsx'

/** 화면에 보이는 값과 그 값의 조건 */
interface Shown {
  data: DashboardData
  period: string
  zone: string
  at: number
}

export function Dashboard({ period }: { period: string }) {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('DASHBOARD', '대시보드')
  const [params, setParams] = useSearchParams()
  const zone = params.get('zone') ?? ''
  const auto = useAutoFlag()
  const canOpenBins = useCan('BINS')('READ')

  // 아직 조회하지 않은 선택. 조회한 조건이 바뀌면 그것을 따른다. zoneAt은 그 구역을 고른 기간이다.
  const applied = `${period}|${zone}`
  const [edited, setEdited] = useState({ applied, period, zone, zoneAt: period })
  const draft = edited.applied === applied ? edited : { applied, period, zone, zoneAt: period }
  // 기간을 바꿔 고르기를 돌렸다는 알림. 구역과 수거함은 따로 보인다(Q-147, Q-150)
  const [reset, setReset] = useState({ zone: false, bin: false })

  const periods = useQuery({ ...periodsQuery(auto), staleTime: 10_000 })
  const zones = useQuery(zonesQuery(auto, draft.period))
  const main = useQuery(mainQuery(auto, period, zone))
  const zoneIds = zones.data && !hasNoResult(zones.data) ? zones.data.zones.map((item) => item.zone_id) : undefined

  // 고르는 중에 기간을 바꿨는데 고른 구역이 그 기간에 없으면 조회하기 전에 전체로 돌린다(Q-147).
  if (goneAfterPeriodChange({ period: draft.period, id: draft.zone }, { period: draft.zoneAt, id: draft.zone }, zoneIds)) {
    setEdited({ ...draft, zone: '', zoneAt: draft.period })
    setReset((old) => ({ ...old, zone: true }))
  }

  // 화면을 연 뒤 더 새로운 기간이 반영되면 알리기만 한다(Q-140). 앞에서 받아 둔 옛 목록으로 정하지 않는다.
  const newest = periods.data?.[0]?.start
  const [known, setKnown] = useState<string>()
  const fresh = periods.data !== undefined && (periods.isFetchedAfterMount || !periods.isStale)
  if (fresh && newest !== undefined && (known === undefined || (newest > known && period >= newest))) setKnown(newest)
  const newer = newerPeriod(known, newest, period)

  // 조건이 틀렸으면 앞에서 본 결과를 그대로 둔다.
  const badFilter = main.error && toApiError(main.error).status === 400 ? main.error : null
  const loaded = main.data && !hasNoResult(main.data) ? main.data : undefined
  const at = main.dataUpdatedAt
  const [seen, setSeen] = useState<Shown>()
  useEffect(() => {
    if (loaded) setSeen({ data: loaded, period, zone, at })
  }, [loaded, period, zone, at])
  const shown = badFilter ? seen : loaded && { data: loaded, period, zone, at }

  // 기간을 바꿔 조회했는데 앞 기간에서 고른 구역이 없으면 전체로 돌린다. 목록이나 서버의 400으로 안다(Q-147).
  const zoneGone = goneAfterPeriodChange(
    { period, id: zone },
    seen && { period: seen.period, id: seen.zone },
    draft.period === period ? zoneIds : undefined,
    rejectsField(badFilter && toApiError(badFilter), 'zone_id'),
  )
  useEffect(() => {
    if (!zoneGone) return
    const next = new URLSearchParams(params)
    next.delete('zone')
    setParams(next, { replace: true, preventScrollReset: true })
    setReset((old) => ({ ...old, zone: true }))
  }, [zoneGone])

  // 추이의 수거함도 같다. 고르지 않은 것으로 돌리면 처음 보이는 수거함(서버의 default_bin_id, Q-200)을 보인다.
  const chosenBin = params.get('bin') ?? ''
  const binIds = shown?.data.bins.map((item) => item.bin_id)
  const [binOk, setBinOk] = useState<Choice>()
  if (shown && chosenBin !== '' && binIds?.includes(chosenBin) && (binOk?.period !== shown.period || binOk.id !== chosenBin)) {
    setBinOk({ period: shown.period, id: chosenBin })
  }
  const binGone = shown !== undefined && goneAfterPeriodChange({ period: shown.period, id: chosenBin }, binOk, binIds)
  useEffect(() => {
    if (!binGone) return
    const next = new URLSearchParams(params)
    next.delete('bin')
    setParams(next, { replace: true, preventScrollReset: true })
    setReset((old) => ({ ...old, bin: true }))
  }, [binGone])

  const bin = (shown && pickBin(shown.data, chosenBin)) ?? ''
  const trend = useQuery(trendQuery(auto, shown?.period ?? '', bin))

  function refresh(byItself: boolean) {
    auto.current = byItself
    const options = { cancelRefetch: !byItself }
    void periods.refetch(options)
    void zones.refetch(options)
    // 틀린 조건을 저절로 다시 묻지 않는다.
    if (!byItself || !badFilter) void main.refetch(options)
    if (bin !== '') void trend.refetch(options)
  }
  useEveryMinute(() => refresh(true))
  const refreshNow = () => refresh(false)
  // 주소로 연 때의 “가장 최근 기간을 보여 줍니다” 알림은 사람이 새로 조회하면 지운다(재E3-6). “새로고침”은 그대로 둔다.
  const dismissFallback = useDismissPeriodFallback()

  function search() {
    dismissFallback()
    const next = new URLSearchParams(params)
    next.set('period', draft.period)
    if (draft.zone === '') next.delete('zone')
    else next.set('zone', draft.zone)
    // 뒤로 가기로 돌아왔을 때 앞의 선택이 남지 않게 한다.
    setEdited({ ...draft, applied: `${draft.period}|${draft.zone}` })
    if (next.toString() === params.toString()) refreshNow()
    else setParams(next, { preventScrollReset: true })
  }

  function chooseBin(id: string) {
    setReset((old) => ({ ...old, bin: false }))
    const next = new URLSearchParams(params)
    next.set('bin', id)
    setParams(next, { replace: true, preventScrollReset: true })
  }

  // 앞의 값을 보이고 있는데 새로고침이 실패한 것. 여러 개여도 한 번만 알린다.
  const failed = [main, trend, periods, zones].filter(
    (query) => query.error && query.data !== undefined && isServerTrouble(toApiError(query.error)),
  )

  /** 가장 새 기간으로 바꾼다. 고른 구역과 수거함은 들고 가고, 그 기간에 없으면 전체로 돌린다(Q-147). */
  function showNewer() {
    if (newer === null) return
    auto.current = false
    setReset({ zone: false, bin: false })
    const next = new URLSearchParams(params)
    next.set('period', newer)
    setParams(next, { preventScrollReset: true })
  }

  // 지금 보이는 값(본 조회)을 받은 시각. 수거 권장·차트가 보이면 제목 줄의 시각, “반영된 결과가 없습니다”면 그 답을 받은 시각.
  const shownAt = shown?.at ?? (main.data !== undefined ? main.dataUpdatedAt : undefined)

  const places = placeErrors(main, [periods, zones])
  // 전체로 돌릴 구역의 400은 칸에 보이지 않는다.
  const fieldError = zoneGone ? null : places.field

  function body() {
    if (places.main) return <LoadError error={places.main} onRetry={refreshNow} />
    if (shown) {
      if (hasNoRows(shown.data)) return <NoRows />
      // 배치(설계 5.3절): KPI 2개 → 수거 권장 5개 → 차트 2개
      return (
        <>
          <Kpis data={shown.data} period={shown.period} zone={shown.zone} canOpen={canOpenBins} />
          <Recommended data={shown.data} period={shown.period} zone={shown.zone} canOpen={canOpenBins} />
          <div className="two charts">
            <ZoneCard
              zones={shown.data.zones}
              repeatState={shown.data.repeat_state}
              period={shown.period}
              canOpen={canOpenBins}
            />
            <TrendCard
              bins={shown.data.bins}
              bin={bin}
              query={trend}
              period={shown.period}
              canOpen={canOpenBins}
              onChoose={chooseBin}
              onRetry={refreshNow}
              note={reset.bin ? MESSAGES.BIN_RESET : undefined}
            />
          </div>
        </>
      )
    }
    if (badFilter) return null
    return hasNoResult(main.data) ? <NoResult /> : <Loading />
  }

  const filterBar = (
      <FilterBar
        period={draft.period}
        zone={draft.zone}
        periods={periods.data ?? []}
        zones={zones.data && !hasNoResult(zones.data) ? zones.data.zones : []}
        error={fieldError}
        zoneNote={reset.zone ? MESSAGES.ZONE_RESET : undefined}
        onChange={(next) => {
          auto.current = false
          setReset((old) => ({ ...old, zone: false }))
          setEdited({ applied, ...next, zoneAt: next.zone === draft.zone ? draft.zoneAt : next.period })
        }}
        onSearch={search}
        onRefresh={refreshNow}
      />
  )

  // 제목 줄(설계 5.2절): 화면 이름, 기준 기간·결과를 올린 시각. 기간 설명은 값을 보일 때만.
  const caption = !places.main && shown && !hasNoRows(shown.data) ? <Caption shown={shown} /> : undefined
  return (
    <Page title={title} meta={caption} tabs={<DashboardTabs />}>
      {/* 조건 줄(설계 5.3절): 제목과 기간 정보 아래, 결과 위에 가로로 */}
      <div className="filter-row">{filterBar}</div>
      <SaveError error={fieldError} fields={['period_start', 'zone_id']} />
      {newer !== null && (
        <p className="notice" role="status">
          {MESSAGES.NEWER_RESULT}{' '}
          <button type="button" className="btn btn-small" onClick={showNewer}>
            새 결과 보기
          </button>
        </p>
      )}
      {places.list && <ShortLoadError error={places.list} onRetry={refreshNow} />}
      {failed[0] && places.canTellRefreshFailed && (
        <RefreshFailed
          error={failed[0].error}
          // 화면에 보이는 값을 받은 시각 = 제목 줄 “마지막 …”(Q-187, 화면 QA M-10)
          at={refreshFailedAt(shownAt, failed.map((query) => query.dataUpdatedAt))}
          onRetry={refreshNow}
        />
      )}
      {body()}
    </Page>
  )
}

function Caption({ shown: { data, zone, at } }: { shown: Shown }) {
  const zoneName = data.zones.find((item) => item.zone_id === zone)?.zone_name
  return (
    <p className="caption">
      기간 {data.period.start} ~ {data.period.end} (끝 시각은 빼고 셈) · 구역{' '}
      {zone === '' ? '전체' : [zoneName, zone].filter(Boolean).join(' ')} · 결과를 올린 시각 {data.uploaded_at} · 1분마다
      저절로 새로고침 (마지막 {formatKst(at)})
    </p>
  )
}
