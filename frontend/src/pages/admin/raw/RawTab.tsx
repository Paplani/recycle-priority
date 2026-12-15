import { useQuery } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { fetchRaw, type RawPage } from '../../../api/raw.ts'
import { DataTable } from '../../../components/DataTable.tsx'
import { Field, SaveError } from '../../../components/form.tsx'
import { Pager } from '../../../components/Pager.tsx'
import { QueryView } from '../../../components/states.tsx'
import {
  placeRawError,
  rawCell,
  rawEmptyMessage,
  rawFieldNames,
  rawPagePath,
  rawPath,
  rawQuery,
  readRawFilter,
  searchRawFilter,
  type RawFilter,
  type RawTabSpec,
} from '../../../lib/raw.ts'
import { useDraft } from '../../../lib/useDraft.ts'
import { useKeptOnBadFilter } from '../../bins/queries.ts'

export function rawQueryOptions(tab: RawTabSpec, filter: RawFilter) {
  const query = rawQuery(tab, filter)
  return {
    queryKey: ['raw', tab.kind, query],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchRaw(tab.kind, query, signal),
  }
}

/** 원본 파일 하나의 조회. 조건과 쪽은 주소에 있다(설계 5.2절). */
export function RawTab({ tab }: { tab: RawTabSpec }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const filter = readRawFilter(tab, params)
  const [draft, setDraft] = useDraft(filter)
  const query = useQuery(rawQueryOptions(tab, filter))
  // 조건이 틀리면(400) 칸에 보이고 앞에서 본 결과를 그대로 둔다(요구사항 6절, Q-164).
  const { badFilter, seen } = useKeptOnBadFilter(query, filter)
  const error = placeRawError(badFilter)

  function go(next: RawFilter) {
    const path = rawPath(tab, next)
    if (path === rawPath(tab, filter)) void query.refetch()
    else void navigate(path)
  }

  // 배치(설계 5.3절): 파일 탭 → 결과 위 조건 줄(기간과 헤더별 조건, 조회) → 표와 쪽 이동
  return (
    <div className="split">
      <div className="split-side">
        <RawFilterForm tab={tab} draft={draft} error={error} onChange={setDraft} onSearch={() => go(searchRawFilter(draft))} />
        <SaveError error={error} fields={rawFieldNames(tab)} />
      </div>
      <div className="split-main">
        {badFilter ? (
          seen && (
            <RawRows
              tab={tab}
              data={seen.data}
              empty={rawEmptyMessage(seen.filter)}
              to={(page) => rawPagePath(tab, seen.filter, page)}
            />
          )
        ) : (
          <QueryView query={query}>
            {(data) => (
              <RawRows tab={tab} data={data} empty={rawEmptyMessage(filter)} to={(page) => rawPagePath(tab, filter, page)} />
            )}
          </QueryView>
        )}
      </div>
    </div>
  )
}

interface RawRowsProps {
  tab: RawTabSpec
  data: RawPage
  /** 0건일 때의 문구(`rawEmptyMessage`) */
  empty: string
  to: (page: number) => string
}

/** 원본 줄. 파일의 줄 순서로 온다. 0건이면 조건 유무에 따라 Q-165·Q-163 문구. */
export function RawRows({ tab, data, empty, to }: RawRowsProps) {
  return (
    <>
      {data.items.length === 0 ? (
        <p className="state">{empty}</p>
      ) : (
        <DataTable
          label={`${tab.name} 원본 (${tab.file})`}
          columns={tab.columns}
          rows={data.items.map((row) => tab.columns.map((column) => rawCell(row[column])))}
        />
      )}
      {data.total > 0 && <Pager page={data.page} size={data.size} total={data.total} to={to} />}
    </>
  )
}

interface RawFilterFormProps {
  tab: RawTabSpec
  draft: RawFilter
  error: unknown
  onChange: (next: RawFilter) => void
  onSearch: () => void
}

/** 날짜와 헤더 조건(FR-20). 칸은 모두 글자로 받는다(Q-163). */
export function RawFilterForm({ tab, draft, error, onChange, onSearch }: RawFilterFormProps) {
  function send(event: FormEvent) {
    event.preventDefault()
    onSearch()
  }
  const setValue = (name: string) => (event: { target: { value: string } }) =>
    onChange({ ...draft, values: { ...draft.values, [name]: event.target.value } })

  return (
    <form className="side-form" onSubmit={send} noValidate>
      <div className="list-fields">
        <Field label={`${tab.dateLabel} 시작`} name="date_from" error={error}>
          {(props) => (
            <input {...props} type="date" value={draft.from} onChange={(event) => onChange({ ...draft, from: event.target.value })} />
          )}
        </Field>
        <Field label={`${tab.dateLabel} 끝 (그날 포함)`} name="date_to" error={error}>
          {(props) => (
            <input {...props} type="date" value={draft.to} onChange={(event) => onChange({ ...draft, to: event.target.value })} />
          )}
        </Field>
        {tab.fields.map((field) => (
          <Field key={field.name} label={field.label} name={field.name} error={error}>
            {(props) => (
              <input
                {...props}
                inputMode={field.numeric ? 'decimal' : undefined}
                placeholder={field.placeholder}
                spellCheck={false}
                autoComplete="off"
                value={draft.values[field.name] ?? ''}
                onChange={setValue(field.name)}
              />
            )}
          </Field>
        ))}
      </div>
      <div className="buttons">
        <button className="btn">조회</button>
      </div>
    </form>
  )
}
