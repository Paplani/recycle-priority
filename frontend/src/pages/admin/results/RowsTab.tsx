import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { toApiError } from '../../../api/errors.ts'
import { fetchRows, type ResultKind, type RowPage } from '../../../api/results.ts'
import { DataTable } from '../../../components/DataTable.tsx'
import { Field, SaveError } from '../../../components/form.tsx'
import { Pager } from '../../../components/Pager.tsx'
import { NoResult, NoRows, QueryView, ShortLoadError } from '../../../components/states.tsx'
import { fixedPage, pageBeyond, useFixedAddress } from '../../../lib/paging.ts'
import { cellText, RESULT_COLUMNS } from '../../../lib/results.ts'
import { useCurrentResults } from './useCurrentResults.ts'
import { RESULTS_KEY } from './useResultBundle.ts'

const FIELDS = ['period_start', 'zone_id', 'bin_id']

/** 반영된 줄. 조건은 주소에 남긴다. */
export function RowsTab({ kind }: { kind: ResultKind }) {
  const [params, setParams] = useSearchParams()
  const { pathname } = useLocation()
  const filters = {
    period_start: params.get('period') ?? '',
    zone_id: params.get('zone') ?? '',
    bin_id: params.get('bin') ?? '',
    // 주소의 쪽 번호가 틀리면 1쪽(빈 글자), 너무 크면 마지막 쪽으로(문구 없음, 2026-12-09 Q-206. 목록과 같은 lib/paging.ts)
    page: fixedPage(params.get('page') ?? ''),
  }
  const query = useQuery({
    queryKey: [...RESULTS_KEY, 'rows', kind, filters],
    queryFn: ({ signal }) => fetchRows(kind, filters, signal),
  })
  // 조건이 틀리면 앞에서 본 결과를 그대로 둔다.
  const [shown, setShown] = useState<{ data: RowPage; search: string }>()
  useEffect(() => {
    if (query.data) setShown({ data: query.data, search: params.toString() })
  }, [query.data, params])

  const badFilter = query.error && toApiError(query.error).status === 400 ? query.error : null

  const beyond = query.data ? pageBeyond(filters.page, query.data) : null
  const fixed = new URLSearchParams(params)
  const page = beyond !== null ? String(beyond) : filters.page
  if (page === '' || page === '1') fixed.delete('page')
  else fixed.set('page', page)
  useFixedAddress(`${pathname}?${params}`, `${pathname}?${fixed}`)

  function pathTo(search: string) {
    return (page: number) => {
      const next = new URLSearchParams(search)
      next.set('page', String(page))
      return `?${next}`
    }
  }

  function submit(next: { period: string; zone: string; bin: string }) {
    const changed = new URLSearchParams(params)
    changed.delete('page')
    for (const [key, value] of Object.entries(next)) {
      if (value === '') changed.delete(key)
      else changed.set(key, value)
    }
    if (changed.toString() === params.toString()) void query.refetch()
    else setParams(changed)
  }

  const filtered = filters.period_start !== '' || filters.zone_id !== '' || filters.bin_id !== ''
  const view = (data: RowPage, search: string) => <Rows kind={kind} data={data} filtered={filtered} to={pathTo(search)} />

  return (
    <>
      <FilterForm
        key={`${filters.period_start}|${filters.zone_id}|${filters.bin_id}`}
        period={filters.period_start}
        zone={filters.zone_id}
        bin={filters.bin_id}
        error={badFilter}
        onSubmit={submit}
      />
      {badFilter ? (
        <>
          <SaveError error={badFilter} fields={FIELDS} />
          {shown && view(shown.data, shown.search)}
        </>
      ) : (
        <QueryView query={query}>{(data) => view(data, params.toString())}</QueryView>
      )}
    </>
  )
}

interface RowsProps {
  kind: ResultKind
  data: RowPage
  filtered: boolean
  to: (page: number) => string
}

function Rows({ kind, data, filtered, to }: RowsProps) {
  const columns = RESULT_COLUMNS[kind]
  if (data.total === 0 && !filtered) return <NoResult />
  return (
    <>
      {data.items.length === 0 ? (
        <NoRows />
      ) : (
        <DataTable
          label={kind}
          columns={columns}
          rows={data.items.map((row) => columns.map((column) => cellText(column, row[column])))}
        />
      )}
      {data.total > 0 && <Pager page={data.page} size={data.size} total={data.total} to={to} />}
    </>
  )
}

interface FilterFormProps {
  period: string
  zone: string
  bin: string
  error: unknown
  onSubmit: (next: { period: string; zone: string; bin: string }) => void
}

function FilterForm({ error, onSubmit, ...given }: FilterFormProps) {
  const [period, setPeriod] = useState(given.period)
  const [zone, setZone] = useState(given.zone)
  const [bin, setBin] = useState(given.bin)
  const current = useCurrentResults()
  const periods = current.data?.items.map((item) => item.period) ?? []
  // 주소에 적힌 기간이 목록에 없어도 그대로 보인다.
  const unlisted = given.period !== '' && !periods.some((item) => item.start === given.period)

  function send(event: FormEvent) {
    event.preventDefault()
    onSubmit({ period, zone: zone.trim(), bin: bin.trim() })
  }

  return (
    <>
      {/* 다른 목록 화면처럼 흰 패널에 조건 칸, 그 아래 줄에 “조회”(화면 QA M-29) */}
      <form className="card list-form rows-form" onSubmit={send} noValidate>
        <div className="list-fields">
          <Field label="기간" name="period_start" error={error}>
            {(props) => (
              <select {...props} value={period} onChange={(event) => setPeriod(event.target.value)}>
                <option value="">전체</option>
                {unlisted && <option value={given.period}>{given.period}</option>}
                {periods.map((item) => (
                  <option key={item.start} value={item.start}>
                    {item.start} ~ {item.end}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="구역 ID" name="zone_id" error={error}>
            {(props) => (
              <input
                {...props}
                placeholder="예: PZ001"
                spellCheck={false}
                value={zone}
                onChange={(event) => setZone(event.target.value)}
              />
            )}
          </Field>
          <Field label="수거함 ID" name="bin_id" error={error}>
            {(props) => (
              <input
                {...props}
                placeholder="예: B001"
                spellCheck={false}
                value={bin}
                onChange={(event) => setBin(event.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="buttons">
          <button className="btn">조회</button>
        </div>
      </form>
      {current.error && <ShortLoadError error={current.error} onRetry={() => void current.refetch()} />}
    </>
  )
}
