import type { FormEvent } from 'react'
import type { AppliedPeriod, ZoneName } from '../../api/dashboard.ts'
import { Field } from '../../components/form.tsx'

interface FilterBarProps {
  period: string
  zone: string
  periods: AppliedPeriod[]
  zones: ZoneName[]
  error: unknown
  /** 기간을 바꿔 구역을 전체로 돌렸다는 알림(Q-147). 구역 칸 옆에 보인다. */
  zoneNote?: string
  onChange: (next: { period: string; zone: string }) => void
  onSearch: () => void
  onRefresh: () => void
}

export function FilterBar({ period, zone, periods, zones, error, zoneNote, onChange, onSearch, onRefresh }: FilterBarProps) {
  // 주소에 적힌 것이 목록에 없어도 그대로 보인다.
  const periodListed = periods.some((item) => item.start === period)
  const zoneListed = zone === '' || zones.some((item) => item.zone_id === zone)

  function send(event: FormEvent) {
    event.preventDefault()
    onSearch()
  }

  return (
    <form className="filter-bar" onSubmit={send} noValidate>
      <Field label="시작 시각 (한국시간)" name="period_start" error={error}>
        {(props) => (
          <select {...props} value={period} onChange={(event) => onChange({ period: event.target.value, zone })}>
            {!periodListed && <option value={period}>{period}</option>}
            {periods.map((item) => (
              <option key={item.start} value={item.start}>
                {item.start}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="구역" name="zone_id" error={error} hint={zoneNote}>
        {(props) => (
          <select {...props} value={zone} onChange={(event) => onChange({ period, zone: event.target.value })}>
            <option value="">전체</option>
            {!zoneListed && <option value={zone}>{zone}</option>}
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
        <button type="button" className="btn" onClick={onRefresh}>
          새로고침
        </button>
      </div>
    </form>
  )
}
