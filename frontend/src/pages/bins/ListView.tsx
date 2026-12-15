import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { downloadBins, type BinList } from '../../api/bins.ts'
import type { BinRow, NoResultAnswer, ZoneName } from '../../api/dashboard.ts'
import { useCan, useMenuName } from '../../auth/session.ts'
import { BinTable } from '../../components/BinTable.tsx'
import { CsvDownload, useCsvDownload } from '../../components/CsvDownload.tsx'
import { SaveError } from '../../components/form.tsx'
import { Page } from '../../components/Page.tsx'
import { Pager } from '../../components/Pager.tsx'
import { useDismissPeriodFallback } from '../../components/PeriodNotice.tsx'
import { hasNoResult, NoResult, NoRows, OptionsLoadError, QueryView } from '../../components/states.tsx'
import {
  fixListFilter,
  listExportQuery,
  listPath,
  nowConditionText,
  pagePath,
  PRIORITY_RULE,
  quickFilter,
  readListFilter,
  searchFilter,
  sortsByPriority,
  type ListFilter,
} from '../../lib/bins.ts'
import { oldPeriodText } from '../../lib/csvDownload.ts'
import { failedOptionsOf, zonesUnavailable } from '../../lib/options.ts'
import { formatKstTime } from '../../lib/format.ts'
import { pageBeyond, useFixedAddress } from '../../lib/paging.ts'
import { shownData } from '../../lib/refresh.ts'
import { canAddRow, queueAddState, type QueueAddState } from '../../lib/queue.ts'
import { useDraft } from '../../lib/useDraft.ts'
import { useKeepScroll } from '../../lib/useKeepScroll.ts'
import { periodsQuery, zonesQuery } from '../dashboard/queries.ts'
import { ListForm } from './ListForm.tsx'
import { Presets } from './Presets.tsx'
import { QueueAdd } from './QueueAdd.tsx'
import { listQueryOptions, useKeptOnBadFilter } from './queries.ts'

const FIELDS = ['q', 'period_start', 'zone_id', 'bin_type', 'state', 'sort', 'order']

/** 한 열 화면(설계 5.2절의 600px 띠). 여기서 조회하면 결과 맨 위로 굴린다(Q-195). */
const NARROW = '(max-width: 600px)'
/** 결과 맨 위의 “지금 조건” 줄. 결과 위에 건수 줄이 없어 이 줄을 결과의 시작으로 쓴다. */
const NOW_ID = 'bin-list-now'

/**
 * 위에 붙은 띠 바로 아래(8px 띄움)로 굴린다. 띄울 높이는 styles.css의 `scroll-padding-top`(띠 높이 + 8px)이다.
 * 860px 이하에서도 첫 줄(로고·로그아웃·☰)은 위에 붙으므로 그 아래로 온다(Q-197·Q-198).
 */
function scrollBelowTopbar(target: Element): void {
  target.scrollIntoView({ block: 'start' })
}

/**
 * 조회가 실패했을 때 보이는 실패 문구(role="alert"). 결과 칸의 문구(불러오지 못함·새로고침 실패)를 먼저,
 * 없으면 조건 칸 아래 문구(틀린 조건, 앞 결과는 남김)를 찾는다. 둘 다 없으면 null.
 */
function failureMessage(main: HTMLElement | null): Element | null {
  return main?.querySelector('[role="alert"]') ?? document.querySelector('.split-list .split-side [role="alert"]')
}

