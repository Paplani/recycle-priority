import { useQuery } from '@tanstack/react-query'
import { useRef, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import type { CompareData, CompareSide } from '../../api/bins.ts'
import type { AppliedPeriod, NoResultAnswer, ZoneName } from '../../api/dashboard.ts'
import { Field, SaveError } from '../../components/form.tsx'
import { useDismissPeriodFallback } from '../../components/PeriodNotice.tsx'
import { hasNoResult, LoadError, Loading, NoResult, NoResultYet, OptionsLoadError, QueryView } from '../../components/states.tsx'
import {
  comparePath,
  compareCountText,
  compareSideText,
  compareValueText,
  defaultCompare,
  diffBlockedText,
  diffText,
  diffWord,
  keepsCompareResult,
  readCompareFilter,
  type CompareFilter,
} from '../../lib/bins.ts'
import { failedOptionsOf, zonesUnavailable } from '../../lib/options.ts'
import { periodRoute, type PeriodFallbackState } from '../../lib/periodGate.ts'
import { useDraft } from '../../lib/useDraft.ts'
import { periodsQuery, zonesQuery } from '../dashboard/queries.ts'
import { compareQueryOptions, useKeptOnBadFilter } from './queries.ts'

const FIELDS = ['period_start', 'compare_start', 'zone_id']

/** 기간 비교 (설계 5.3절, FR-11). 조건은 주소에 있다. */
export function CompareView() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const filter = readCompareFilter(params)
  const [draft, setDraft] = useDraft(filter)
  const manual = useRef(false)

  const periods = useQuery(periodsQuery(manual))
  const zones = useQuery(zonesQuery(manual, draft.period))
  const result = useQuery(compareQueryOptions(filter))
  const { badFilter, seen } = useKeptOnBadFilter(result, filter)
  // 주소로 연 때의 “가장 최근 기간을 보여 줍니다” 알림은 사람이 새로 조회하면 지운다(재E3-6).
  const dismissFallback = useDismissPeriodFallback()

  // 기간을 고르지 않았으면 가장 최근 기간과 그 앞 기간을 넣는다. 앞에서 받아 둔 목록은 옛것일 수 있어 새로 받은 것만 쓴다.
  if (filter.period === '' || filter.compare === '') {
    if (!periods.isFetchedAfterMount) return <Loading />
    if (periods.error) return <LoadError error={periods.error} onRetry={() => void periods.refetch()} />
    const starts = (periods.data ?? []).map((item) => item.start)
    // 반영된 결과가 하나도 없음(Q-206): 문구 뒤에 안내와 “새로고침”
    if (starts.length === 0) return <NoResultYet onRefresh={() => void periods.refetch()} />
    const period = filter.period || starts[0]!
    const compare = filter.compare || defaultCompare(starts, period)
    if (compare !== '' || filter.period === '') {
      return <Navigate to={comparePath({ ...filter, period, compare })} replace />
    }
  }

  // 고른 기간이 반영되지 않은 기간이면 가장 새 반영 기간으로 열고 알린다(2026-12-09 Q-205). 비교 기간은 그대로 둔다(Q-186).
  const route =
    filter.period === '' || filter.compare === ''
      ? 'view'
      : periodRoute(filter.period, {
          data: periods.data,
          error: periods.error,
          isFetching: periods.isFetching,
          fresh: periods.isFetchedAfterMount || !periods.isStale,
        })
  if (route === 'wait') return <Loading />
  if (route === 'first') {
    const latest = periods.data?.[0]?.start
    if (latest === undefined) return <NoResultYet onRefresh={() => void periods.refetch()} />
    const state: PeriodFallbackState = { periodFallback: true }
    return <Navigate to={comparePath({ ...filter, period: latest })} replace state={state} />
  }

  function search(event: FormEvent) {
    event.preventDefault()
    dismissFallback()
    const path = comparePath(draft)
    if (path === comparePath(filter)) void result.refetch()
    else void navigate(path)
  }

  const zoneList = zones.data && !hasNoResult(zones.data) ? zones.data.zones : []
  // 주소에 두 기간이 있으면 위의 기간 조회 오류를 건너뛴다. 선택지만 불러오지 못한 것을 조건 칸 위에 알린다(Q-180).
  const optionErrors = failedOptionsOf({ periods, zones })

  // 배치(설계 5.3절): 결과 위 조건 줄(고른 기간, 비교 기간, 구역, 조회) → 결과
  return (
    <div className="split">
      <div className="split-side">
        {optionErrors.length > 0 && (
          <OptionsLoadError
            failed={optionErrors}
            onRetry={() => optionErrors.forEach((item) => void item.query.refetch())}
          />
        )}
        <CompareForm
          draft={draft}
          periods={periods.data ?? []}
          zones={zoneList}
          zonesOff={zonesUnavailable(zones)}
          error={badFilter}
          onChange={setDraft}
          onSearch={search}
        />
        <SaveError error={badFilter} fields={FIELDS} />
      </div>
      <div className="split-main">
        {filter.compare === '' ? null : badFilter ? (
          seen && keepsCompareResult(badFilter) && <Result data={seen.data} filter={seen.filter} />
        ) : (
          <QueryView query={result}>{(data) => <Result data={data} filter={filter} />}</QueryView>
        )}
      </div>
    </div>
  )
}

