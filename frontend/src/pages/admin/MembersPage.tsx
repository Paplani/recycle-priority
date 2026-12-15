import { useQuery } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import type { MemberList } from '../../api/members.ts'
import { useCan, useMe, useMenuName } from '../../auth/session.ts'
import { DataTable } from '../../components/DataTable.tsx'
import { Field, SaveError } from '../../components/form.tsx'
import { Page } from '../../components/Page.tsx'
import { Pager } from '../../components/Pager.tsx'
import { NoRows, QueryView } from '../../components/states.tsx'
import { JOIN_ROUTE_NAMES, ROLE_NAMES, STATUS_NAMES } from '../../lib/labels.ts'
import {
  memberPagePath,
  memberPath,
  membersPath,
  readMemberFilter,
  searchMemberFilter,
  STATUS_OPTIONS,
  visibleRoles,
  type MemberFilter,
  type MemberFromList,
  type MembersNotice,
} from '../../lib/members.ts'
import { fixedPage, pageBeyond, useFixedAddress } from '../../lib/paging.ts'
import { useDraft } from '../../lib/useDraft.ts'
import { useKeepScroll } from '../../lib/useKeepScroll.ts'
import { useKeptOnBadFilter } from '../bins/queries.ts'
import { memberListOptions } from './members/queries.ts'

const FIELDS = ['q', 'role', 'status']

/** 회원 목록 (설계 5.3절 회원 관리). 조건은 주소에 있다. */
export function MembersPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('MEMBERS', '회원 관리')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const can = useCan('MEMBERS')
  const myRole = useMe().data?.user.role ?? 'USER'
  // 주소의 쪽 번호가 틀리면 1쪽, 마지막 쪽보다 크면 마지막 쪽으로 연다(문구 없음, 2026-12-09 Q-206. lib/paging.ts)
  const asked = readMemberFilter(params)
  const filter = { ...asked, page: fixedPage(asked.page) }
  const [draft, setDraft] = useDraft(filter)
  const list = useQuery(memberListOptions(filter))
  const { badFilter, seen } = useKeptOnBadFilter(list, filter)
  const beyond = list.data ? pageBeyond(filter.page, list.data) : null
  useFixedAddress(membersPath(asked), membersPath(beyond !== null ? { ...filter, page: String(beyond) } : filter))
  useKeepScroll(list.data !== undefined || list.error !== null)
  const notice = (location.state as Partial<MembersNotice> | null)?.notice

  function search(event: FormEvent) {
    event.preventDefault()
    const next = searchMemberFilter(draft)
    const path = membersPath(next)
    if (path === membersPath(filter)) void list.refetch()
    else void navigate(path)
  }

  const set = (name: keyof MemberFilter) => (event: { target: { value: string } }) =>
    setDraft({ ...draft, [name]: event.target.value })
  const roles = visibleRoles(myRole)

  return (
    <Page title={title}>
      {notice && (
        <p className={(location.state as MembersNotice).good ? 'notice' : 'notice notice-warn'} role="status">
          {notice}
        </p>
      )}
      <form className="card list-form" onSubmit={search} noValidate>
        <div className="list-fields">
          <Field label="검색 (아이디나 이름)" name="q" error={badFilter}>
            {(props) => <input {...props} type="search" value={draft.q} onChange={set('q')} />}
          </Field>
          <Field label="역할" name="role" error={badFilter}>
            {(props) => (
              <select {...props} value={draft.role} onChange={set('role')}>
                <option value="">전체</option>
                {draft.role !== '' && !roles.some((role) => role === draft.role) && (
                  <option value={draft.role}>{draft.role}</option>
                )}
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_NAMES[role]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="상태" name="status" error={badFilter}>
            {(props) => (
              <select {...props} value={draft.status} onChange={set('status')}>
                <option value="">전체</option>
                {draft.status !== '' && !STATUS_OPTIONS.some((status) => status === draft.status) && (
                  <option value={draft.status}>{draft.status}</option>
                )}
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_NAMES[status]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div className="buttons">
          <button className="btn">조회</button>
          {can('CREATE') && (
            <Link className="btn" to="/admin/members/new">
              새 회원 등록
            </Link>
          )}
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

function Rows({ data, filter }: { data: MemberList; filter: MemberFilter }) {
  const state = { fromList: true, list: membersPath(filter) } satisfies MemberFromList
  return (
    <>
      {data.items.length === 0 ? (
        <NoRows />
      ) : (
        <DataTable
          label="회원 목록"
          columns={['아이디', '표시 이름', '역할', '상태', '등록 경로', '가입일']}
          rows={data.items.map((member) => [
            <Link to={memberPath(member.id)} state={state}>
              {member.login_id}
            </Link>,
            member.display_name,
            ROLE_NAMES[member.role] ?? member.role,
            STATUS_NAMES[member.status] ?? member.status,
            JOIN_ROUTE_NAMES[member.join_route] ?? member.join_route,
            member.created_at,
          ])}
        />
      )}
      {data.total > 0 && (
        <Pager page={data.page} size={data.size} total={data.total} to={(page) => memberPagePath(filter, page)} />
      )}
    </>
  )
}
