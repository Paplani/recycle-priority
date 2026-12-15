import { Link, useSearchParams } from 'react-router'
import { Page } from '../../components/Page.tsx'
import { permissionsPath, readPermissionsFilter, TABS } from '../../lib/permissions.ts'
import { DelegationTab } from './permissions/DelegationTab.tsx'
import { LogTab } from './permissions/LogTab.tsx'
import { MenuTab } from './permissions/MenuTab.tsx'
import { PermissionTab } from './permissions/PermissionTab.tsx'
import { useMenuName } from '../../auth/session.ts'

/** 권한·메뉴 관리 (설계 5.3절): 권한, 위임, 메뉴, 변경 기록 탭. 탭과 조건은 주소에 남긴다. */
export function PermissionsPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('PERMISSIONS', '권한·메뉴 관리')
  const [params] = useSearchParams()
  const filter = readPermissionsFilter(params)
  return (
    <Page title={title}>
      <nav className="tabs" aria-label="권한·메뉴 관리">
        {TABS.map((item) => (
          <Link
            key={item.tab}
            to={permissionsPath({ tab: item.tab })}
            aria-current={item.tab === filter.tab ? 'page' : undefined}
          >
            {item.name}
          </Link>
        ))}
      </nav>
      {filter.tab === 'permissions' && <PermissionTab filter={filter} />}
      {filter.tab === 'delegations' && <DelegationTab filter={filter} />}
      {filter.tab === 'menus' && <MenuTab />}
      {filter.tab === 'logs' && <LogTab filter={filter} />}
    </Page>
  )
}
