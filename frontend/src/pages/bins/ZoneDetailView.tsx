import { useQuery } from '@tanstack/react-query'
import type { ZoneDetail } from '../../api/bins.ts'
import { BackToList } from '../../components/BackToList.tsx'
import { BinTable } from '../../components/BinTable.tsx'
import { Page } from '../../components/Page.tsx'
import { RepeatOverTag } from '../../components/RepeatOverTag.tsx'
import { hasNoResult, NoRows, QueryView } from '../../components/states.tsx'
import { rateWithParts, zoneTitle } from '../../lib/bins.ts'
import { binsPath, repeatReason, repeatUnknownText } from '../../lib/dashboard.ts'
import { shownData } from '../../lib/refresh.ts'
import { useKeepScroll } from '../../lib/useKeepScroll.ts'
import { PeriodCaption } from './BinDetailView.tsx'
import { zoneQueryOptions } from './queries.ts'

/** 구역 상세. `all`이면 전체 구역 (설계 5.3절) */
export function ZoneDetailView({ id, period }: { id: string; period: string }) {
  const query = useQuery(zoneQueryOptions(id, period))
  useKeepScroll(query.data !== undefined || query.error !== null)
  const listPath = binsPath(period, id === 'all' ? '' : id)
  const shown = shownData(query)
  return (
    <Page title="구역 상세" meta={shown && !hasNoResult(shown) ? <PeriodCaption data={shown as ZoneDetail} /> : undefined}>
      <QueryView query={query} listPath={listPath}>
        {(data) => <Detail data={data as ZoneDetail} id={id} listPath={listPath} />}
      </QueryView>
    </Page>
  )
}

function Detail({ data, id, listPath }: { data: ZoneDetail; id: string; listPath: string }) {
  const all = id === 'all'
  // 전체 구역은 repeat가 null이라 둘 다 없다(반복 초과는 구역마다 판정, Q-288).
  const reason = repeatReason(data.repeat)
  const unknown = repeatUnknownText(data.repeat)
  return (
    <>
      <div className="page-tools">
        <BackToList to={listPath} />
      </div>
      {/* 배치(설계 5.3절): 구역·기간 머리 → 유효 관측·초과 건수·초과 비율 세 칸 → 수거함 표(화면 QA M-11) */}
      <section className="card">
        <div className="zone-head">
          <h2>{zoneTitle(id, data.zone_name)}</h2>
          {reason !== null && (
            <p className="repeat-reason">
              <RepeatOverTag /> {reason}
            </p>
          )}
          {unknown !== null && <p className="sub">{unknown}</p>}
        </div>
        <dl className="facts facts-three">
          <div>
            <dt>유효 관측</dt>
            <dd>{data.measurement_count}건</dd>
          </div>
          <div>
            <dt>초과 건수</dt>
            <dd>{data.over_count}건</dd>
          </div>
          <div>
            <dt>초과 비율</dt>
            <dd>{rateWithParts(data.over_count, data.measurement_count, data.over_rate)}</dd>
          </div>
        </dl>
        <p className="sub">잰 횟수로 셈. 수거함 수(개)와 다른 숫자</p>
      </section>
      <section className="card">
        <h2>
          {all ? '전체 수거함' : '이 구역의 수거함'} ({data.bins.length}개)
        </h2>
        {data.bins.length === 0 ? (
          <NoRows />
        ) : (
          <BinTable
            label={all ? '전체 수거함' : '이 구역의 수거함'}
            rows={data.bins}
            period={data.period.start}
            canOpen
            showZone={all}
            fromList
          />
        )}
      </section>
    </>
  )
}