/** 목록 (설계 5.3절). 조건은 주소에 있다. */
export function ListView() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('BINS', '목록')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  // 주소의 쪽 번호·정렬이 틀리면 1쪽·기본 정렬로 묻고 주소도 고친다(문구 없음, Q-206)
  const asked = readListFilter(params)
  const filter = fixListFilter(asked)
  const [draft, setDraft] = useDraft(filter)
  // 이 화면은 저절로 새로고침하지 않는다.
  const manual = useRef(false)

  const periods = useQuery({ ...periodsQuery(manual), staleTime: 10_000 })
  const zones = useQuery(zonesQuery(manual, draft.period))
  const list = useQuery(listQueryOptions(filter))
  const { badFilter, seen } = useKeptOnBadFilter(list, filter)
  // 주소로 연 때의 “가장 최근 기간을 보여 줍니다” 알림은 사람이 새로 조회하면 지운다(재E3-6).
  const dismissFallback = useDismissPeriodFallback()
  useKeepScroll(list.data !== undefined || list.error !== null)
  // 마지막 쪽보다 큰 쪽이면 마지막 쪽으로 연다(문구 없음, Q-206)
  const beyond = list.data && !hasNoResult(list.data) ? pageBeyond(filter.page, list.data) : null
  useFixedAddress(listPath(asked), beyond !== null ? pagePath(filter, beyond) : listPath(filter))
  // 대기 목록에 담기(설계 5.3절). 권한이 있는 관리자에게 “수거 권장” 목록에서만.
  const canQueue = useCan('QUEUE')('CREATE')
  const latest = periods.data?.[0]?.start
  const addState = queueAddState({ canCreate: canQueue, state: filter.state, period: filter.period, latest })
  const [adding, setAdding] = useState<BinRow>()
  // 기간·구역 선택지만 불러오지 못했으면 조건 칸 위에 알린다. 빈 선택지로 보이지 않는다(Q-180).
  const optionErrors = failedOptionsOf({ periods, zones })
  const zoneNames = zones.data && !hasNoResult(zones.data) ? zones.data.zones : []

  // 600px 이하에서 조회(“조회”·“수거 권장”·“미확인”)하면 맨 위로 가지 않고, 결과를 받은 뒤 결과 맨 위로 굴린다(Q-195).
  // 조건이 그대로여서 다시 받기만 할 때도 같다(사용자 입장 QA 2차 질문). 600px 넘는 화면은 굴리지 않는다.
  const toResult = useRef(false)
  const main = useRef<HTMLDivElement>(null)

  function go(next: ListFilter) {
    dismissFallback()
    const path = listPath(next)
    const narrow = window.matchMedia(NARROW).matches
    toResult.current = narrow
    if (path === listPath(filter)) {
      void list.refetch()
      return
    }
    void navigate(path, narrow ? { preventScrollReset: true } : undefined)
  }

  // 조회가 실패하면 결과 표 쪽으로 굴리지 않고, 실패 문구가 보이게 그 문구로 굴린다(재E3-1). 문구를 못 찾으면 굴리지 않는다.
  useEffect(() => {
    if (!toResult.current || list.isFetching) return
    toResult.current = false
    const target = list.error ? failureMessage(main.current) : (document.getElementById(NOW_ID) ?? main.current)
    if (target) scrollBelowTopbar(target)
  }, [list.isFetching, list.data, list.error])

  /** 더 새로운 결과가 있음(NEWER_RESULT). 기간 목록을 새로 받아 가장 최근 기간의 같은 조건으로 간다. 담기 칸은 남는다. */
  async function toNewest() {
    const fresh = await periods.refetch()
    const newest = fresh.data?.[0]?.start
    if (newest) go({ ...filter, period: newest, page: '' })
  }

  // CSV 받기(FR-33): 지금 걸린 조건(쪽은 빼고)과 보이는 목록의 result_version으로. 조건이 틀려 앞 결과를 남겨 둔 동안에는 없다.
  const current = badFilter ? undefined : shownData(list)
  const rows = current && !hasNoResult(current) ? current : undefined
  const newestPeriod = periods.data?.[0]
  const csv = useCsvDownload({
    menu: 'BINS',
    conditionKey: listPath({ ...filter, page: '' }),
    total: rows?.total,
    listAt: list.dataUpdatedAt,
    send: () => downloadBins(listExportQuery(filter, rows?.result_version ?? '')),
    // 기간 목록을 받지 못하면 지난 기간인지 물을 수 없어 끈다(Q-292).
    blocked: newestPeriod === undefined,
    question: newestPeriod ? oldPeriodText(filter.period, newestPeriod) : null,
    reload: () => list.refetch(),
  })

  // 제목 줄의 기준 기간과 결과를 올린 시각. 결과를 보일 때만. 재조회가 실패해 표가 남아 있으면 제목 줄도 남는다(화면 QA M-04).
  const shown = badFilter ? seen?.data : shownData(list)
  // 지금 보이는 값을 받은 시각. 새로고침이 실패했을 때의 “새로고침하지 못했습니다. (시각) 값입니다”와 같은 시각(Q-187·Q-206)
  const shownAt = badFilter ? seen?.at : list.dataUpdatedAt
  const caption = shown && !hasNoResult(shown) && (
    <p className="caption">
      기간 {shown.period.start} ~ {shown.period.end} (끝 시각은 빼고 셈) · 결과를 올린 시각 {shown.uploaded_at} ·
      순서는 전체 수거함에서의 수거 순서{shownAt ? ` (마지막 ${formatKstTime(shownAt)})` : ''}
    </p>
  )

  // 배치(설계 5.3절): 결과 위 조건 줄 두 단(“수거 권장”·“미확인”과 검색 / 기간·구역·유형·상태·정렬·순서, 조회)
  // → “저장한 조회 조건”(누르면 펼침) → 결과 표(600px 이하는 카드)와 쪽 이동
  return (
    <Page title={title} meta={caption || undefined}>
      <div className="split split-list">
        <div className="split-side">
          {optionErrors.length > 0 && (
            <OptionsLoadError
              failed={optionErrors}
              onRetry={() => optionErrors.forEach((item) => void item.query.refetch())}
            />
          )}
          <ListForm
            draft={draft}
            applied={filter}
            periods={periods.data ?? []}
            zones={zoneNames}
            zonesOff={zonesUnavailable(zones)}
            error={badFilter}
            onChange={setDraft}
            onSearch={() => go(searchFilter(draft))}
            onQuick={(state) => go(quickFilter(draft, state))}
          />
          <SaveError error={badFilter} fields={FIELDS} />
        </div>
        <Presets filter={filter} />
        <div className="split-main" ref={main}>
          {addState === 'NOT_LATEST' && latest && (
            <p className="notice" role="status">
              대기 목록에는 가장 최근 기간의 수거 권장에서만 담을 수 있습니다
              <Link className="btn btn-small" to={listPath({ ...filter, period: latest, page: '' })}>
                가장 최근 기간 보기
              </Link>
            </p>
          )}
          {adding && canQueue && (
            <QueueAdd
              key={adding.bin_id}
              row={adding}
              period={filter.period}
              onNewer={() => void toNewest()}
              onClose={() => setAdding(undefined)}
            />
          )}
          {badFilter ? (
            seen && <Rows data={seen.data} filter={seen.filter} zones={zoneNames} addState={addState} onAdd={setAdding} />
          ) : (
            <QueryView query={list}>
              {(data) => (
                <Rows
                  data={data}
                  filter={filter}
                  zones={zoneNames}
                  addState={addState}
                  onAdd={setAdding}
                  csv={<CsvDownload csv={csv} />}
                />
              )}
            </QueryView>
          )}
        </div>
      </div>
    </Page>
  )
}

