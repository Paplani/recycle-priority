// 변경 기록 탭: 종류·역할로 거르고 쪽을 넘긴다(설계 4.5절 `kind?, role?, page?`). 조건은 주소에 남긴다.
import { useQuery } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router'
import type { LogKind, PermissionLogList } from '../../../api/permissions.ts'
import { DataTable } from '../../../components/DataTable.tsx'
import { Field, SaveError } from '../../../components/form.tsx'
import { Pager } from '../../../components/Pager.tsx'
import { NoRows, QueryView } from '../../../components/states.tsx'
import { ROLE_NAMES } from '../../../lib/labels.ts'
import { ROLE_ORDER } from '../../../lib/members.ts'
import {
  ACTION_NAMES,
  changeTypeText,
  LOG_KIND_NAMES,
  logActorText,
  logTargetText,
  logValueText,
  NO_CELL,
  permissionsPath,
  type PermissionsFilter,
} from '../../../lib/permissions.ts'
import { useDraft } from '../../../lib/useDraft.ts'
import { useKeptOnBadFilter } from '../../bins/queries.ts'
import { logsOptions } from './queries.ts'

const KINDS = Object.keys(LOG_KIND_NAMES) as LogKind[]
const FIELDS = ['kind', 'role']

export function LogTab({ filter }: { filter: PermissionsFilter }) {
  const navigate = useNavigate()
  const [draft, setDraft] = useDraft({ kind: filter.kind, logRole: filter.logRole })
  const list = useQuery(logsOptions(filter))
  const { badFilter, seen } = useKeptOnBadFilter(list, filter)

  function search(event: FormEvent) {
    event.preventDefault()
    const path = permissionsPath({ tab: 'logs', ...draft })
    if (path === permissionsPath({ ...filter, page: '' })) void list.refetch()
    else void navigate(path)
  }

  return (
    <>
      <form className="card list-form" onSubmit={search} noValidate>
        <div className="list-fields">
          <Field label="종류" name="kind" error={badFilter}>
            {(props) => (
              <select {...props} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                <option value="">전체</option>
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {LOG_KIND_NAMES[kind]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="역할" name="role" error={badFilter}>
            {(props) => (
              <select
                {...props}
                value={draft.logRole}
                onChange={(e) => setDraft({ ...draft, logRole: e.target.value })}
              >
                <option value="">전체</option>
                {ROLE_ORDER.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_NAMES[role]}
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
    </>
  )
}

/** 기록 목록은 서버가 주는 대로 모두 보인다(Q-160). 서버 명령으로 한 일은 바꾼 사람이 “서버 명령” */
function Rows({ data, filter }: { data: PermissionLogList; filter: PermissionsFilter }) {
  return (
    <>
      {data.items.length === 0 ? (
        <NoRows />
      ) : (
        <DataTable
          label="변경 기록"
          columns={['때', '종류', '대상', '메뉴', '기능', '바꾼 것', '전', '후', '바꾼 사람']}
          rows={data.items.map((log) => [
            log.created_at,
            LOG_KIND_NAMES[log.kind] ?? log.kind,
            logTargetText(log),
            log.menu ? log.menu_name || log.menu : NO_CELL,
            log.action ? (ACTION_NAMES[log.action] ?? log.action) : NO_CELL,
            changeTypeText(log),
            logValueText(log.before_value, log.kind),
            logValueText(log.after_value, log.kind),
            logActorText(log),
          ])}
        />
      )}
      {data.total > 0 && (
        <Pager
          page={data.page}
          size={data.size}
          total={data.total}
          to={(page) => permissionsPath({ ...filter, tab: 'logs', page: String(page) })}
        />
      )}
    </>
  )
}
