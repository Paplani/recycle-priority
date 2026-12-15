import { useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toApiError, type ApiError } from '../api/errors.ts'
import { cancelInspection, type Inspection, type ListAnswer } from '../api/inspections.ts'
import { useCan, useMenuName } from '../auth/session.ts'
import { DataTable } from '../components/DataTable.tsx'
import { Field, SaveError } from '../components/form.tsx'
import { Page } from '../components/Page.tsx'
import { Pager } from '../components/Pager.tsx'
import { NoRows, QueryView } from '../components/states.tsx'
import { TimeText } from '../components/TimeText.tsx'
import {
  canCancel,
  currentStatusText,
  firstPage,
  readRequestFilter,
  reloadsAfterCancel,
  REQUEST_GUIDE,
  REQUEST_STATUS_OPTIONS,
  requestsPath,
  resultText,
  statusText,
  type RequestFilter,
} from '../lib/inspections.ts'
import { fixedPage, pageBeyond, useFixedAddress } from '../lib/paging.ts'
import { queryClient } from '../lib/queryClient.ts'
import { useDraft } from '../lib/useDraft.ts'
import { useKeepScroll } from '../lib/useKeepScroll.ts'
import { useKeptOnBadFilter } from './bins/queries.ts'
import { INSPECTIONS_KEY, myRequestsOptions } from './inspections/queries.ts'

const FIELDS = ['status']

