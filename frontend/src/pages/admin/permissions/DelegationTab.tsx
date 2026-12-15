// 위임 탭: 위임 목록, 위임하기, 거두기 (설계 3.2·4.5절). 할 수 있는지는 서버가 다시 보고 안 되면 403이다.
// 목록은 서버가 주는 대로 모두 보이고 “거두기”는 `can_revoke`인 줄에만(Q-160).
// 같은 위임을 다시 맡겨도 오류가 아니다. 켜진 것은 그대로, 거둔 것은 다시 켜진다(Q-158). 화면은 목록을 다시 부른다.
import { useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../../../api/errors.ts'
import { MESSAGES } from '../../../api/messages.ts'
import {
  createDelegation,
  revokeDelegation,
  type Delegation,
  type DelegationList,
  type Grantee,
  type PermissionTable,
} from '../../../api/permissions.ts'
import type { Action, MenuCode, Role } from '../../../api/types.ts'
import { useCan } from '../../../auth/session.ts'
import { DataTable } from '../../../components/DataTable.tsx'
import { Field, SaveError } from '../../../components/form.tsx'
import { Pager } from '../../../components/Pager.tsx'
import { NoRows, QueryView, ShortLoadError } from '../../../components/states.tsx'
import { ROLE_NAMES } from '../../../lib/labels.ts'
import {
  ACTION_NAMES,
  delegationBody,
  delegationCandidates,
  delegationChoices,
  delegationTargets,
  NO_CELL,
  permissionsPath,
  showsRevoke,
  type DelegationDraft,
  type PermissionsFilter,
} from '../../../lib/permissions.ts'
import { queryClient } from '../../../lib/queryClient.ts'
import { useSubmit } from '../../../lib/useSubmit.ts'
import { delegationsOptions, PERMISSIONS_KEY, permissionTableOptions } from './queries.ts'

export function DelegationTab({ filter }: { filter: PermissionsFilter }) {
  const query = useQuery(delegationsOptions(filter.page))
  const table = useQuery(permissionTableOptions)
  return (
    <>
      {/* 메뉴와 기능을 고르려면 권한 표가 있어야 한다. */}
      {table.error && !table.data && <ShortLoadError error={table.error} onRetry={() => void table.refetch()} />}
      <QueryView query={query}>{(data) => <Delegations data={data} table={table.data} />}</QueryView>
    </>
  )
}

/** 지운 위임을 거두려 하면 404. 목록을 다시 불러온다(요구사항 6절의 없는 대상) */
async function reloadOn404<T>(work: Promise<T>): Promise<T> {
  try {
    return await work
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      void queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })
      throw new ApiError(404, error.code, { message: MESSAGES.NOT_FOUND_RELOAD })
    }
    throw error
  }
}

function Delegations({ data, table }: { data: DelegationList; table: PermissionTable | undefined }) {
  const canUpdate = useCan('PERMISSIONS')('UPDATE')
  const target = useRef<number | null>(null)
  const [revoked, setRevoked] = useState(false)
  const revoke = useSubmit(async () => {
    if (target.current === null) return
    setRevoked(false)
    await reloadOn404(revokeDelegation(target.current))
    setRevoked(true)
    await queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })
  })

  return (
    <>
      {canUpdate && <NewDelegation grantees={delegationCandidates(data)} table={table} />}
      <div className="card">
        <h2>위임 목록</h2>
        <p className="caption">위임을 거두어도 그 관리자가 이미 준 권한은 그대로 남습니다.</p>
        {revoked && (
          <p className="notice" role="status">
            거뒀습니다
          </p>
        )}
        <SaveError
          error={revoke.error}
          onRetry={revoke.run}
          onReload={() => void queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })}
        />
        {data.items.length === 0 ? (
          <NoRows />
        ) : (
          <DataTable
            label="위임 목록"
            columns={['받는 사람', '대상 역할', '메뉴', '기능', '상태', '맡긴 사람·때', '거둔 사람·때', '']}
            rows={data.items.map((item: Delegation) => [
              <>
                {item.grantee_name} {item.grantee_login_id}
                <span className="cell-sub">{ROLE_NAMES[item.grantee_role] ?? item.grantee_role}</span>
              </>,
              ROLE_NAMES[item.target_role] ?? item.target_role,
              item.menu_name || item.menu,
              ACTION_NAMES[item.action] ?? item.action,
              item.is_active ? '켜짐' : '꺼짐',
              <>
                {item.granted_by_login_id || NO_CELL}
                <span className="cell-sub">{item.created_at}</span>
              </>,
              item.revoked_at ? (
                <>
                  {item.revoked_by_login_id ?? NO_CELL}
                  <span className="cell-sub">{item.revoked_at}</span>
                </>
              ) : (
                NO_CELL
              ),
              showsRevoke(item) ? (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={revoke.busy}
                  onClick={() => {
                    target.current = item.id
                    revoke.run()
                  }}
                >
                  거두기
                </button>
              ) : (
                ''
              ),
            ])}
          />
        )}
        {data.total > 0 && (
          <Pager
            page={data.page}
            size={data.size}
            total={data.total}
            to={(page) => permissionsPath({ tab: 'delegations', page: String(page) })}
          />
        )}
      </div>
    </>
  )
}