interface RowsProps {
  data: BinList | NoResultAnswer
  /** 이 결과를 부른 조건 */
  filter: ListFilter
  /** 구역 이름을 찾을 목록(“지금 조건” 줄) */
  zones: ZoneName[]
  addState: QueueAddState
  onAdd: (row: BinRow) => void
  /** “지금 조건” 줄 오른쪽 끝의 “CSV 받기” */
  csv?: ReactNode
}

/** 목록 맨 끝의 “대기 목록에 담기” 칸. 표 너비를 재는 도구(tools/measure-fit-tables.mjs)도 쓴다. */
export function queueColumn(onAdd: (row: BinRow) => void) {
  return {
    title: '대기 목록',
    cell: (row: BinRow) =>
      // 이미 대기 중이면 담기 단추 대신 글자(Q-201). queued는 QUEUE.READ가 없으면 null이라 true일 때만.
      row.queued === true ? (
        <span className="queued">대기 중</span>
      ) : canAddRow(row) ? (
        <button type="button" className="btn btn-small queue-add" onClick={() => onAdd(row)}>
          {/* 줄을 바꿔도 “대기 목록에 / 담기” 두 줄까지(화면 QA 재확인 화면-6). 읽는 글은 “대기 목록에 담기” 그대로. */}
          <span>
            <span className="nobr">대기 목록에</span> 담기
          </span>
        </button>
      ) : (
        '–'
      ),
  }
}

/**
 * 결과 위 두 줄(설계 5.3절 목록, Q-195): 조회해서 걸린 조건, 정렬이 수거 순서(오름차순)일 때 순서 기준.
 * 구역 이름은 구역 목록에서 찾고, 없으면 결과 줄의 이름을 쓴다.
 */
function NowLines({ filter, zones, items, csv }: { filter: ListFilter; zones: ZoneName[]; items: BinRow[]; csv?: ReactNode }) {
  const zoneName =
    zones.find((zone) => zone.zone_id === filter.zone)?.zone_name ??
    items.find((row) => row.zone_id === filter.zone)?.zone_name
  return (
    <div className="list-now">
      <div className="now-row csv-row">
        <p className="now-filter" id={NOW_ID}>
          {nowConditionText(filter, filter.zone === '' ? undefined : zoneName)}
        </p>
        {csv}
      </div>
      {sortsByPriority(filter) && items.length > 0 && <p className="sub">수거 순서: {PRIORITY_RULE}</p>}
    </div>
  )
}

function Rows({ data, filter, zones, addState, onAdd, csv }: RowsProps) {
  if (hasNoResult(data)) {
    return (
      <>
        <NowLines filter={filter} zones={zones} items={[]} />
        <NoResult />
      </>
    )
  }
  const extra = addState === 'SHOW' ? queueColumn(onAdd) : undefined
  return (
    <>
      <NowLines filter={filter} zones={zones} items={data.items} csv={csv} />
      {data.items.length === 0 ? (
        <NoRows />
      ) : (
        <BinTable
          label="수거함 목록"
          rows={data.items}
          period={data.period.start}
          canOpen
          showZone
          fromList
          cards
          extra={extra}
        />
      )}
      {data.total > 0 && (
        <Pager page={data.page} size={data.size} total={data.total} to={(page) => pagePath(filter, page)} />
      )}
    </>
  )
}