/** 내 점검 요청 (설계 5.3절): 상태로 거르기, 취소 단추(접수일 때만), 처리 이유와 결과(Q-89·83). 자기 것만 온다. */
export function RequestsPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('INSPECTIONS', '내 점검 요청')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  // 주소의 쪽 번호가 틀리면 1쪽, 마지막 쪽보다 크면 마지막 쪽으로 연다(문구 없음, 2026-12-09 Q-206)
  const asked = readRequestFilter(params)
  const filter = { ...asked, page: fixedPage(asked.page) }
  const [draft, setDraft] = useDraft(filter)
  const list = useQuery(myRequestsOptions(filter))
  const { badFilter, seen } = useKeptOnBadFilter(list, filter)
  const beyond = list.data ? pageBeyond(filter.page, list.data) : null
  useFixedAddress(requestsPath(asked), requestsPath(beyond !== null ? { ...filter, page: String(beyond) } : filter))
  useKeepScroll(list.data !== undefined || list.error !== null)
  const cancel = useCancel(() => void list.refetch())

  function search(event: FormEvent) {
    event.preventDefault()
    const path = requestsPath(firstPage(draft))
    if (path === requestsPath(filter)) void list.refetch()
    else void navigate(path)
  }

  return (
    <Page title={title}>
      {/* 이 화면에서는 요청을 만들지 않는다(Q-199) */}
      <p className="caption">{REQUEST_GUIDE}</p>
      {/* 조건 줄은 대시보드·목록처럼 고르기 칸 오른쪽 같은 줄에 “조회”(디자인점검 D-9) */}
      <form className="card list-form filter-bar" onSubmit={search} noValidate>
        <div className="list-fields">
          <Field label="처리 상태" name="status" error={badFilter}>
            {(props) => (
              <select {...props} value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}>
                <option value="">전체</option>
                {draft.status !== '' && !REQUEST_STATUS_OPTIONS.some((status) => status === draft.status) && (
                  <option value={draft.status}>{draft.status}</option>
                )}
                {REQUEST_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {statusText(status)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div className="buttons">
          <button className="btn">조회</button>
        </div>
      </form>
      <SaveError error={badFilter} fields={FIELDS} />
      {cancel.notice && (
        <p className="notice" role="status">
          {cancel.notice}
        </p>
      )}
      {cancel.failed && (
        <div>
          <p className="sub">
            {cancel.failed.item.bin_id} {cancel.failed.item.bin_name} 요청 취소
          </p>
          <SaveError
            error={cancel.failed.error}
            onRetry={cancel.retry}
            onReload={() => void list.refetch()}
            currentText={currentStatusText}
          />
        </div>
      )}
      {badFilter ? (
        seen && <Rows data={seen.data} filter={seen.filter} cancel={cancel} />
      ) : (
        <QueryView query={list}>{(data) => <Rows data={data} filter={filter} cancel={cancel} />}</QueryView>
      )}
    </Page>
  )
}

type Cancel = ReturnType<typeof useCancel>

/**
 * 취소. 보내는 동안 다른 취소는 막는다(저장 중복 막기). 저절로 다시 보내지 않는다.
 * 409(이미 검토를 시작함 등)면 문구와 지금 상태를 보이고 목록을 다시 불러온다(요구사항 6절, Q-83).
 */
function useCancel(reloadList: () => void) {
  const can = useCan('INSPECTIONS')
  const running = useRef(false)
  const [busyId, setBusyId] = useState<number>()
  const [failed, setFailed] = useState<{ item: Inspection; error: ApiError }>()
  const [notice, setNotice] = useState<string>()

  async function send(item: Inspection) {
    if (running.current) return
    running.current = true
    setBusyId(item.id)
    setFailed(undefined)
    setNotice(undefined)
    try {
      await cancelInspection(item.id, item.version)
      setNotice(`${item.bin_id} ${item.bin_name} 요청을 취소했습니다`)
      await queryClient.invalidateQueries({ queryKey: INSPECTIONS_KEY })
    } catch (cause) {
      const error = toApiError(cause)
      setFailed({ item, error })
      if (reloadsAfterCancel(error)) reloadList()
    } finally {
      running.current = false
      setBusyId(undefined)
    }
  }

  return {
    allowed: can('CREATE'),
    busy: busyId !== undefined,
    busyId,
    notice,
    failed,
    start: (item: Inspection) => void send(item),
    retry: () => {
      if (failed) void send(failed.item)
    },
  }
}

function Rows({ data, filter, cancel }: { data: ListAnswer<Inspection>; filter: RequestFilter; cancel: Cancel }) {
  return (
    <>
      {data.items.length === 0 ? (
        <NoRows />
      ) : (
        <RequestTable items={data.items} cancel={cancel} />
      )}
      {data.total > 0 && (
        <Pager
          page={data.page}
          size={data.size}
          total={data.total}
          to={(page) => requestsPath({ ...filter, page: String(page) })}
        />
      )}
    </>
  )
}

/**
 * 내 점검 요청 표. 표 너비를 재는 도구(tools/measure-fit-tables.mjs)도 쓴다.
 * 600px 이하는 목록 표처럼 줄마다 카드이고, “취소” 단추는 카드 안 맨 아래 한 줄을 차지한다(Q-198).
 */
export function RequestTable({ items, cancel }: { items: Inspection[]; cancel: Pick<Cancel, 'allowed' | 'busy' | 'busyId' | 'start'> }) {
  return (
    <DataTable
      label="내 점검 요청"
      fit
      cards
      columns={['요청 시각', '수거함', '구역', '처리 상태', '처리 결과', '요청 사유', '처리 이유', '처리 시각', '취소']}
      rows={items.map((item) => [
        <TimeText value={item.created_at} />,
        <Link to={`/bins/${encodeURIComponent(item.bin_id)}`} className="cell-wrap">
          {item.bin_id} {item.bin_name}
        </Link>,
        <span className="cell-wrap">{`${item.zone_name} ${item.zone_id}`}</span>,
        statusText(item.status),
        resultText(item.result),
        <span className="pre">{item.reason}</span>,
        <span className="pre">{item.handle_reason ?? '–'}</span>,
        <TimeText value={item.handled_at} />,
        cancel.allowed && canCancel(item.status) ? (
          <button
            type="button"
            className="btn btn-small"
            disabled={cancel.busy}
            onClick={() => cancel.start(item)}
          >
            {cancel.busyId === item.id ? '취소하는 중' : '취소'}
          </button>
        ) : (
          '–'
        ),
      ])}
    />
  )
}
