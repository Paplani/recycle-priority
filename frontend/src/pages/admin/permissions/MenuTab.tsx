// 메뉴 탭: 메뉴 이름·순서·켜고 끄기. 바꾸는 것은 최고관리자만(설계 3.2절). 권한·메뉴 관리는 끌 수 없다(Q-87).
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { fieldMessage, toApiError } from '../../../api/errors.ts'
import { saveMenus, type AdminMenu } from '../../../api/permissions.ts'
import { recheckMe, useMe } from '../../../auth/session.ts'
import { SaveError } from '../../../components/form.tsx'
import { NoRows, QueryView } from '../../../components/states.tsx'
import { menuFieldLabel, menuFieldName, menuRows, menuSaveBody, type MenuRow } from '../../../lib/permissions.ts'
import { queryClient } from '../../../lib/queryClient.ts'
import { useSubmit } from '../../../lib/useSubmit.ts'
import { menusOptions, PERMISSIONS_KEY } from './queries.ts'

const AREA_NAMES = { USER: '사용자', ADMIN: '관리자' } as const

/** 저장된 값과 다른 줄. 저장됐는지 모를 때 다시 불러오면 남은 차이가 보인다. */
function isChanged(row: MenuRow, menu: AdminMenu): boolean {
  return row.name !== menu.name || row.sortOrder.trim() !== String(menu.sort_order) || row.isActive !== menu.is_active
}

export function MenuTab() {
  const query = useQuery(menusOptions)
  const reload = async () => {
    const result = await query.refetch()
    return result.isSuccess ? result.data : undefined
  }
  return (
    <QueryView query={query} isEmpty={(menus) => menus.length === 0}>
      {(menus) => <MenuEditor menus={menus} reload={reload} />}
    </QueryView>
  )
}

function MenuEditor({ menus, reload }: { menus: AdminMenu[]; reload: () => Promise<AdminMenu[] | undefined> }) {
  const isSuper = useMe().data?.user.role === 'SUPER'
  const [rows, setRows] = useState<MenuRow[]>(() => menuRows(menus))
  const [saved, setSaved] = useState(false)
  const byCode = new Map(menus.map((menu) => [menu.code, menu]))
  const submit = useSubmit(async () => {
    setSaved(false)
    await saveMenus(menuSaveBody(rows))
    setSaved(true)
    void queryClient.invalidateQueries({ queryKey: PERMISSIONS_KEY })
    // 위쪽 메뉴의 이름·순서·켜짐을 바로 바꾼다.
    void recheckMe().catch(() => {})
    const fresh = await reload()
    if (fresh) setRows(menuRows(fresh))
  })
  const error = submit.error ? toApiError(submit.error) : null
  const messageOf = (index: number, part: 'name' | 'sort_order') =>
    menuFieldName(index, part)
      .map((name) => fieldMessage(error, name))
      .find((message) => message !== undefined)
  const fields = rows.flatMap((_, index) => [...menuFieldName(index, 'name'), ...menuFieldName(index, 'sort_order')])
  // 입력 오류(400)면 화면 순서로 첫 틀린 칸에 포커스(Q-204·Q-210). 폼이 아니라 useSubmit의 포커스가 닿지 않아 여기서 한다.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error?.status !== 400) return
    box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [submit.error])

  function change(index: number, part: Partial<MenuRow>) {
    setSaved(false)
    setRows((old) => old.map((row, at) => (at === index ? { ...row, ...part } : row)))
  }

  if (rows.length === 0) return <NoRows />
  return (
    <div className="card" ref={box}>
      <p className="caption">
        {isSuper ? '색이 칠해진 줄은 아직 저장하지 않은 줄입니다.' : '메뉴는 최고관리자만 바꿀 수 있습니다.'}
      </p>
      <div className="table-wrap" role="region" aria-label="메뉴 설정" tabIndex={0}>
        <table className="grid menu-grid">
          <thead>
            <tr>
              <th scope="col">순서</th>
              <th scope="col">이름</th>
              <th scope="col">화면</th>
              <th scope="col">주소</th>
              <th scope="col">켜짐</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const menu = byCode.get(row.code)
              const orderError = messageOf(index, 'sort_order')
              const nameError = messageOf(index, 'name')
              // 읽기 프로그램용 칸 이름은 저장된 메뉴 이름으로(“대시보드 이름”, Q-210 R-33). 이름 칸을 비워도 바뀌지 않는다.
              const label = menuFieldLabel(menu?.name ?? row.name, row.code)
              return (
                <tr key={row.code} className={menu && isChanged(row, menu) ? 'changed' : undefined}>
                  <td>
                    <input
                      className="order-input"
                      inputMode="numeric"
                      value={row.sortOrder}
                      disabled={!isSuper || submit.busy}
                      aria-label={`${label} 순서`}
                      aria-invalid={orderError !== undefined}
                      aria-describedby={orderError ? `menu-${row.code}-order-error` : undefined}
                      onChange={(event) => change(index, { sortOrder: event.target.value })}
                    />
                    {orderError && (
                      <span className="field-error" id={`menu-${row.code}-order-error`} role="alert">
                        {orderError}
                      </span>
                    )}
                  </td>
                  <td>
                    <input
                      className="name-input"
                      value={row.name}
                      disabled={!isSuper || submit.busy}
                      aria-label={`${label} 이름`}
                      aria-invalid={nameError !== undefined}
                      aria-describedby={nameError ? `menu-${row.code}-name-error` : undefined}
                      onChange={(event) => change(index, { name: event.target.value })}
                    />
                    {nameError && (
                      <span className="field-error" id={`menu-${row.code}-name-error`} role="alert">
                        {nameError}
                      </span>
                    )}
                  </td>
                  <td>{menu ? AREA_NAMES[menu.area] : ''}</td>
                  <td>{menu?.path ?? '–'}</td>
                  <td>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={row.isActive}
                        aria-label={`${label} 켜짐`}
                        disabled={!isSuper || submit.busy || menu?.is_fixed === true}
                        onChange={(event) => change(index, { isActive: event.target.checked })}
                      />
                      {menu?.is_fixed ? '끌 수 없음' : row.isActive ? '켜짐' : '꺼짐'}
                    </label>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {saved && (
        <p className="notice" role="status">
          저장했습니다
        </p>
      )}
      <SaveError error={submit.error} fields={fields} onRetry={submit.run} onReload={() => void reload()} />
      {isSuper && (
        <div className="buttons grid-actions">
          <button type="button" className="btn btn-main" onClick={submit.run} disabled={submit.busy}>
            저장
          </button>
          <button
            type="button"
            className="btn"
            disabled={submit.busy}
            onClick={() => {
              setSaved(false)
              setRows(menuRows(menus))
            }}
          >
            되돌리기
          </button>
        </div>
      )}
    </div>
  )
}
