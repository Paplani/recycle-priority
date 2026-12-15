import { useQuery } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import type { AdminInspection, ListAnswer } from '../../api/inspections.ts'
import { DataTable } from '../../components/DataTable.tsx'
import { Field, SaveError } from '../../components/form.tsx'
import { Page } from '../../components/Page.tsx'
import { Pager } from '../../components/Pager.tsx'
import { NoRows, QueryView } from '../../components/states.tsx'
import { TimeText } from '../../components/TimeText.tsx'
import {
  actionPath,
  actionsPath,
  firstPage,
  personText,
  readActionFilter,
  REQUEST_STATUS_OPTIONS,
  resultText,
  statusText,
  type ActionFilter,
  type ActionFromList,
  type ActionsNotice,
} from '../../lib/inspections.ts'
import { useDraft } from '../../lib/useDraft.ts'
import { useKeepScroll } from '../../lib/useKeepScroll.ts'
import { useKeptOnBadFilter } from '../bins/queries.ts'
import { actionListOptions } from '../inspections/queries.ts'
import { useMenuName } from '../../auth/session.ts'

const FIELDS = ['q', 'status']

/** 조치 요청 관리 목록 (설계 5.3절, FR-14). 수거함 ID·이름 검색, 상태 거르기. 취소된 요청도 보인다. 조건은 주소에 있다. */
export function InspectionsPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('ACTIONS', '조치 요청 관리')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const filter = readActionFilter(params)
  const [draft, setDraft] = useDraft(filter)
  const list = useQuery(actionListOptions(filter))
  const { badFilter, seen } = useKeptOnBadFilter(list, filter)
  useKeepScroll(list.data !== undefined || list.error !== null)
  const location = useLocation()
  const notice = (location.state as Partial<ActionsNotice> | null)?.notice

  function search(event: FormEvent) {
    event.preventDefault()
    const path = actionsPath(firstPage(draft))
    if (path === actionsPath(filter)) void list.refetch()
    else void navigate(path)
  }

  return (
    <Page title={title}>
      {notice && (
        <p className="notice notice-warn" role="status">
          {notice}
        </p>
      )}
      <form className="card list-form" onSubmit={search} noValidate>
        <div className="list-fields">
          <Field label="검색 (수거함 ID나 이름)" name="q" error={badFilter}>
            {(props) => (
              <input {...props} type="search" value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} />
            )}
          </Field>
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
      {badFilter ? (
        seen && <Rows data={seen.data} filter={seen.filter} />
      ) : (
        <QueryView query={list}>{(data) => <Rows data={data} filter={filter} />}</QueryView>
      )}
    </Page>
  )
}

function Rows({ data, filter }: { data: ListAnswer<AdminInspection>; filter: ActionFilter }) {
  const state = { fromList: true, list: actionsPath(filter) } satisfies ActionFromList
  return (
    <>
      {data.items.length === 0 ? (
        <NoRows />
      ) : (
        <ActionTable items={data.items} state={state} />
      )}
      {data.total > 0 && (
        <Pager
          page={data.page}
          size={data.size}
          total={data.total}
          to={(page) => actionsPath({ ...filter, page: String(page) })}
        />
      )}
    </>
  )
}

/** 조치 요청 목록 표. 표 너비를 재는 도구(tools/measure-fit-tables.mjs)도 쓴다. */
export function ActionTable({ items, state }: { items: AdminInspection[]; state: ActionFromList }) {
  return (
    <DataTable
      label="조치 요청 목록"
      fit
      columns={['번호', '요청 시각', '수거함', '구역', '요청한 사람', '처리 상태', '처리 결과', '처리한 사람', '처리 시각']}
      rows={items.map((item) => [
        <Link to={actionPath(item.id)} state={state}>
          {item.id}
        </Link>,
        <TimeText value={item.created_at} />,
        <Link to={actionPath(item.id)} state={state} className="cell-wrap">
          {item.bin_id} {item.bin_name}
        </Link>,
        <span className="cell-wrap">{`${item.zone_name} ${item.zone_id}`}</span>,
        <span className="cell-name">{personText(item.requester)}</span>,
        statusText(item.status),
        resultText(item.result),
        <span className="cell-name">{personText(item.handler)}</span>,
        <TimeText value={item.handled_at} />,
      ])}
    />
  )
}