interface CompareFormProps {
  draft: CompareFilter
  periods: AppliedPeriod[]
  zones: ZoneName[]
  error: unknown
  /** 구역 선택지를 받지 못함. 다시 시도로 받을 때까지 구역 칸을 쓸 수 없게 둔다(오류점검 R-6). */
  zonesOff: boolean
  onChange: (next: CompareFilter) => void
  onSearch: (event: FormEvent) => void
}

function PeriodOptions({ value, periods }: { value: string; periods: AppliedPeriod[] }) {
  return (
    <>
      {value === '' && <option value="">–</option>}
      {value !== '' && !periods.some((item) => item.start === value) && <option value={value}>{value}</option>}
      {periods.map((item) => (
        <option key={item.start} value={item.start}>
          {item.start}
        </option>
      ))}
    </>
  )
}

function CompareForm({ draft, periods, zones, zonesOff, error, onChange, onSearch }: CompareFormProps) {
  const zoneListed = draft.zone === '' || zones.some((item) => item.zone_id === draft.zone)
  return (
    <form className="side-form" onSubmit={onSearch} noValidate>
      <Field label="고른 기간 시작 시각 (한국시간)" name="period_start" error={error}>
        {(props) => (
          <select {...props} value={draft.period} onChange={(event) => onChange({ ...draft, period: event.target.value })}>
            <PeriodOptions value={draft.period} periods={periods} />
          </select>
        )}
      </Field>
      <Field label="비교 기간 시작 시각 (한국시간)" name="compare_start" error={error}>
        {(props) => (
          <select {...props} value={draft.compare} onChange={(event) => onChange({ ...draft, compare: event.target.value })}>
            <PeriodOptions value={draft.compare} periods={periods} />
          </select>
        )}
      </Field>
      <Field label="구역" name="zone_id" error={error}>
        {(props) => (
          <select {...props} value={draft.zone} onChange={(event) => onChange({ ...draft, zone: event.target.value })} disabled={zonesOff}>
            <option value="">전체</option>
            {!zoneListed && <option value={draft.zone}>{draft.zone}</option>}
            {zones.map((item) => (
              <option key={item.zone_id} value={item.zone_id}>
                {item.zone_name} {item.zone_id}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="buttons">
        <button className="btn">조회</button>
      </div>
    </form>
  )
}

function Result({ data, filter }: { data: CompareData | NoResultAnswer; filter: CompareFilter }) {
  if (hasNoResult(data)) return <NoResult />
  const { zone, base, compare, diff } = data
  // 두 기간 옆에 각 기간과 결과를 올린 시각을 보인다(설계 5.3절, 원문 432행). 데이터 없음이어도 보이고(Q-186),
  // 비교 기간 결과가 아예 없을 때만 비교 쪽은 고른 시작 시각만 보인다.
  const baseText = compareSideText(base, filter.period)
  const compareText = compareSideText(compare, filter.compare)
  // 한쪽이나 두 쪽의 유효 관측이 0이면 차이 대신 “비교할 수 없습니다(…)”(Q-222). 데이터 없음이 앞선다.
  const blocked = diffBlockedText(base, compare)
  return (
    <section className="card">
      <h2>기간 내 초과 건수</h2>
      <p className="sub">
        구역 {zone === null ? '전체' : `${zone.zone_name} ${zone.zone_id}`} · 잰 횟수로 셈. 수거함 수(개)와 다른 숫자
      </p>
      <dl className="facts compare">
        <dt>
          고른 기간
          <span className="cell-sub">{baseText.period}</span>
          <span className="cell-sub">{baseText.uploaded}</span>
        </dt>
        <CompareValue side={base} which="base" />
        <dt>
          비교 기간
          <span className="cell-sub">{compareText.period}</span>
          {compareText.uploaded !== null && <span className="cell-sub">{compareText.uploaded}</span>}
        </dt>
        <CompareValue side={compare} which="compare" />
        <dt>차이 (고른 기간 − 비교 기간)</dt>
        <dd className="compare-value">
          {blocked !== null ? (
            blocked
          ) : (
            <>
              <strong>{diffText(diff?.over_count ?? null)}</strong>
              {diff !== null && <span className="compare-count"> {diffWord(diff.over_count)}</span>}
            </>
          )}
        </dd>
      </dl>
    </section>
  )
}

/** 값 칸: 초과 건수와 유효 관측 건수(Q-196). 데이터 없음이면 그 문구만. */
function CompareValue({ side, which }: { side: CompareSide | null; which: 'base' | 'compare' }) {
  const count = compareCountText(side)
  return (
    <dd className="compare-value">
      {compareValueText(side, which)}
      {count !== null && <span className="compare-count"> · {count}</span>}
    </dd>
  )
}
