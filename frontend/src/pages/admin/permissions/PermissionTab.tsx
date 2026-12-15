// 권한 탭: 역할을 고르고 메뉴 × 기능 칸을 켜고 끈다. 줄 수 없는 칸은 “–”(설계 5.3절).
import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useNavigate } from 'react-router'
import { savePermissions, type PermissionTable } from '../../../api/permissions.ts'
import type { Role } from '../../../api/types.ts'
import { useCan } from '../../../auth/session.ts'
import { SaveError } from '../../../components/form.tsx'
import { NoRows, QueryView } from '../../../components/states.tsx'
import { ROLE_NAMES } from '../../../lib/labels.ts'
import {
  ACCESS_OFF_NOTE,
  ACTION_NAMES,
  ACTIONS,
  NO_CELL,
  permissionChanges,
  permissionGrid,
  permissionsPath,
  rolesInTable,
  shownRole,
  type PermissionDraft,
  type PermissionsFilter,
} from '../../../lib/permissions.ts'
import { queryClient } from '../../../lib/queryClient.ts'
import { useSubmit } from '../../../lib/useSubmit.ts'
import { PERMISSIONS_KEY, permissionTableOptions } from './queries.ts'

export function PermissionTab({ filter }: { filter: PermissionsFilter }) {
  const query = useQuery(permissionTableOptions)
  return <QueryView query={query}>{(table) => <Grid table={table} asked={filter.role} />}</QueryView>
}

function Grid({ table, asked }: { table: PermissionTable; asked: string }) {
  const navigate = useNavigate()
  const canUpdate = useCan('PERMISSIONS')('UPDATE')
  const [draft, setDraft] = useState<PermissionDraft>({})
  const [saved, setSaved] = useState(false)
  const noteId = useId()
  const role = shownRole(table, asked)
  const changes = permissionChanges(table, draft)
  const submit = useSubmit(async () => {
    setSaved(false)
    await savePermissions(changes)
    setDraft({})
    setSaved(true)
    await queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })
  })

  if (!role) return <NoRows />
  const rows = permissionGrid(table, role, draft)

  /**
   * 저장됐는지 모를 때: 쓴 칸은 두고 지금 저장된 표를 다시 불러온다.
   * 저장됐으면 저장된 값과 같아져 “바꾼 칸”에서 저절로 빠진다.
   */
  function reload() {
    void queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })
  }

  function toggle(key: string, granted: boolean) {
    setSaved(false)
    setDraft((old) => ({ ...old, [key]: granted }))
  }

  return (
    <div className="card">
      <div className="pick">
        <label htmlFor="permission-role">역할</label>
        <select
          id="permission-role"
          value={role}
          onChange={(event) => void navigate(permissionsPath({ tab: 'permissions', role: event.target.value as Role }))}
        >
          {rolesInTable(table).map((item) => (
            <option key={item} value={item}>
              {ROLE_NAMES[item]}
            </option>
          ))}
        </select>
      </div>
      <p className="caption">
        {NO_CELL}는 이 역할에 줄 수 없는 권한입니다. 누를 수 없는 칸은 바꿀 수 없습니다. 색이 칠해진 칸은 아직 저장하지 않은 칸입니다.
        {role === 'SUPER' && ' 최고관리자의 권한은 바꿀 수 없습니다.'} 흐린 칸은 그 메뉴의 접근이 꺼져 있어 지금 쓸 수 없는
        기능입니다. 흐린 칸도 바꿔 저장할 수 있습니다.
      </p>
      <p id={noteId} hidden>
        {ACCESS_OFF_NOTE}
      </p>
      <div className="table-wrap" role="region" aria-label={`${ROLE_NAMES[role]}의 권한`} tabIndex={0}>
        <table className="grid">
          <thead>
            <tr>
              <th scope="col">메뉴</th>
              {ACTIONS.map((action) => (
                <th key={action} scope="col">
                  {ACTION_NAMES[action]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.menu}>
                <th scope="row">{row.name}</th>
                {row.cells.map((cell, index) => {
                  // 접근이 꺼진 줄의 기능 6칸은 흐리게(Q-199). 접근 칸은 흐리지 않는다.
                  const dim = row.accessOff && ACTIONS[index] !== 'ACCESS'
                  const classes = [cell.kind === 'cell' && cell.changed && 'changed', dim && 'dim'].filter(Boolean)
                  return (
                    <td key={ACTIONS[index]} className={classes.length > 0 ? classes.join(' ') : undefined}>
                      {cell.kind === 'none' ? (
                        <span aria-label="줄 수 없음">{NO_CELL}</span>
                      ) : (
                        // 감싼 label이 누르는 곳이다. 600px 이하에서 44×44px(Q-231), 넓은 화면은 체크 칸 그대로
                        <label className="check-hit">
                          <input
                            type="checkbox"
                            checked={cell.granted}
                            disabled={!canUpdate || !cell.canChange || submit.busy}
                            aria-label={`${row.name} ${ACTION_NAMES[ACTIONS[index]]}`}
                            aria-describedby={dim ? noteId : undefined}
                            onChange={(event) => toggle(cell.key, event.target.checked)}
                          />
                        </label>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {saved && (
        <p className="notice" role="status">
          저장했습니다
        </p>
      )}
      <SaveError error={submit.error} onRetry={submit.run} onReload={reload} />
      {canUpdate && (
        <div className="buttons grid-actions">
          <button type="button" className="btn btn-main" onClick={submit.run} disabled={submit.busy || changes.length === 0}>
            저장
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setDraft({})}
            disabled={submit.busy || changes.length === 0}
          >
            되돌리기
          </button>
          {changes.length > 0 && <span className="caption">바꾼 칸 {changes.length}개 (모든 역할 합계)</span>}
        </div>
      )}
    </div>
  )
}