interface DraftDelegation extends DelegationDraft {
  grantee: string
}

const EMPTY: DraftDelegation = { grantee: '', role: '', menu: '', action: '' }
const FIELDS = ['grantee_id', 'target_role', 'menu', 'action']

/** 위임하기. 받는 사람은 서버가 준 `candidates`(자기보다 낮은 켜진 관리자), 대상 역할은 받는 사람보다 낮은 역할(설계 3.2절) */
function NewDelegation({ grantees, table }: { grantees: Grantee[]; table: PermissionTable | undefined }) {
  const [draft, setDraft] = useState(EMPTY)
  const [done, setDone] = useState(false)
  const grantee = grantees.find((item) => String(item.id) === draft.grantee)
  const roles = delegationTargets(grantee?.role)
  const choices = delegationChoices(table, draft.role)
  const actions = choices.find((item) => item.menu === draft.menu)?.actions ?? []
  const body = delegationBody(grantee, table, draft)
  const ready = body !== null

  const submit = useSubmit(async () => {
    if (!body) return
    setDone(false)
    await createDelegation(body)
    setDone(true)
    setDraft({ ...draft, action: '' })
    await queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })
  })

  /** 앞 칸을 바꾸면 그 뒤 칸 가운데 고를 수 없게 된 것을 비운다. */
  function change(next: DraftDelegation) {
    setDone(false)
    const nextGrantee = grantees.find((item) => String(item.id) === next.grantee)
    const role = next.role !== '' && delegationTargets(nextGrantee?.role).includes(next.role) ? next.role : ''
    const nextChoices = delegationChoices(table, role)
    const menu = nextChoices.some((item) => item.menu === next.menu) ? next.menu : ''
    const nextActions = nextChoices.find((item) => item.menu === menu)?.actions ?? []
    const action = next.action !== '' && nextActions.includes(next.action) ? next.action : ''
    setDraft({ grantee: next.grantee, role, menu, action })
  }

  function send(event: FormEvent) {
    event.preventDefault()
    submit.run()
  }

  return (
    <form className="card" onSubmit={send} noValidate>
      <h2>위임하기</h2>
      {grantees.length === 0 ? (
        <p className="caption">위임을 받을 수 있는 관리자가 없습니다.</p>
      ) : (
        <>
          <div className="list-fields">
            <Field label="받는 사람" name="grantee_id" error={submit.error}>
              {(props) => (
                <select {...props} value={draft.grantee} onChange={(e) => change({ ...draft, grantee: e.target.value })}>
                  <option value="">고르세요</option>
                  {grantees.map((item) => (
                    <option key={item.id} value={String(item.id)}>
                      {item.display_name} {item.login_id} ({ROLE_NAMES[item.role] ?? item.role})
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="대상 역할" name="target_role" error={submit.error}>
              {(props) => (
                <select
                  {...props}
                  value={draft.role}
                  disabled={roles.length === 0}
                  onChange={(e) => change({ ...draft, role: e.target.value as Role | '' })}
                >
                  <option value="">고르세요</option>
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_NAMES[role]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="메뉴" name="menu" error={submit.error}>
              {(props) => (
                <select
                  {...props}
                  value={draft.menu}
                  disabled={choices.length === 0}
                  onChange={(e) => change({ ...draft, menu: e.target.value as MenuCode | '' })}
                >
                  <option value="">고르세요</option>
                  {choices.map((item) => (
                    <option key={item.menu} value={item.menu}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="기능" name="action" error={submit.error}>
              {(props) => (
                <select
                  {...props}
                  value={draft.action}
                  disabled={actions.length === 0}
                  onChange={(e) => change({ ...draft, action: e.target.value as Action | '' })}
                >
                  <option value="">고르세요</option>
                  {actions.map((action) => (
                    <option key={action} value={action}>
                      {ACTION_NAMES[action]}
                      {action === 'ACCESS' ? ' (메뉴 접근을 맡김)' : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {done && (
            <p className="notice" role="status">
              위임했습니다
            </p>
          )}
          <SaveError
            error={submit.error}
            fields={FIELDS}
            onRetry={submit.run}
            onReload={() => void queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })}
          />
          <div className="buttons">
            <button className="btn" disabled={submit.busy || !ready}>
              위임하기
            </button>
          </div>
        </>
      )}
    </form>
  )
}
