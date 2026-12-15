import type { FormEvent } from 'react'
import type { AppliedPeriod, ZoneName } from '../../api/dashboard.ts'
import { Field } from '../../components/form.tsx'
import {
  BIN_TYPES,
  ORDER_OPTIONS,
  quickPressed,
  SORT_OPTIONS,
  STATE_OPTIONS,
  zoneFieldMinWidth,
  zoneLabel,
  type ListFilter,
} from '../../lib/bins.ts'

interface ListFormProps {
  draft: ListFilter
  /** 조회해서 걸린 조건(주소의 값). “수거 권장”·“미확인” 단추의 켜짐은 이것으로 본다(Q-195). */
  applied: ListFilter
  periods: AppliedPeriod[]
  zones: ZoneName[]
  /** 구역 선택지를 받지 못함. 다시 시도로 받을 때까지 구역 칸을 쓸 수 없게 둔다(오류점검 R-6). */
  zonesOff?: boolean
  error: unknown
  onChange: (next: ListFilter) => void
  onSearch: () => void
  onQuick: (state: 'OVER' | 'UNKNOWN') => void
}

/** 주소에 적힌 값이 고르는 목록에 없어도 그대로 보인다. 서버가 틀렸다고 알린다. */
function Unlisted({ value, listed }: { value: string; listed: string[] }) {
  return value !== '' && !listed.includes(value) ? <option value={value}>{value}</option> : null
}

/** “수거 권장”·“미확인”, 검색, 기간, 구역·유형·상태, 정렬·순서, 조회 (설계 5.3절 목록의 결과 위 조건 줄) */
export function ListForm({ draft, applied, periods, zones, zonesOff = false, error, onChange, onSearch, onQuick }: ListFormProps) {
  const set = (name: keyof ListFilter) => (event: { target: { value: string } }) =>
    onChange({ ...draft, [name]: event.target.value })

  function send(event: FormEvent) {
    event.preventDefault()
    onSearch()
  }

  // 결과 위 조건 줄 두 단(설계 5.3절 목록): “수거 권장”·“미확인”과 검색 / 시작 시각·구역·유형·상태·정렬·순서, 조회.
  // 너비가 모자라면 칸이 다음 줄로 내려간다.
  return (
    <form id={LIST_FORM_ID} className="side-form filter-lines" onSubmit={send} noValidate>
      <div className="filter-line">
        {/* 걸린 상태 조건이 그것이면 켜진 표시(고른 알약: 검은 바탕 흰 글자, aria-pressed. Q-195) */}
        <div className="buttons quick">
          <button type="button" className="btn" aria-pressed={quickPressed(applied, 'OVER')} onClick={() => onQuick('OVER')}>
            <span aria-hidden="true" className="over-text">▲</span> 수거 권장
          </button>
          <button type="button" className="btn" aria-pressed={quickPressed(applied, 'UNKNOWN')} onClick={() => onQuick('UNKNOWN')}>
            <span aria-hidden="true">?</span> 미확인
          </button>
        </div>
        <div className="field-grow">
          <Field label="검색 (수거함 ID나 이름, 일부만 써도 됨)" name="q" error={error}>
            {(props) => <input {...props} type="search" value={draft.q} onChange={set('q')} />}
          </Field>
        </div>
      </div>
      <div className="filter-line">
        {/* 고른 시각(“2026-11-30 00:00:00”)이 끝까지 보이는 너비를 지킨다(실제 앱 점검 낮음 L-2) */}
        <Field label="시작 시각 (한국시간)" name="period_start" error={error} className="field-period">
          {(props) => (
            <select {...props} value={draft.period} onChange={set('period')}>
              <Unlisted value={draft.period} listed={periods.map((item) => item.start)} />
              {periods.map((item) => (
                <option key={item.start} value={item.start}>
                  {item.start}
                </option>
              ))}
            </select>
          )}
        </Field>
        {/* 고른 “이름 ID”가 다 보이는 최소 너비(사용자 입장 QA P-32) */}
        <Field label="구역" name="zone_id" error={error} className="field-zone" style={{ minWidth: zoneFieldMinWidth(zoneLabel(draft.zone, zones)) }}>
          {(props) => (
            <select {...props} value={draft.zone} onChange={set('zone')} disabled={zonesOff}>
              <option value="">전체</option>
              <Unlisted value={draft.zone} listed={zones.map((item) => item.zone_id)} />
              {zones.map((item) => (
                <option key={item.zone_id} value={item.zone_id}>
                  {item.zone_name} {item.zone_id}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="유형" name="bin_type" error={error}>
          {(props) => (
            <select {...props} value={draft.type} onChange={set('type')}>
              <option value="">전체</option>
              <Unlisted value={draft.type} listed={BIN_TYPES} />
              {BIN_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="상태" name="state" error={error}>
          {(props) => (
            <select {...props} value={draft.state} onChange={set('state')}>
              <option value="">전체</option>
              <Unlisted value={draft.state} listed={STATE_OPTIONS.map((item) => item.value)} />
              {STATE_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <SortFields draft={draft} error={error} onChange={onChange} />
        <div className="buttons filter-actions">
          <button className="btn">조회</button>
        </div>
      </div>
    </form>
  )
}

/** 조건 줄의 form id. 정렬 칸도 이 form에 들어 “조회”로 함께 보낸다. */
export const LIST_FORM_ID = 'bin-list-form'

interface SortFieldsProps {
  draft: ListFilter
  error: unknown
  onChange: (next: ListFilter) => void
}

/** 정렬과 순서. 조건 줄 안에 있고(설계 5.3절 목록), 고른 뒤 “조회”를 눌러야 바뀌는 것은 그대로다. */
function SortFields({ draft, error, onChange }: SortFieldsProps) {
  const set = (name: keyof ListFilter) => (event: { target: { value: string } }) =>
    onChange({ ...draft, [name]: event.target.value })
  return (
    <>
      <Field label="정렬" name="sort" error={error}>
        {(props) => (
          <select {...props} form={LIST_FORM_ID} value={draft.sort || 'priority'} onChange={set('sort')}>
            <Unlisted value={draft.sort} listed={SORT_OPTIONS.map((item) => item.value)} />
            {SORT_OPTIONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="순서" name="order" error={error}>
        {(props) => (
          <select {...props} form={LIST_FORM_ID} value={draft.order || 'asc'} onChange={set('order')}>
            <Unlisted value={draft.order} listed={ORDER_OPTIONS.map((item) => item.value)} />
            {ORDER_OPTIONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        )}
      </Field>
    </>
  )
}
