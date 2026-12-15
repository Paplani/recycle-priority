import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import type { BinDetail } from '../../api/bins.ts'
import type { TrendData } from '../../api/dashboard.ts'
import { BackToList } from '../../components/BackToList.tsx'
import { MARK_OF_STATE } from '../../components/BinTable.tsx'
import { BinType } from '../../components/BinType.tsx'
import { Page } from '../../components/Page.tsx'
import { hasNoResult, QueryView } from '../../components/states.tsx'
import { StatusMark } from '../../components/StatusMark.tsx'
import { binsPath, daysAgoText, overByText, percentText, thresholdText, zonePath } from '../../lib/dashboard.ts'
import { shownData } from '../../lib/refresh.ts'
import { Trend } from '../dashboard/TrendCard.tsx'
import { binQueryOptions } from './queries.ts'
import { RequestCard } from './RequestCard.tsx'

/** 수거함 상세 (설계 5.3절). 아래에 점검 요청(사용자만) */
export function BinDetailView({ id, period }: { id: string; period: string }) {
  const query = useQuery(binQueryOptions(id, period))
  const listPath = binsPath(period, '')
  const shown = shownData(query)
  return (
    <Page title="수거함 상세" meta={shown && !hasNoResult(shown) ? <PeriodCaption data={shown as BinDetail} /> : undefined}>
      <QueryView query={query} listPath={listPath}>
        {(data) => <Detail data={data as BinDetail} listPath={listPath} />}
      </QueryView>
    </Page>
  )
}

/** 제목 줄의 기준 기간과 결과를 올린 시각(설계 5.2절 “제목 줄”, 화면 QA M-20). 구역 상세도 쓴다. */
export function PeriodCaption({ data }: { data: { period: { start: string; end: string }; uploaded_at: string } }) {
  return (
    <p className="caption">
      기간 {data.period.start} ~ {data.period.end} (끝 시각은 빼고 셈) · 결과를 올린 시각 {data.uploaded_at}
    </p>
  )
}

function Detail({ data, listPath }: { data: BinDetail; listPath: string }) {
  const daysAgo = daysAgoText(data.days_ago)
  const trend: TrendData = { ...data, bin: { bin_id: data.bin_id, bin_name: data.bin_name } }
  return (
    <>
      <div className="page-tools">
        <BackToList to={listPath} />
      </div>
      {/* 배치(설계 5.3절): 왼쪽(약 65%) 상태 요약·시간대 추이·센서 상태, 오른쪽(약 35%) 점검 요청 칸(사용자만)과 내 요청 */}
      <div className="detail-split">
        <div className="detail-main">
          <section className="card">
            <h2>
              {data.bin_id} {data.bin_name}
            </h2>
            <dl className="facts facts-detail">
              <dt>센서 상태</dt>
              <dd>
                <StatusMark status={MARK_OF_STATE[data.state]} />
              </dd>
              <dt>수거 순서</dt>
              <dd>{data.rank}</dd>
              <dt>구역</dt>
              <dd>
                <Link to={zonePath(data.period.start, data.zone_id)}>
                  {data.zone_name} {data.zone_id}
                </Link>
              </dd>
              <dt>유형</dt>
              <dd>
                <BinType type={data.bin_type} />
              </dd>
              <dt>적재율</dt>
              <dd>{percentText(data.fill_pct)}</dd>
              <dt>경보 기준</dt>
              <dd>{thresholdText(data.threshold_pct)}</dd>
              <dt>넘은 폭(%p)</dt>
              <dd>{overByText(data.over_by)}</dd>
              <dt>측정 시각</dt>
              <dd>
                {data.measured_at ?? '–'}
                {daysAgo && <span className="cell-sub">{daysAgo}</span>}
              </dd>
              <dt>최근 수거 시각</dt>
              <dd>{data.last_collected_at ?? '–'}</dd>
            </dl>
          </section>
          <section className="card">
            <h2>시간대별 평균 적재율</h2>
            <Trend data={trend} period={data.period.start} canOpen={false} />
          </section>
        </div>
        <div className="detail-side">
          {/* 점검 요청은 사용자만 한다(설계 5.3절). 관리자에게는 이 칸을 보이지 않는다. */}
          <RequestCard data={data} />
        </div>
      </div>
    </>
  )
}
